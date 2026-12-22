// Step 3 of the pipeline: Select (docs/spec.md, sections 5 and 10).
//
// Knapsack 0/1 hai chiều (thời gian x tiền), chạy riêng cho từng tỉnh:
//   dp[t][m] = max(dp[t][m], score[i] + dp[t - wt[i]][m - wm[i]])
//
//   wt(p) = max(visit_minutes.short + leg, floor)     leg, floor lấy từ dayCapacity(pace)
//   Wt    = số ngày của tỉnh x dayMinutes
//   wm(p) = price_vnd x headcount + chi phí một chặng tới p x vehicles
//   Wm    = phần phong bì vé của tỉnh (budgetPlan.activityEnvelopeVnd), tiền thừa chuyển sang tỉnh sau
//
// Mẹo "trọng lượng sàn": floor = dayMinutes / kMax, nên kMax + 1 điểm chắc chắn không vừa một ngày.
// Luật "tối đa kMax điểm mỗi ngày" nhờ vậy nằm gọn trong chiều thời gian, không cần chiều thứ ba.
//
// Rules (docs/spec.md, sections 5, 7, 10):
//   - Only selectable types (default: attraction, experience) enter knapsack;
//     restaurants, lodging, hospitals, etc. are handled later by Attach.
//   - POIs with score <= 0 are dropped before knapsack.
//   - Pinned POIs (mustVisit, wishlist) are reserved first if they fit in both dimensions.
//   - Chỗ chơi tối (evening.js) được chọn riêng trước, mỗi đêm một chỗ, và không vào knapsack ban ngày.
//   - Near-similar POIs of the same type are capped at `days` (1/day) unless pinned.
//   - Ties are broken by: higher score -> higher rating/popularity -> lower price -> id.

import { computeHeadcountFactors, isLodgingChargedDay } from "./budgetRules.js";
import { EVENING_MAX_LEG_MINUTES, isNightOnly, isNightPlace, planEvening } from "./evening.js";
import { estimateInterProvinceTransfer } from "./interProvinceTravel.js";
import { solveKnapsack2D } from "./knapsackDp.js";
import { tripWeekdayKeys } from "./openingHours.js";
import { PACE_HOURS_PER_DAY, dayCapacity, effectiveActiveMinutes, getPaceRule } from "./paceConfig.js";
import { nearestZone, planStays } from "./stayZones.js";
import { buildTripFrame } from "./tripFrame.js";

export { PACE_HOURS_PER_DAY };

const ANY_PROVINCE = "*";
const DEFAULT_SELECTABLE_TYPES = new Set(["attraction", "experience"]);
const SCORE_EPS = 1e-12;
const DEFAULT_SIMILARITY_THRESHOLD = 0.6;
// Một "trọng lượng sàn" luôn bằng đúng FLOOR_CELLS ô, nên làm tròn không làm mất suất điểm nào (99 phút / 11 = 9 phút mỗi ô).
const FLOOR_CELLS = 11;
const MONEY_CELLS = 300;
const MIN_MONEY_CELL_VND = 10_000;
const MAX_KEEP_BYTES = 16 * 1024 * 1024;

/**
 * Sức chứa thời gian của cả chuyến: đã trừ phần đệm và lượt về khách sạn mỗi ngày.
 * @param {object} profile
 * @returns {number}
 */
export function computeCapacityMinutes(profile) {
    if (!profile || typeof profile !== "object") {
        throw new TypeError("selectPois: profile is required");
    }
    if (!Number.isInteger(profile.days) || profile.days < 1) {
        throw new RangeError(`days must be a positive integer: ${profile.days}`);
    }
    return Math.round(profile.days * dayCapacity(profile.pace).dayMinutes);
}

/**
 * Deterministic comparator following spec decision 5:
 * score desc -> rating/popularity desc -> price_vnd asc -> id asc.
 */
export function comparePois(a, b, scores) {
    const scoreDiff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
    if (Math.abs(scoreDiff) > SCORE_EPS) return scoreDiff;

    const ratingA = a.rating ?? a.popularity ?? 0;
    const ratingB = b.rating ?? b.popularity ?? 0;
    if (ratingB !== ratingA) return ratingB - ratingA;

    const priceA = typeof a.price_vnd === "number" ? a.price_vnd : Infinity;
    const priceB = typeof b.price_vnd === "number" ? b.price_vnd : Infinity;
    if (priceA !== priceB) return priceA - priceB;

    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
}

