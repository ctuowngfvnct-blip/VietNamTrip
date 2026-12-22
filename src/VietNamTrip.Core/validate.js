// Step 8 of the pipeline: Validate (docs/spec.md, sections 8 & 10; docs/schema.md, section 9.2).
// Verifies opening hours, daily active/travel caps, budget ceiling, mustAvoid, and 11-section completeness.
// Attempts deterministic pruning of lowest-scoring non-pinned stops when repairable; rejects unfeasible plans.
// Cắt điểm chỉ chữa được bệnh "thừa". Bệnh "thiếu" (ngày rỗng, đêm không chỗ ngủ, tỉnh bị rớt, thiếu bữa) thì cắt nữa chỉ nặng thêm,
// nên các mã trong STRUCTURAL_CODES được xử lý bằng cách đắp thêm điểm; đắp không được thì trả ok: false.
// Once the plan is valid, pruned stops are offered back (restore.js), because an early prune may fit again later.

import { attachItinerary } from "./attach.js";
import { isNightOnly, splitEvening } from "./evening.js";
import { groupPois } from "./group.js";
import { comparePois } from "./knapsackSelector.js";
import { orderDays } from "./order.js";
import { cheapestComfort } from "./budgetPlan.js";
import { computeHeadcountFactors, isLodgingChargedDay } from "./budgetRules.js";
import { effectiveActiveMinutes, getPaceRule } from "./paceConfig.js";
import { restoreAttemptLimit, restorePrunedPois } from "./restore.js";
import { scheduleDays } from "./schedule.js";
import { buildEdgeIndex, getTravelInfo } from "./travelGraph.js";

const REQUIRED_SECTIONS = [
    "route", "activities", "food", "lodging", "transport",
    "healthcare", "budget", "context", "backup", "practicalGuide", "souvenirs"
];
const RECOMPUTABLE_WARNING_CODES = new Set([
    "FEWER_POIS_THAN_DAYS", "DAY_TRAVEL_EXCEEDED", "NO_LODGING_FOR_DAY",
    "STOP_CLOSED_VIOLATION", "DAY_ACTIVE_TIME_EXCEEDED", "HOSPITAL_OVER_30_MIN", "NO_INDOOR_BACKUP", "NO_HOSPITAL_IN_PROVINCE"
]);
const STRUCTURAL_CODES = new Set(["EMPTY_DAY", "NIGHT_WITHOUT_LODGING", "PROVINCE_DROPPED", "MEAL_MISSING"]);
const MIDNIGHT = 24 * 60;

