// Step 8 of the pipeline: Validate (docs/spec.md, sections 8 & 10; docs/schema.md, section 9.2).
// Verifies opening hours, daily active/travel caps, budget ceiling, mustAvoid, and 11-section completeness.
// Attempts deterministic pruning of lowest-scoring non-pinned stops when repairable; rejects unfeasible plans.
// Once the plan is valid, pruned stops are offered back (restore.js), because an early prune may fit again later.

import { attachItinerary } from "./attach.js";
import { groupPois } from "./group.js";
import { comparePois } from "./knapsackSelector.js";
import { orderDays } from "./order.js";
import { getPaceRule } from "./paceConfig.js";
import { restoreAttemptLimit, restorePrunedPois } from "./restore.js";
import { scheduleDays } from "./schedule.js";
import { buildEdgeIndex, getTravelInfo } from "./travelGraph.js";

const REQUIRED_SECTIONS = [
    "route", "activities", "food", "lodging", "transport",
    "healthcare", "budget", "context", "backup", "practicalGuide", "souvenirs"
];
const RECOMPUTABLE_WARNING_CODES = new Set([
    "FEWER_POIS_THAN_DAYS", "DAY_TRAVEL_EXCEEDED", "NO_LODGING_FOR_DAY",
    "STOP_CLOSED_VIOLATION", "DAY_ACTIVE_TIME_EXCEEDED", "HOSPITAL_OVER_30_MIN", "NO_INDOOR_BACKUP"
]);