function normalizedTags(poi) {
    const tags = Array.isArray(poi.tags) ? poi.tags : [];
    return new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
}

/**
 * Two POIs are near-similar if they share the same type and their tag Jaccard
 * similarity meets or exceeds `threshold`.
 */
export function areSimilarPois(a, b, threshold = DEFAULT_SIMILARITY_THRESHOLD) {
    if (a.type !== b.type) return false;
    const tagsA = normalizedTags(a);
    const tagsB = normalizedTags(b);
    if (tagsA.size === 0 || tagsB.size === 0) return false;

    let intersection = 0;
    for (const tag of tagsA) {
        if (tagsB.has(tag)) intersection++;
    }
    if (intersection === 0) return false;

    const union = tagsA.size + tagsB.size - intersection;
    return intersection / union >= threshold;
}

function getVisitMinutes(poi) {
    const raw = poi?.visit_minutes?.short;
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
    return Math.round(raw);
}

function partitionCandidates(validPois, scores, selectableTypes, pinnedIds, unreachable) {
    const droppedByReach = [];
    const droppedByType = [];
    const droppedByScore = [];
    const droppedInvalidWeight = [];
    const seenIds = new Set();
    const candidates = [];

    for (const poi of validPois) {
        if (!poi || typeof poi !== "object" || typeof poi.id !== "string" || seenIds.has(poi.id)) {
            continue;
        }
        seenIds.add(poi.id);
        if (!selectableTypes.has(poi.type)) {
            droppedByType.push(poi.id);
            continue;
        }
        const score = scores.get(poi.id) ?? 0;
        if (typeof score !== "number" || !Number.isFinite(score) || score <= 0) {
            droppedByScore.push(poi.id);
            continue;
        }
        const weight = getVisitMinutes(poi);
        if (weight === null) {
            droppedInvalidWeight.push(poi.id);
            continue;
        }
        if (unreachable.has(poi.id) && !pinnedIds.has(poi.id)) {
            droppedByReach.push(poi.id);
            continue;
        }
        candidates.push({ poi, weight, score, pinned: pinnedIds.has(poi.id) });
    }
    candidates.sort((a, b) => comparePois(a.poi, b.poi, scores));
    return { candidates, droppedByType, droppedByScore, droppedInvalidWeight, droppedByReach };
}

/**
 * Trọng lượng hai chiều của một điểm.
 * Thời gian: tham quan + một chặng đường, tối thiểu bằng sàn. Điểm dài (vừa một ngày nhưng không vừa thêm chặng)
 * được tính là chiếm trọn ngày. Tiền: vé cho cả nhóm + xăng xe chặng ngắn nhất dẫn tới nó.
 */
function weigh(item, capacity, activeMinutes, factors, legs) {
    const { legMinutes, floorMinutes, dayMinutes } = capacity;
    const timeWeight = item.weight + legMinutes > dayMinutes && item.weight <= activeMinutes
        ? dayMinutes
        : Math.max(item.weight + legMinutes, floorMinutes);
    const legCost = legs?.get(item.poi.id)?.legCostVnd ?? 0;
    const price = Number.isFinite(item.poi.price_vnd) ? item.poi.price_vnd : 0;
    return { ...item, leg: legs?.get(item.poi.id), timeWeight, moneyWeight: price * factors.headcount + legCost * factors.vehicles };
}

/**
 * Giữ chỗ trước cho các điểm người dùng ghim, trừ vào cả hai chiều. Thời gian tính theo từng tỉnh;
 * tiền tính trên phong bì cả chuyến. Vượt phong bì thì chỉ cảnh báo chứ không bỏ: người dùng đã nói thẳng là muốn đi,
 * mà phong bì là số ước lượng; nếu hoá đơn thật cũng vượt, Validate sẽ báo BUDGET_EXCEEDED.
 */
function reservePinnedPois(items, timeLeftOf, envelopeVnd, stayOf) {
    const pinnedSelected = [];
    const pinnedDropped = [];
    const warnings = [];
    let moneyLeft = envelopeVnd;
    for (const item of items) {
        if (!item.pinned) continue;
        const key = stayOf(item.poi.id);
        const timeLeft = timeLeftOf.get(key) ?? 0;
        if (item.timeWeight > timeLeft + SCORE_EPS) {
            pinnedDropped.push(item.poi.id);
            warnings.push({ code: "PINNED_OVER_CAPACITY", poiId: item.poi.id });
            continue;
        }
        if (item.moneyWeight > 0 && item.moneyWeight > moneyLeft) {
            warnings.push({ code: "PINNED_OVER_BUDGET", poiId: item.poi.id });
        }
        pinnedSelected.push(item.poi);
        timeLeftOf.set(key, timeLeft - item.timeWeight);
        moneyLeft -= item.moneyWeight;
    }
    return { pinnedSelected, pinnedDropped, warnings, moneyLeft };
}