export function dedupeWarnings(warnings = []) {
    const seen = new Set();
    const result = [];
    for (const w of warnings) {
        if (!w || typeof w !== "object") continue;
        const key = `${w.code ?? ""}|${w.day ?? ""}|${w.poiId ?? ""}|${w.hospitalId ?? ""}|${w.provinceId ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(w);
    }
    return result;
}

// Buổi tối nằm ngoài quỹ giờ, trần đi đường và trần số điểm của ban ngày.
const daytimeOf = (stops) => stops.filter((s) => !s.evening);

function collectScheduleViolations(scheduledDays, scheduleMeta, plan, pace) {
    const paceRule = getPaceRule(pace);
    const violations = [];
    scheduledDays.forEach((allStops, idx) => {
        const dayStops = daytimeOf(allStops);
        for (const stop of allStops) {
            if (stop.evening) {
                if (stop.violationReason) violations.push({ code: "EVENING_DOES_NOT_FIT", day: idx + 1, poiId: stop.poi.id, reason: stop.violationReason });
            } else if (stop.closedViolation) {
                violations.push({ code: "CLOSED_VIOLATION", day: idx + 1, poiId: stop.poi.id, reason: stop.violationReason });
            }
        }
        if (dayStops.length > paceRule.poisPerDay[1]) {
            violations.push({ code: "DAY_POI_LIMIT_EXCEEDED", day: idx + 1, count: dayStops.length, limit: paceRule.poisPerDay[1] });
        }
        const meta = scheduleMeta?.days?.[idx];
        const effectiveMaxActive = meta?.effectiveMaxActiveMinutes ?? effectiveActiveMinutes(pace);
        if (meta && meta.totalSpanMinutes > effectiveMaxActive) {
            violations.push({ code: "DAY_ACTIVE_TIME_EXCEEDED", day: idx + 1, spanMinutes: meta.totalSpanMinutes, limitMinutes: effectiveMaxActive });
        }
        if ((meta?.returnMinutes ?? 0) > MIDNIGHT) {
            violations.push({ code: "DAY_PAST_MIDNIGHT", day: idx + 1, returnMinutes: meta.returnMinutes });
        }
        const routeTravel = plan.route?.[idx]?.travelMinutes ?? 0;
        if (routeTravel > paceRule.maxTravelMinutes) {
            violations.push({ code: "DAY_TRAVEL_EXCEEDED", day: idx + 1, travelMinutes: routeTravel, limitMinutes: paceRule.maxTravelMinutes });
        }
    });
    return violations;
}

export function collectPlanViolations(plan, scheduledDays, scheduleMeta, profile) {
    if (!plan || typeof plan !== "object") {
        return [{ code: "MISSING_PLAN_SECTION", section: "plan" }];
    }
    const violations = [];
    for (const key of REQUIRED_SECTIONS) {
        if (plan[key] === undefined) violations.push({ code: "MISSING_PLAN_SECTION", section: key });
    }
    const mustAvoid = new Set(profile?.mustAvoid ?? []);
    for (const day of plan.activities ?? []) {
        for (const act of day.stops ?? []) {
            if (mustAvoid.has(act.poiId)) violations.push({ code: "MUST_AVOID_PRESENT", day: day.day, poiId: act.poiId });
        }
    }
    violations.push(...collectScheduleViolations(scheduledDays ?? [], scheduleMeta, plan, profile?.pace));
    const totalVnd = plan.budget?.totalVnd ?? 0;
    const budgetVnd = profile?.budgetVnd ?? Infinity;
    if (totalVnd > budgetVnd) {
        violations.push({ code: "BUDGET_EXCEEDED", totalVnd, budgetVnd });
    }
    violations.push(...collectMissingParts(plan, scheduledDays ?? [], profile));
    return violations;
}

/** Bất biến "không được thiếu": mỗi ngày có điểm, mỗi đêm có giường, mỗi tỉnh có mặt, mỗi bữa có quán. O(m + d). */
function collectMissingParts(plan, scheduledDays, profile) {
    const missing = [];
    const days = scheduledDays.length;
    scheduledDays.forEach((stops, i) => {
        if (daytimeOf(stops).length === 0) missing.push({ code: "EMPTY_DAY", day: i + 1 });
        if (isLodgingChargedDay(i, days, profile) && !plan.lodging?.[i]?.lodging) {
            missing.push({ code: "NIGHT_WITHOUT_LODGING", day: i + 1 });
        }
        for (const m of plan.food?.[i]?.meals ?? []) {
            if (!m.chosen) missing.push({ code: "MEAL_MISSING", day: i + 1, meal: m.meal });
        }
    });
    const present = new Set(scheduledDays.flat().map((s) => s.poi.province_id));
    for (const provinceId of days > 0 ? profile?.provinceIds ?? [] : []) {
        if (!present.has(provinceId)) missing.push({ code: "PROVINCE_DROPPED", provinceId });
    }
    return missing;
}

function pickLowestScoring(pois, scores) {
    if (pois.length === 0) return null;
    // Reverse tie-break order: lowest score -> lowest rating -> highest price -> largest id.
    const sorted = [...pois].sort((a, b) => comparePois(b, a, scores));
    return sorted[0];
}

function pickTravelOutlier(dayStops, lodging, scores, pinnedIds, edgeIndex, options) {
    const removable = dayStops.filter((s) => !pinnedIds.has(s.poi.id));
    if (removable.length === 0) return null;
    const anchor = lodging ?? dayStops[0]?.poi;
    return [...removable].sort((a, b) => {
        const ta = getTravelInfo(anchor, a.poi, edgeIndex, options).minutes;
        const tb = getTravelInfo(anchor, b.poi, edgeIndex, options).minutes;
        if (Math.abs(tb - ta) > 15) return tb - ta;
        return comparePois(b.poi, a.poi, scores);
    })[0].poi;
}

function pickLowestInDays(scheduledDays, daySet, removable, scores) {
    if (daySet.size === 0) return null;
    const pool = scheduledDays.flatMap((d, idx) => (daySet.has(idx + 1) ? d : [])).filter(removable).map((s) => s.poi);
    return pickLowestScoring(pool, scores);
}

function pickActiveTimeCandidate(scheduledDays, daySet, removable, scores) {
    if (daySet.size === 0) return null;
    const stops = scheduledDays.flatMap((d, idx) => (daySet.has(idx + 1) ? d : [])).filter(removable);
    if (stops.length === 0) return null;
    const waitBottlenecks = stops.filter((s) => (s.waitMinutes ?? 0) > 60);
    if (waitBottlenecks.length > 0) {
        return [...waitBottlenecks].sort((a, b) => {
            const diff = (b.waitMinutes ?? 0) - (a.waitMinutes ?? 0);
            return diff !== 0 ? diff : comparePois(b.poi, a.poi, scores);
        })[0].poi;
    }
    return pickLowestScoring(stops.map((s) => s.poi), scores);
}

/**
 * Quá tiền thì bỏ điểm "đắt trên mỗi điểm Score" nhất: score / số tiền tiết kiệm được là nhỏ nhất (tỉ số của
 * thuật toán tham lam knapsack). Tiền tiết kiệm = vé cả nhóm + tiền xe của đoạn vòng, vì một chùa miễn phí
 * nằm cách 60 km vẫn tốn hơn một bảo tàng 40.000đ ngay cạnh khách sạn. Không bỏ điểm duy nhất của một ngày. O(m log m).
 */
function pickWorstValue(scheduledDays, orderedDays, removable, scores, factors, edgeIndex, options) {
    const cost = (a, b) => (a && b ? getTravelInfo(a, b, edgeIndex, options).costVnd : 0);
    const pool = [];
    scheduledDays.forEach((all, day) => {
        const daytime = daytimeOf(all);
        const hotel = orderedDays?.[day]?.lodging ?? null;
        all.forEach((stop, i) => {
            if (!removable(stop) || (!stop.evening && daytime.length <= 1)) return;
            const prev = (stop.evening ? null : daytime[i - 1]?.poi) ?? hotel;
            const next = (stop.evening ? null : daytime[i + 1]?.poi) ?? hotel;
            const detour = Math.max(0, cost(prev, stop.poi) + cost(stop.poi, next) - cost(prev, next));
            const saved = (stop.poi.price_vnd ?? 0) * factors.headcount + detour * factors.vehicles;
            if (saved > 0) pool.push({ poi: stop.poi, ratio: (scores.get(stop.poi.id) ?? 0) / saved });
        });
    });
    pool.sort((a, b) => a.ratio - b.ratio || comparePois(b.poi, a.poi, scores));
    return pool[0]?.poi ?? null;
}

export function pickPruneCandidate(violations, allDays, orderedDays, scores, pinnedIds, factors, edgeIndex, options) {
    const removable = (stop) => !pinnedIds.has(stop.poi.id);
    // Buổi tối không hợp thì chỉ mất buổi tối. Mọi bệnh "thừa" của ban ngày thì chỉ tìm thủ phạm trong ban ngày.
    const badNights = new Set(violations.filter((v) => v.code === "EVENING_DOES_NOT_FIT").map((v) => v.poiId));
    const badNight = allDays.flat().find((s) => s.evening && removable(s) && badNights.has(s.poi.id));
    if (badNight) return { poi: badNight.poi, reason: "EVENING_DOES_NOT_FIT" };
    const scheduledDays = allDays.map(daytimeOf);
    const overTravelDays = violations.filter((v) => v.code === "DAY_TRAVEL_EXCEEDED").map((v) => v.day);
    for (const dayNum of overTravelDays) {
        const pick = pickTravelOutlier(scheduledDays[dayNum - 1] ?? [], orderedDays?.[dayNum - 1]?.lodging, scores, pinnedIds, edgeIndex, options);
        if (pick) return { poi: pick, reason: "DAY_TRAVEL_EXCEEDED" };
    }
    const overPoiDays = new Set(violations.filter((v) => v.code === "DAY_POI_LIMIT_EXCEEDED").map((v) => v.day));
    const overPoiPick = pickLowestInDays(scheduledDays, overPoiDays, removable, scores);
    if (overPoiPick) return { poi: overPoiPick, reason: "DAY_POI_LIMIT_EXCEEDED" };
    const overActiveDays = new Set(violations.filter((v) => v.code === "DAY_ACTIVE_TIME_EXCEEDED" || v.code === "DAY_PAST_MIDNIGHT").map((v) => v.day));
    const overActivePick = pickActiveTimeCandidate(scheduledDays, overActiveDays, removable, scores);
    if (overActivePick) return { poi: overActivePick, reason: "DAY_ACTIVE_TIME_EXCEEDED" };
    const closedIds = new Set(violations.filter((v) => v.code === "CLOSED_VIOLATION").map((v) => v.poiId));
    if (closedIds.size > 0) {
        const pool = scheduledDays.flat().filter((s) => removable(s) && closedIds.has(s.poi.id)).map((s) => s.poi);
        const pick = pickLowestScoring(pool, scores);
        if (pick) return { poi: pick, reason: "CLOSED_VIOLATION" };
    }
    if (violations.some((v) => v.code === "BUDGET_EXCEEDED")) {
        const pick = pickWorstValue(allDays, orderedDays, removable, scores, factors, edgeIndex, options);
        if (pick) return { poi: pick, reason: "BUDGET_EXCEEDED" };
    }
    return null;
}

function recomputePlanFromDays(days, ctx, baseOptions, regroup = false) {
    const options = { ...baseOptions, budgetPlan: ctx.budgetPlan ?? null, provinceDays: ctx.provinceDays ?? null, eveningIds: ctx.eveningIds ?? null };
    const edges = ctx.edges ?? options.edges ?? [];
    const pois = ctx.validPois?.length ? ctx.validPois : ctx.pois ?? [];
    const lodgings = options.lodgings ?? pois.filter((p) => p?.type === "lodging");
    const grp = regroup ? groupPois(days.flat(), ctx.profile, edges, { ...options, lodgings }) : null;
    const nextDays = grp ? grp.days : days;
    const daytimeCount = splitEvening(nextDays.flat(), ctx.eveningIds).daytime.length;
    const groupWarnings = grp
        ? grp.meta.warnings
        : (daytimeCount < ctx.profile.days
            ? [{ code: "FEWER_POIS_THAN_DAYS", selectedCount: daytimeCount, days: ctx.profile.days }]
            : []);
    const ord = orderDays(nextDays, edges, lodgings, ctx.profile, options);
    const sch = scheduleDays(ord.orderedDays, ctx.profile, edges, options);
    const att = attachItinerary({
        scheduledDays: sch.scheduledDays,
        orderedDays: ord.orderedDays,
        pois,
        edges,
        contextRecords: ctx.contextRecords ?? [],
        profile: ctx.profile,
        scoreDetails: ctx.scoreDetails ?? null,
        scheduleMeta: sch.meta,
        options
    });
    return {
        days: nextDays, orderedDays: ord.orderedDays, scheduledDays: sch.scheduledDays,
        scheduleMeta: sch.meta, plan: att.plan,
        groupWarnings, orderWarnings: ord.meta.warnings, scheduleWarnings: sch.meta.warnings, attachWarnings: att.warnings
    };
}

function primaryFailureInfo(violations, remainingStops) {
    // Tiền đứng đầu: planWithRelaxation dựa vào mã này để kèm gợi ý ngân sách.
    const first = violations.find((v) => v.code === "BUDGET_EXCEEDED") ?? violations[0];
    if (remainingStops === 0 && first?.code !== "BUDGET_EXCEEDED") {
        return { error: "NO_FEASIBLE_SET", errorReason: "Không còn hoạt động hợp lệ sau khi kiểm tra ràng buộc" };
    }
    const reasons = {
        BUDGET_EXCEEDED: () => `Tổng chi phí (${first.totalVnd} VND) vượt ngân sách (${first.budgetVnd} VND)`,
        CLOSED_VIOLATION: () => `Điểm ${first.poiId} vi phạm giờ mở cửa ở ngày ${first.day}`,
        DAY_TRAVEL_EXCEEDED: () => `Ngày ${first.day} vượt trần di chuyển (${first.travelMinutes} > ${first.limitMinutes} phút)`,
        DAY_POI_LIMIT_EXCEEDED: () => `Ngày ${first.day} vượt trần số điểm (${first.count} > ${first.limit} điểm)`,
        DAY_ACTIVE_TIME_EXCEEDED: () => `Ngày ${first.day} vượt quỹ giờ hoạt động (${first.spanMinutes} > ${first.limitMinutes} phút)`,
        DAY_PAST_MIDNIGHT: () => `Ngày ${first.day} về tới nơi nghỉ sau nửa đêm`,
        EVENING_DOES_NOT_FIT: () => `Điểm ${first.poiId} không xếp được vào buổi tối ngày ${first.day}`,
        EMPTY_DAY: () => `Ngày ${first.day} không xếp được điểm tham quan nào`,
        NIGHT_WITHOUT_LODGING: () => `Đêm ${first.day} không có chỗ ngủ phù hợp trong dữ liệu`,
        PROVINCE_DROPPED: () => `Không xếp được điểm nào ở ${first.provinceId}`,
        MEAL_MISSING: () => `Ngày ${first.day} không có quán nào mở cho bữa ${{ breakfast: "sáng", lunch: "trưa", dinner: "tối" }[first.meal] ?? first.meal}`
    };
    return {
        error: STRUCTURAL_CODES.has(first.code) ? "NO_FEASIBLE_SET" : first.code,
        errorReason: reasons[first.code]?.() ?? `Vi phạm ràng buộc: ${first.code}`
    };
}

function buildFinalWarnings(ctx, state) {
    const upstream = Array.isArray(ctx.filterWarnings)
        ? ctx.filterWarnings
        : (ctx.warnings ?? []).filter((w) => w && !RECOMPUTABLE_WARNING_CODES.has(w.code));
    return dedupeWarnings([
        ...upstream,
        ...(state.groupWarnings ?? []),
        ...(state.orderWarnings ?? []),
        ...(state.scheduleWarnings ?? []),
        ...(state.attachWarnings ?? [])
    ]);
}

function initialState(ctx) {
    return {
        days: ctx.days ?? (ctx.scheduledDays ?? []).map((d) => d.map((s) => s.poi)),
        orderedDays: ctx.orderedDays,
        scheduledDays: ctx.scheduledDays ?? [],
        scheduleMeta: ctx.scheduleMeta,
        plan: ctx.plan,
        groupWarnings: ctx.groupMeta?.warnings ?? [],
        orderWarnings: ctx.orderMeta?.warnings ?? [],
        scheduleWarnings: ctx.scheduleMeta?.warnings ?? [],
        attachWarnings: ctx.attachWarnings ?? [
            ...(ctx.plan?.healthcare?.warnings ?? []),
            ...(ctx.plan?.backup?.warnings ?? [])
        ]
    };
}

// Thử thêm lại các điểm đã tỉa vào một lịch đang hợp lệ; lịch trả về vẫn luôn hợp lệ.
function restoreIntoValidPlan(state, prunedPois, scores, ctx, options) {
    const candidates = [...prunedPois].sort((a, b) => comparePois(a, b, scores));
    const maxPerDay = getPaceRule(ctx.profile?.pace ?? "balanced").poisPerDay[1];
    const eveningIds = new Set(ctx.eveningIds ?? []);
    return restorePrunedPois(state, candidates, {
        maxPerDay,
        hasRoom: (poi, stops) => {
            const { daytime, evening } = splitEvening(stops, eveningIds);
            return eveningIds.has(poi.id) ? evening.length === 0 : daytime.length < maxPerDay;
        },
        maxAttempts: restoreAttemptLimit((ctx.validPois ?? ctx.pois ?? []).length),
        fitsDay: dayMatcher(ctx),
        tryDays: (days) => {
            const next = recomputePlanFromDays(days, ctx, options);
            return violationsOf(next, ctx).length === 0 ? next : null;
        }
    });
}

const violationsOf = (state, ctx) => collectPlanViolations(state.plan, state.scheduledDays, state.scheduleMeta, ctx.profile);

// Ngày nào thuộc tỉnh nào đã chốt từ Select; không cho điểm của tỉnh này chen vào ngày của tỉnh kia.
function dayMatcher(ctx) {
    const provinceOf = ctx.provinceDays?.flatMap((s) => Array(s.days).fill(s.provinceId));
    const eveningIds = new Set(ctx.eveningIds ?? []);
    return (poi, dayIndex) => (!provinceOf || provinceOf[dayIndex] === poi.province_id)
        && (!eveningIds.has(poi.id) || isLodgingChargedDay(dayIndex, ctx.profile.days, ctx.profile));
}

// Chỗ đắp hoặc đổi vào ban ngày: không lấy chỗ đã dành cho buổi tối, cũng không lấy chỗ ban ngày đóng cửa.
const isDaytimeChoice = (poi, ctx) => !(ctx.eveningIds ?? []).includes(poi.id) && !isNightOnly(poi);

/**
 * Đắp điểm vào ngày rỗng: lấy điểm cùng tỉnh chưa có trong lịch, Score cao trước, nhận ngay điểm đầu tiên làm
 * số vi phạm giảm. Ứng viên gồm cả điểm Select không chọn, vì có khi chỉ một chỗ nhỏ gần khách sạn mới vừa ngày đó.
 * Tối đa (số ngày rỗng x số điểm trong tỉnh) lần xếp thử, có trần chung với lượt thêm lại.
 */
function fillEmptyDay(state, violations, scores, ctx, options, budget) {
    const fits = dayMatcher(ctx);
    const inPlan = new Set(state.days.flat().map((p) => p.id));
    const pool = (ctx.validPois ?? ctx.pois ?? [])
        .filter((p) => (p.type === "attraction" || p.type === "experience") && p.visit_minutes?.short > 0)
        .filter((p) => !inPlan.has(p.id) && (scores.get(p.id) ?? 0) > 0 && isDaytimeChoice(p, ctx))
        .sort((a, b) => comparePois(a, b, scores));
    for (const { day } of violations.filter((v) => v.code === "EMPTY_DAY")) {
        for (const poi of pool) {
            if (!fits(poi, day - 1) || budget.left <= 0) continue;
            budget.left--;
            const next = recomputePlanFromDays(state.days.map((d, i) => (i === day - 1 ? [poi, ...splitEvening(d, ctx.eveningIds).evening] : d)), ctx, options);
            if (violationsOf(next, ctx).length < violations.length) return { state: next, poiId: poi.id, day };
        }
    }
    return null;
}

/**
 * Mỗi ngày chỉ còn một điểm mà vẫn quá tiền: không bỏ được nữa (sẽ thành ngày rỗng), nhưng đổi được.
 * Ước giá một ngày một điểm = vé cả nhóm + tiền xe khứ hồi tới khách sạn, rồi đổi cặp (điểm trong lịch, điểm ngoài
 * lịch cùng tỉnh) tiết kiệm nhiều nhất. Mỗi lần đổi làm tổng giá ước lượng giảm hẳn nên không thể đổi qua đổi lại.
 * O(d * P) để tìm cặp, d là số ngày, P là số điểm.
 */
function swapForCheaper(state, ctx, scores, pinnedIds, factors, options) {
    const legs = ctx.tripFrame?.legs;
    if (!legs) return null;
    const dayCost = (p) => (p.price_vnd ?? 0) * factors.headcount + 2 * (legs.get(p.id)?.legCostVnd ?? 0) * factors.vehicles;
    const inPlan = new Set(state.days.flat().map((p) => p.id));
    const fits = dayMatcher(ctx);
    const pool = (ctx.validPois ?? []).filter((p) =>
        legs.has(p.id) && !ctx.tripFrame.unreachable.has(p.id) && !inPlan.has(p.id) && (scores.get(p.id) ?? 0) > 0 && isDaytimeChoice(p, ctx)
    ).sort((a, b) => comparePois(a, b, scores));
    let best = null;
    state.days.forEach((all, day) => {
        const stops = splitEvening(all, ctx.eveningIds).daytime;
        if (stops.length !== 1 || pinnedIds.has(stops[0].id)) return;
        for (const poi of pool) {
            const saved = dayCost(stops[0]) - dayCost(poi);
            if (saved > (best?.saved ?? 0) && fits(poi, day)) best = { saved, day, out: stops[0], poi };
        }
    });
    if (!best) return null;
    const days = state.days.map((d, i) => (i === best.day ? [best.poi, ...splitEvening(d, ctx.eveningIds).evening] : d));
    return { ...best, state: recomputePlanFromDays(days, ctx, options) };
}

/**
 * Validate and repair a complete itinerary plan.
 * @param {Object} inputCtx
 * @param {Object} [options]
 */
export function validateAndRepairPlan(inputCtx, options = {}) {
    let ctx = inputCtx;
    const scores = ctx.scores instanceof Map ? ctx.scores : new Map();
    const pinnedIds = new Set([...(ctx.profile?.mustVisit ?? []), ...(ctx.profile?.wishlist ?? [])]);
    const factors = computeHeadcountFactors(ctx.profile);
    const edgeIndex = buildEdgeIndex(ctx.edges ?? options.edges ?? []);
    let state = initialState(ctx);
    let selected = ctx.selected;
    const pruned = new Map(); // id -> poi, các điểm đang nằm ngoài lịch
    const repairActions = [];
    const fillBudget = { left: restoreAttemptLimit((ctx.validPois ?? ctx.pois ?? []).length) };
    const finish = (finalState, extra, validation) => ({
        ...finalState, ...extra,
        ...(selected && { selected }),
        warnings: buildFinalWarnings(ctx, finalState),
        validation: { ...validation, prunedPoiIds: [...pruned.keys()], repairActions }
    });

    // Mỗi lượt bỏ, đổi hoặc đắp đúng một điểm. Hạ mức phòng và bữa ăn thì chỉ một lần. Đổi thì tổng giá luôn giảm, đắp thì có trần riêng, nên vòng lặp luôn dừng.
    for (;;) {
        const violations = violationsOf(state, ctx);
        if (violations.length === 0) {
            const { state: finalState, restored } = restoreIntoValidPlan(state, [...pruned.values()], scores, ctx, options);
            for (const x of restored) {
                pruned.delete(x.poiId);
                repairActions.push({ action: "RESTORED_POI", ...x });
            }
            return finish(finalState, {}, { ok: true, violations: [] });
        }
        // Quá tiền thì nhường tiện nghi trước, bỏ điểm sau: người ta đi chơi chứ không đi để ngủ.
        const overBudget = violations.some((v) => v.code === "BUDGET_EXCEEDED");
        if (overBudget && ctx.budgetPlan && !ctx.budgetPlan.minimizeCost) {
            ctx = { ...ctx, budgetPlan: cheapestComfort(ctx.budgetPlan) };
            state = recomputePlanFromDays(state.days, ctx, options);
            repairActions.push({ action: "LOWERED_COMFORT", reason: "BUDGET_EXCEEDED" });
            continue;
        }
        const candidate = pickPruneCandidate(violations, state.scheduledDays, state.orderedDays, scores, pinnedIds, factors, edgeIndex, options);
        if (candidate) {
            const id = candidate.poi.id;
            pruned.set(id, candidate.poi);
            repairActions.push({ action: "PRUNED_POI", poiId: id, reason: candidate.reason });
            const nextDays = state.days.map((d) => d.filter((p) => p.id !== id));
            state = recomputePlanFromDays(nextDays, ctx, options, canRegroup(nextDays, ctx));
            continue;
        }
        const swapped = overBudget
            ? swapForCheaper(state, ctx, scores, pinnedIds, factors, options) : null;
        if (swapped) {
            state = swapped.state;
            pruned.set(swapped.out.id, swapped.out);
            pruned.delete(swapped.poi.id);
            if (selected && !selected.some((p) => p.id === swapped.poi.id)) selected = [...selected, swapped.poi];
            repairActions.push({ action: "SWAPPED_POI", poiId: swapped.out.id, toPoiId: swapped.poi.id, day: swapped.day + 1, reason: "BUDGET_EXCEEDED" });
            continue;
        }
        const filled = violations.every((v) => STRUCTURAL_CODES.has(v.code))
            ? fillEmptyDay(state, violations, scores, ctx, options, fillBudget) : null;
        if (filled) {
            state = filled.state;
            pruned.delete(filled.poiId);
            if (selected && !selected.some((p) => p.id === filled.poiId)) {
                selected = [...selected, state.days[filled.day - 1][0]];
            }
            repairActions.push({ action: "FILLED_DAY", poiId: filled.poiId, day: filled.day });
            continue;
        }
        return finish(state, primaryFailureInfo(violations, state.days.flat().length), { ok: false, violations });
    }
}

// Có ngày vừa bị cắt rỗng mà tỉnh đó vẫn còn đủ điểm cho mọi ngày thì chia lại ngày.
function canRegroup(allDays, ctx) {
    const days = allDays.map((d) => splitEvening(d, ctx.eveningIds).daytime);
    if (!days.some((d) => d.length === 0)) return false;
    if (!ctx.provinceDays) return days.flat().length >= days.length;
    let start = 0;
    return ctx.provinceDays.some((s) => {
        const own = days.slice(start, start += s.days);
        return own.some((d) => d.length === 0) && own.flat().length >= s.days;
    });
}

/** Pipeline step wrapper for Validate (docs/spec.md, section 9). */
export class ValidateStep {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const outcome = validateAndRepairPlan(ctx, this.options);
        return { ...ctx, ...outcome };
    }
}
