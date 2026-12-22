// Step 5 of the pipeline: Order (docs/spec.md, sections 7 & 9; docs/schema.md, section 9.2).
// Orders each day's stops via IRouteOptimizer (Held-Karp <= 15 stops, NN + 2-opt > 15 stops),
// starting and ending at the selected lodging for that day.

import { computeHeadcountFactors } from "./budgetRules.js";
import { createRouteOptimizer } from "./routeOptimizers.js";
import { buildEdgeIndex, computeRouteMinutes, getTravelInfo } from "./travelGraph.js";

function primaryProvinceOfDay(dayStops, profile) {
    const counts = new Map();
    for (const poi of dayStops) {
        counts.set(poi.province_id, (counts.get(poi.province_id) ?? 0) + 1);
    }
    let bestProv = profile?.provinceIds?.[0] ?? null;
    let bestCount = -1;
    for (const [prov, count] of counts) {
        if (count > bestCount || (count === bestCount && prov < bestProv)) {
            bestCount = count;
            bestProv = prov;
        }
    }
    return bestProv;
}

function chooseLodgingForDay(dayStops, prevLodging, lodgings, profile, edgeIndex, options) {
    if (dayStops.length === 0) return prevLodging ?? null;
    const provinceId = primaryProvinceOfDay(dayStops, profile);
    const inProvince = lodgings.filter((l) => l.province_id === provinceId);
    if (inProvince.length === 0) return null;

    // BR 7.2.1: keep the same lodging across consecutive nights in the same province when valid.
    if (prevLodging && inProvince.some((l) => l.id === prevLodging.id)) {
        return prevLodging;
    }
    const { rooms } = computeHeadcountFactors(profile);
    const nightCap = Number.isFinite(profile?.budgetVnd) && profile.days > 0
        ? ((profile.budgetVnd / profile.days) * 0.7) / rooms
        : Infinity;
    const affordable = inProvince.filter((l) => (l.price_vnd ?? 0) <= nightCap);
    const pool = affordable.length > 0 ? affordable : inProvince;
    let best = null;
    let bestScore = Infinity;
    for (const lodging of pool) {
        const travelSum = dayStops.reduce(
            (sum, s) => sum + getTravelInfo(lodging, s, edgeIndex, options).minutes,
            0
        );
        const priceTie = (lodging.price_vnd ?? 0) * 1e-6;
        const score = travelSum + (affordable.length === 0 ? (lodging.price_vnd ?? 0) : priceTie);
        if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && (!best || lodging.id < best.id))) {
            bestScore = score;
            best = lodging;
        }
    }
    return best;
}

function resolveLodgingPool(ctx) {
    const validLodgings = (ctx.validPois ?? []).filter((p) => p?.type === "lodging");
    if (validLodgings.length > 0) return validLodgings;
    return (ctx.pois ?? []).filter((p) => p?.type === "lodging");
}

/**
 * Order daily stop lists to minimize total travel time from/to lodging.
 * @param {Object[][]} days
 * @param {Object[]} [edges]
 * @param {Object[]} [lodgings]
 * @param {Object} [profile]
 * @param {Object} [options]
 */
export function orderDays(days, edges = [], lodgings = [], profile = {}, options = {}) {
    if (!Array.isArray(days)) throw new TypeError("orderDays: days must be an array");
    const edgeIndex = buildEdgeIndex(edges);
    const orderedDays = [];
    const warnings = [];
    let prevLodging = null;
    let totalTravelMinutes = 0;

    for (let i = 0; i < days.length; i++) {
        const dayStops = Array.isArray(days[i]) ? days[i] : [];
        const lodging = chooseLodgingForDay(dayStops, prevLodging, lodgings, profile, edgeIndex, options);
        if (dayStops.length > 0 && !lodging) {
            warnings.push({ code: "NO_LODGING_FOR_DAY", day: i + 1, provinceId: primaryProvinceOfDay(dayStops, profile) });
        }
        const { optimizer, algorithm } = createRouteOptimizer(dayStops.length, edgeIndex, options);
        const stops = optimizer.solve(dayStops, lodging, lodging);
        const travelMinutes = computeRouteMinutes(stops, lodging, lodging, edgeIndex, options);
        totalTravelMinutes += travelMinutes;
        if (lodging) prevLodging = lodging;
        orderedDays.push({ day: i + 1, lodging, stops, travelMinutes, algorithm });
    }
    return { orderedDays, meta: { totalTravelMinutes, warnings } };
}

/** Pipeline step wrapper for Order (docs/spec.md, section 9). */
export class OrderStep {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const lodgings = this.options.lodgings ?? resolveLodgingPool(ctx);
        const { orderedDays, meta } = orderDays(
            ctx.days,
            ctx.edges ?? this.options.edges ?? [],
            lodgings,
            ctx.profile,
            this.options
        );
        return {
            ...ctx,
            orderedDays,
            orderMeta: meta,
            warnings: [...(ctx.warnings ?? []), ...meta.warnings]
        };
    }
}