/**
 * Đổi phút và đồng thành ô rồi chạy knapsack 2 chiều cho một tỉnh.
 * Trọng lượng làm tròn lên, sức chứa làm tròn xuống, nên nghiệm trên ô luôn vừa với số thật.
 * Nếu lấy hết mọi điểm mà vẫn đủ tiền thì chiều tiền không bao giờ chật: bỏ nó đi (M = 0) cho nhẹ.
 */
function solveProvince(items, timeCapacity, moneyCapacity, floorMinutes) {
    const timeCell = floorMinutes / FLOOR_CELLS;
    const T = Math.floor(timeCapacity / timeCell + 1e-6);
    const money = Math.max(0, moneyCapacity);
    const moneyBinds = items.reduce((sum, it) => sum + it.moneyWeight, 0) > money;
    let moneyCell = Math.max(MIN_MONEY_CELL_VND, Math.ceil(money / MONEY_CELLS));
    while (moneyBinds && items.length * (T + 1) * (Math.floor(money / moneyCell) + 1) > MAX_KEEP_BYTES) moneyCell *= 2;
    const M = moneyBinds ? Math.floor(money / moneyCell) : 0;
    const chosen = solveKnapsack2D(items.map((it) => ({
        poi: it.poi,
        score: it.score,
        timeCells: Math.ceil(it.timeWeight / timeCell - 1e-6),
        moneyCells: moneyBinds ? Math.ceil(it.moneyWeight / moneyCell) : 0
    })), T, M);
    return { chosen, cells: { T, M, timeCellMinutes: timeCell, moneyCellVnd: moneyBinds ? moneyCell : null } };
}

function filterSimilarCandidates(candidates, pinnedSelected, maxSimilar, threshold) {
    const keptForSimilarity = [...pinnedSelected];
    const droppedBySimilarity = [];
    const dpItems = [];

    for (const item of candidates) {
        if (item.pinned) continue;
        const similarCount = keptForSimilarity.filter((kept) =>
            areSimilarPois(kept, item.poi, threshold)
        ).length;
        if (similarCount >= maxSimilar) {
            droppedBySimilarity.push(item.poi.id);
            continue;
        }
        keptForSimilarity.push(item.poi);
        dpItems.push(item);
    }
    return { dpItems, droppedBySimilarity };
}

/**
 * Đổi "tỉnh này mấy ngày" thành "vùng này mấy ngày". Mỗi chặng ở giữ luôn danh sách điểm đi được từ vùng đó (poiIds):
 * Group, Validate dựa vào đó để không xếp điểm vùng này vào ngày của vùng kia.
 */
function chooseStays(frame, candidates, pinnedIds, profile, capacity, factors, envelopeVnd, weighIn) {
    const maxTravelMinutes = getPaceRule(profile.pace).maxTravelMinutes;
    const daytime = candidates.filter((it) => !isNightOnly(it.poi));
    let from = null; // khách sạn của chặng trước, để biết vào tỉnh này bằng vùng nào thì rẻ
    return frame.provinceDays.flatMap(({ provinceId, days }, index) => {
        const zones = frame.zones.get(provinceId);
        const entryVnd = zones.map((z) => (estimateInterProvinceTransfer(from, z.hotels[0])?.costVnd ?? 0) * factors.vehicles);
        const cheapestEntry = Math.min(...entryVnd);
        const plan = planStays({
            lastNightCharged: index < frame.provinceDays.length - 1 || isLodgingChargedDay(profile.days - 1, profile.days, profile),
            entryVndOf: (zone) => entryVnd[zones.indexOf(zone)] - cheapestEntry,
            zones, days, maxTravelMinutes, vehicles: factors.vehicles,
            items: daytime.filter((it) => it.poi.province_id === provinceId),
            moneyVnd: Math.max(0, envelopeVnd) * (days / profile.days),
            dayCells: capacity.kMax * FLOOR_CELLS, cellMinutes: capacity.floorMinutes / FLOOR_CELLS, weigh: weighIn
        });
        // Đêm cuối không ngủ lại: đừng để vùng cuối cùng chỉ được đúng một ngày nếu đi ngược lại thì tránh được.
        const isLast = index === frame.provinceDays.length - 1;
        const stays = isLast && plan.length > 1 && plan.at(-1).days === 1 && plan[0].days > 1 ? reverseStays(plan) : plan;
        const chosen = stays.map((s) => s.zone);
        from = chosen.at(-1).hotels[0] ?? null;
        // Điểm đã ghim thì luôn có chỗ, dù quá xa: để Validate báo lỗi rõ ràng chứ không lặng lẽ biến mất.
        const home = new Map([...zones[0].legs.keys()].map((id) => [
            id, nearestZone(id, chosen, pinnedIds.has(id) ? Infinity : maxTravelMinutes)
        ]));
        return stays.map((s) => ({ ...s, provinceId, poiIds: new Set([...home].filter(([, zone]) => zone === s.zone).map(([id]) => id)) }));
    });
}