export function dedupeWarnings(warnings = []) {
    const seen = new Set();
    const result = [];
    for (const w of warnings) {
        if (!w || typeof w !== "object") continue;
        const key = `${w.code ?? ""}|${w.day ?? ""}|${w.poiId ?? ""}|${w.hospitalId ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(w);
    }
    return result;
}

function collectScheduleViolations(scheduledDays, scheduleMeta, plan, paceRule) {
    const violations = [];
    scheduledDays.forEach((dayStops, idx) => {
        for (const stop of dayStops) {
            if (stop.closedViolation) {
                violations.push({ code: "CLOSED_VIOLATION", day: idx + 1, poiId: stop.poi.id, reason: stop.violationReason });
            }
        }
        if (dayStops.length > paceRule.poisPerDay[1]) {
            violations.push({ code: "DAY_POI_LIMIT_EXCEEDED", day: idx + 1, count: dayStops.length, limit: paceRule.poisPerDay[1] });
        }
        const meta = scheduleMeta?.days?.[idx];
        const effectiveMaxActive = meta?.effectiveMaxActiveMinutes ?? Math.round(paceRule.maxActiveHours * 60 * (1 - paceRule.bufferRatio));
        if (meta && meta.totalSpanMinutes > effectiveMaxActive) {
            violations.push({ code: "DAY_ACTIVE_TIME_EXCEEDED", day: idx + 1, spanMinutes: meta.totalSpanMinutes, limitMinutes: effectiveMaxActive });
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
    const paceRule = getPaceRule(profile?.pace ?? "balanced");
    violations.push(...collectScheduleViolations(scheduledDays ?? [], scheduleMeta, plan, paceRule));
    const totalVnd = plan.budget?.totalVnd ?? 0;
    const budgetVnd = profile?.budgetVnd ?? Infinity;
    if (totalVnd > budgetVnd) {
        violations.push({ code: "BUDGET_EXCEEDED", totalVnd, budgetVnd });
    }
    return violations;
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

function pickPruneCandidate(violations, scheduledDays, orderedDays, scores, pinnedIds, edgeIndex, options) {
    const removable = (stop) => !pinnedIds.has(stop.poi.id);
    const overTravelDays = violations.filter((v) => v.code === "DAY_TRAVEL_EXCEEDED").map((v) => v.day);
    for (const dayNum of overTravelDays) {
        const pick = pickTravelOutlier(scheduledDays[dayNum - 1] ?? [], orderedDays?.[dayNum - 1]?.lodging, scores, pinnedIds, edgeIndex, options);
        if (pick) return { poi: pick, reason: "DAY_TRAVEL_EXCEEDED" };
    }
    const overPoiDays = new Set(violations.filter((v) => v.code === "DAY_POI_LIMIT_EXCEEDED").map((v) => v.day));
    const overPoiPick = pickLowestInDays(scheduledDays, overPoiDays, removable, scores);
    if (overPoiPick) return { poi: overPoiPick, reason: "DAY_POI_LIMIT_EXCEEDED" };
    const overActiveDays = new Set(violations.filter((v) => v.code === "DAY_ACTIVE_TIME_EXCEEDED").map((v) => v.day));
    const overActivePick = pickActiveTimeCandidate(scheduledDays, overActiveDays, removable, scores);
    if (overActivePick) return { poi: overActivePick, reason: "DAY_ACTIVE_TIME_EXCEEDED" };
    const closedIds = new Set(violations.filter((v) => v.code === "CLOSED_VIOLATION").map((v) => v.poiId));
    if (closedIds.size > 0) {
        const pool = scheduledDays.flat().filter((s) => removable(s) && closedIds.has(s.poi.id)).map((s) => s.poi);
        const pick = pickLowestScoring(pool, scores);
        if (pick) return { poi: pick, reason: "CLOSED_VIOLATION" };
    }
    if (violations.some((v) => v.code === "BUDGET_EXCEEDED")) {
        const paid = scheduledDays.flat().filter((s) => removable(s) && (s.poi.price_vnd ?? 0) > 0).map((s) => s.poi);
        const pick = pickLowestScoring(paid, scores);
        if (pick) return { poi: pick, reason: "BUDGET_EXCEEDED" };
    }
    return null;
}

function recomputePlanFromDays(days, ctx, options, regroup = false) {
    const edges = ctx.edges ?? options.edges ?? [];
    const pois = ctx.validPois?.length ? ctx.validPois : ctx.pois ?? [];
    const lodgings = options.lodgings ?? pois.filter((p) => p?.type === "lodging");
    const grp = regroup ? groupPois(days.flat(), ctx.profile, edges, options) : null;
    const nextDays = grp ? grp.days : days;
    const groupWarnings = grp
        ? grp.meta.warnings
        : (nextDays.flat().length < ctx.profile.days
            ? [{ code: "FEWER_POIS_THAN_DAYS", selectedCount: nextDays.flat().length, days: ctx.profile.days }]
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
    if (remainingStops === 0) {
        return { error: "NO_FEASIBLE_SET", errorReason: "Không còn hoạt động hợp lệ sau khi kiểm tra ràng buộc" };
    }
    const first = violations[0];
    const reasons = {
        BUDGET_EXCEEDED: `Tổng chi phí (${first.totalVnd} VND) vượt ngân sách (${first.budgetVnd} VND)`,
        CLOSED_VIOLATION: `Điểm ${first.poiId} vi phạm giờ mở cửa ở ngày ${first.day}`,
        DAY_TRAVEL_EXCEEDED: `Ngày ${first.day} vượt trần di chuyển (${first.travelMinutes} > ${first.limitMinutes} phút)`,
        DAY_POI_LIMIT_EXCEEDED: `Ngày ${first.day} vượt trần số điểm (${first.count} > ${first.limit} điểm)`,
        DAY_ACTIVE_TIME_EXCEEDED: `Ngày ${first.day} vượt quỹ giờ hoạt động (${first.spanMinutes} > ${first.limitMinutes} phút)`
    };
    return { error: first.code, errorReason: reasons[first.code] ?? `Vi phạm ràng buộc: ${first.code}` };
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
    return restorePrunedPois(state, candidates, {
        maxPerDay: getPaceRule(ctx.profile?.pace ?? "balanced").poisPerDay[1],
        maxAttempts: restoreAttemptLimit((ctx.validPois ?? ctx.pois ?? []).length),
        tryDays: (days) => {
            const next = recomputePlanFromDays(days, ctx, options);
            const violations = collectPlanViolations(next.plan, next.scheduledDays, next.scheduleMeta, ctx.profile);
            return violations.length === 0 ? next : null;
        }
    });
}

/**
 * Validate and repair a complete itinerary plan.
 * @param {Object} ctx
 * @param {Object} [options]
 */
export function validateAndRepairPlan(ctx, options = {}) {
    const scores = ctx.scores instanceof Map ? ctx.scores : new Map();
    const pinnedIds = new Set([...(ctx.profile?.mustVisit ?? []), ...(ctx.profile?.wishlist ?? [])]);
    const edgeIndex = buildEdgeIndex(ctx.edges ?? options.edges ?? []);
    let state = initialState(ctx);
    const prunedPois = [];
    const prunedPoiIds = [];
    const repairActions = [];
    const maxRepairs = state.scheduledDays.flat().length;

    for (let step = 0; step <= maxRepairs; step++) {
        const violations = collectPlanViolations(state.plan, state.scheduledDays, state.scheduleMeta, ctx.profile);
        if (violations.length === 0) {
            const { state: finalState, restored } = restoreIntoValidPlan(state, prunedPois, scores, ctx, options);
            const restoredIds = new Set(restored.map((x) => x.poiId));
            return {
                ...finalState,
                warnings: buildFinalWarnings(ctx, finalState),
                validation: {
                    ok: true,
                    violations: [],
                    prunedPoiIds: prunedPoiIds.filter((id) => !restoredIds.has(id)), // chỉ còn những điểm bị bỏ hẳn
                    repairActions: [...repairActions, ...restored.map((x) => ({ action: "RESTORED_POI", ...x }))]
                }
            };
        }
        const candidate = pickPruneCandidate(violations, state.scheduledDays, state.orderedDays, scores, pinnedIds, edgeIndex, options);
        if (!candidate) {
            const fail = primaryFailureInfo(violations, state.scheduledDays.flat().length);
            return { ...state, ...fail, warnings: buildFinalWarnings(ctx, state), validation: { ok: false, violations, prunedPoiIds, repairActions } };
        }
        prunedPois.push(candidate.poi);
        prunedPoiIds.push(candidate.poi.id);
        repairActions.push({ action: "PRUNED_POI", poiId: candidate.poi.id, reason: candidate.reason });
        const nextDays = state.days.map((d) => d.filter((p) => p.id !== candidate.poi.id));
        const flatLeft = nextDays.flat();
        if (flatLeft.length === 0) {
            const fail = primaryFailureInfo(violations, 0);
            return { ...state, days: nextDays, ...fail, warnings: buildFinalWarnings(ctx, state), validation: { ok: false, violations: [...violations, { code: "NO_FEASIBLE_SET" }], prunedPoiIds, repairActions } };
        }
        state = recomputePlanFromDays(nextDays, ctx, options, nextDays.some((d) => d.length === 0) && flatLeft.length >= nextDays.length);
    }
    const finalViolations = collectPlanViolations(state.plan, state.scheduledDays, state.scheduleMeta, ctx.profile);
    return { ...state, warnings: buildFinalWarnings(ctx, state), validation: { ok: finalViolations.length === 0, violations: finalViolations, prunedPoiIds, repairActions } };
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