function reverseStays(plan) {
    const moves = plan.map(({ moveMinutes, moveVnd }) => ({ moveMinutes, moveVnd }));
    return [...plan].reverse().map((s, i) => ({ ...s, ...(i === 0 ? moves[0] : moves[plan.length - i]) }));
}

/**
 * Chọn chỗ chơi tối cho từng tỉnh. Mỗi đêm một suất và chỗ nào cũng chiếm đúng một suất, tức là knapsack mà mọi vật
 * nặng bằng nhau: lấy Score cao xuống thấp là đã tối ưu, không cần quy hoạch động.
 *
 * - Tiền: buổi tối là một điểm trong kMax + 1 điểm của ngày, nên được tối đa 1/(kMax + 1) phong bì. Phần không dùng trả lại ban ngày.
 * - Chỗ mở cả ngày chỉ được kéo sang tối khi tỉnh đó vẫn còn ít nhất một điểm ban ngày cho mỗi ngày.
 * O(n * d), n là số ứng viên (đã xếp sẵn theo Score), d là số ngày.
 */
function pickEvenings(items, stays, frame, profile, capacity, factors, envelopeVnd) {
    const picked = [];
    if (!stays[0]?.poiIds || !profile.startDate) return picked;
    const weekdays = tripWeekdayKeys(profile.startDate, profile.days);
    let walletVnd = Math.max(0, envelopeVnd) / (capacity.kMax + 1);
    let firstDay = 0;
    for (const { days, poiIds } of stays) {
        const nights = weekdays.slice(firstDay, firstDay + days)
            .filter((_, i) => isLodgingChargedDay(firstDay + i, profile.days, profile));
        firstDay += days;
        const own = items.filter((it) => poiIds.has(it.poi.id));
        let daytimeLeft = own.filter((it) => !isNightOnly(it.poi)).length;
        let slots = nights.length;
        const candidates = own.filter((it) => isNightPlace(it.poi));
        for (const it of [...candidates.filter((x) => x.pinned), ...candidates.filter((x) => !x.pinned)]) {
            if (slots === 0) break;
            const leg = it.leg ?? { hotelMinutes: 0, legCostVnd: 0 };
            const opensSomeNight = leg.hotelMinutes <= EVENING_MAX_LEG_MINUTES && nights.some((weekday) =>
                planEvening(it.poi, weekday, { legMinutes: leg.hotelMinutes, pace: profile.pace }).fits);
            const allDay = !isNightOnly(it.poi);
            const costVnd = (it.poi.price_vnd ?? 0) * factors.headcount + 2 * leg.legCostVnd * factors.vehicles;
            if (!opensSomeNight || (allDay && daytimeLeft <= days) || (!it.pinned && costVnd > walletVnd)) continue;
            picked.push({ ...it, moneyWeight: costVnd });
            walletVnd -= costVnd;
            slots--;
            if (allDay) daytimeLeft--;
        }
    }
    return picked;
}

/**
 * Select optimal subset of POIs within the trip's time and money capacity.
 *
 * O(n^2 + tổng theo tỉnh n_p * T_p * M) thời gian, O(max n_p * T_p * M) byte bộ nhớ.
 *
 * @param {object[]} validPois
 * @param {Map<string, number>} scores
 * @param {object} profile
 * @param {object} [options]
 * @param {object} [options.frame] - kết quả buildTripFrame; không có thì coi cả chuyến là một tỉnh và không xét tiền
 * @returns {{ selected: object[], eveningIds: string[], meta: object }}
 */
export function selectPois(validPois, scores, profile, options = {}) {
    if (!Array.isArray(validPois)) throw new TypeError("selectPois: validPois must be an array");
    if (!(scores instanceof Map)) throw new TypeError("selectPois: scores must be a Map");

    const capacityMinutes = computeCapacityMinutes(profile);
    const frame = options.frame ?? null;
    const capacity = dayCapacity(profile.pace);
    const activeMinutes = effectiveActiveMinutes(profile.pace);
    const factors = computeHeadcountFactors(profile);
    const selectableTypes = options.selectableTypes ? new Set(options.selectableTypes) : DEFAULT_SELECTABLE_TYPES;
    const similarityThreshold = options.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;
    const pinnedIds = new Set([...(profile.mustVisit ?? []), ...(profile.wishlist ?? [])]);

    const { candidates, droppedByType, droppedByScore, droppedInvalidWeight, droppedByReach } =
        partitionCandidates(validPois, scores, selectableTypes, pinnedIds, frame?.unreachable ?? new Set());
    const envelopeVnd = frame ? frame.budgetPlan.activityEnvelopeVnd : Infinity;
    const weighIn = (it, zone) => weigh(it, capacity, activeMinutes, factors, zone?.legs ?? frame?.legs);
    const stays = frame?.provinceDays
        ? chooseStays(frame, candidates, pinnedIds, profile, capacity, factors, envelopeVnd, weighIn)
        : [{ provinceId: ANY_PROVINCE, days: profile.days }];
    const stayIndex = new Map(stays.flatMap((s, i) => [...(s.poiIds ?? [])].map((id) => [id, i])));
    const stayOf = (id) => stayIndex.get(id) ?? 0;
    const moveVnd = stays.reduce((sum, s) => sum + (s.moveVnd ?? 0), 0);
    const outside = candidates.filter((it) => stays[0].poiIds && !stayIndex.has(it.poi.id));
    const weighed = candidates.filter((it) => !outside.includes(it)).map((it) => weighIn(it, stays[stayOf(it.poi.id)].zone));
    const evenings = pickEvenings(weighed, stays, frame, profile, capacity, factors, envelopeVnd);
    const eveningIds = new Set(evenings.map((it) => it.poi.id));
    const eveningVnd = evenings.reduce((sum, it) => sum + it.moneyWeight, 0);
    // Đã biết khung chuyến đi thì chỗ chỉ mở tối mà không được suất tối nào sẽ bị loại hẳn: ban ngày nó đóng cửa.
    const leftOver = weighed.filter((it) => !eveningIds.has(it.poi.id));
    const noEvening = frame ? leftOver.filter((it) => isNightOnly(it.poi)) : [];
    const items = leftOver.filter((it) => !noEvening.includes(it));

    const timeLeftOf = new Map(stays.map((s, i) => [i, Math.max(0, s.days * capacity.dayMinutes - (s.moveMinutes ?? 0))]));
    const { pinnedSelected, pinnedDropped, warnings, moneyLeft } = reservePinnedPois(items, timeLeftOf, envelopeVnd - eveningVnd - moveVnd, stayOf);
    for (const it of noEvening.filter((x) => x.pinned)) {
        pinnedDropped.push(it.poi.id);
        warnings.push({ code: "PINNED_NO_EVENING", poiId: it.poi.id });
    }
    const { dpItems, droppedBySimilarity } =
        filterSimilarCandidates(items, pinnedSelected, profile.days, similarityThreshold);

    const selected = [...pinnedSelected];
    const byProvince = [];
    let carryVnd = 0;
    for (const [index, { provinceId, days }] of stays.entries()) {
        const own = dpItems.filter((it) => stayOf(it.poi.id) === index);
        const moneyCapacity = moneyLeft * (days / profile.days) + carryVnd;
        const solved = solveProvince(own, timeLeftOf.get(index), moneyCapacity, capacity.floorMinutes);
        const { cells } = solved;
        const pinnedHere = pinnedSelected.filter((p) => stayOf(p.id) === index).length;
        const chosen = frame ? topUpCheapest(solved.chosen, own, days - pinnedHere) : solved.chosen;
        const ids = new Set(chosen.map((p) => p.id));
        const usedVnd = own.reduce((sum, it) => sum + (ids.has(it.poi.id) ? it.moneyWeight : 0), 0);
        if (Number.isFinite(moneyCapacity)) carryVnd = moneyCapacity - usedVnd;
        selected.push(...chosen);
        byProvince.push({ provinceId, days, candidates: own.length, chosen: chosen.length, ...cells });
    }
    selected.push(...evenings.map((it) => it.poi));
    selected.sort((a, b) => comparePois(a, b, scores));

    const picked = new Set(selected.map((p) => p.id));
    const pickedItems = items.filter((it) => picked.has(it.poi.id));
    const sum = (key) => pickedItems.reduce((total, it) => total + it[key], 0);
    for (const id of pinnedIds) {
        const poi = validPois.find((p) => p?.id === id);
        if (poi && !selectableTypes.has(poi.type)) warnings.push({ code: "PINNED_NOT_SELECTABLE", poiId: id, type: poi.type });
    }

    return {
        selected,
        stays,
        eveningIds: [...eveningIds],
        meta: {
            capacityMinutes, usedMinutes: sum("weight"), usedWeightMinutes: Math.round(sum("timeWeight")),
            maxPois: profile.days * capacity.kMax,
            activityEnvelopeVnd: Number.isFinite(envelopeVnd) ? envelopeVnd : null, usedVnd: sum("moneyWeight") + eveningVnd,
            totalScore: sum("score") + evenings.reduce((total, it) => total + it.score, 0), byProvince,
            eveningIds: [...eveningIds], droppedByZone: outside.map((it) => it.poi.id), droppedByEvening: noEvening.map((it) => it.poi.id),
            droppedByKnapsack: dpItems.filter((it) => !picked.has(it.poi.id)).map((it) => it.poi.id),
            droppedByType, droppedByScore, droppedInvalidWeight, droppedByReach, droppedBySimilarity, pinnedDropped, warnings
        }
    };
}

/**
 * Phong bì vé là số ước lượng, nên không được dùng nó để kết luận "vô nghiệm". Nếu knapsack lấy ít hơn một điểm
 * mỗi ngày thì thêm các điểm rẻ nhất cho đủ, rồi để Validate phán xử bằng hoá đơn thật.
 */
function topUpCheapest(chosen, own, minCount) {
    if (chosen.length >= minCount) return chosen;
    const ids = new Set(chosen.map((p) => p.id));
    const rest = own.filter((it) => !ids.has(it.poi.id)).sort((a, b) => a.moneyWeight - b.moneyWeight); // sort ổn định: hoà thì Score cao trước
    return [...chosen, ...rest.slice(0, minCount - chosen.length).map((it) => it.poi)];
}

function infeasibleFrame(frame, profile) {
    if (frame.provinceCount > profile.days) {
        return {
            errorReason: `${frame.provinceCount} tỉnh cần ít nhất ${frame.provinceCount} ngày, chuyến này chỉ có ${profile.days} ngày`,
            violation: { code: "PROVINCES_EXCEED_DAYS", provinces: frame.provinceCount, days: profile.days }
        };
    }
    if (frame.provinceDays && frame.emptyProvinces.length > 0) {
        return {
            errorReason: `Không còn điểm tham quan nào đi được ở: ${frame.emptyProvinces.join(", ")}`,
            violation: { code: "PROVINCE_DROPPED", provinceId: frame.emptyProvinces[0] }
        };
    }
    return null;
}

// Pipeline step wrapper (docs/spec.md, section 9).
// Reads ctx.validPois, ctx.scores, ctx.profile, ctx.tripFrame; writes ctx.selected, ctx.selectionMeta,
// ctx.eveningIds (điểm nào dành cho buổi tối), ctx.provinceDays (Group dùng) và ctx.budgetPlan (Order, Attach dùng).
export class KnapsackSelector {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const frame = ctx.tripFrame ?? buildTripFrame({
            validPois: ctx.validPois, profile: ctx.profile, edges: ctx.edges ?? this.options.edges
        });
        const problem = infeasibleFrame(frame, ctx.profile);
        if (problem) {
            return {
                ...ctx, selected: [], error: "NO_FEASIBLE_SET", errorReason: problem.errorReason,
                validation: { ok: false, violations: [problem.violation] }
            };
        }
        const { selected, eveningIds, stays, meta } = selectPois(ctx.validPois, ctx.scores, ctx.profile, { ...this.options, frame });
        return {
            ...ctx, tripFrame: frame, selected, eveningIds, selectionMeta: meta,
            provinceDays: frame.provinceDays && stays, budgetPlan: frame.budgetPlan
        };
    }
}
