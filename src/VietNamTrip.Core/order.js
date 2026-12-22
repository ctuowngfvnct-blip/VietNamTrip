// Step 5 of the pipeline: Order (docs/spec.md, sections 7 & 9; docs/schema.md, section 9.2).
// Orders each day's stops via IRouteOptimizer (Held-Karp <= 15 stops, NN + 2-opt > 15 stops),
// starting and ending at the selected lodging for that day.

import { splitEvening } from "./evening.js";
import { chooseLodgingForStops, primaryProvinceOfDay } from "./lodgingChoice.js";
import { tripWeekdayKeys } from "./openingHours.js";
import { getPaceRule } from "./paceConfig.js";
import { HELD_KARP_MAX_STOPS, createRouteOptimizer } from "./routeOptimizers.js";
import { DEFAULT_START_MINUTES as DAY_START_MINUTES, simulateDay } from "./schedule.js";
import { solveWithTimeWindows } from "./timeWindowRoute.js";
import { buildEdgeIndex, computeRouteMinutes } from "./travelGraph.js";

/**
 * Ngày không có điểm nào thì mượn khách sạn của ngày gần nhất có điểm (hoà thì ngày trước) trong cùng tỉnh.
 * Khách vẫn phải ngủ: nếu để trống, tiền phòng đêm đó biến mất và việc làm rỗng một ngày lại trông như một cách tiết kiệm.
 */
function lodgingForEmptyDay(index, chosen, provinceOfDay) {
    for (let gap = 1; gap < chosen.length; gap++) {
        for (const j of [index - gap, index + gap]) {
            const sameProvince = !provinceOfDay || provinceOfDay[j] === provinceOfDay[index];
            if (chosen[j] && sameProvince) return chosen[j];
        }
    }
    return null;
}

/**
 * Đường ngắn nhất mà trúng giờ đóng cửa thì thử lại bằng Held-Karp có cửa sổ thời gian. Chỉ đổi thứ tự khi đồng hồ
 * của Schedule xác nhận ít điểm bị đóng cửa hơn và ngày đó vẫn trong trần đi đường.
 */
function respectOpeningHours(entry, prevEntry, dayIndex, calendar, profile, edgeIndex, options) {
    if (!calendar || entry.stops.length < 2 || entry.stops.length > HELD_KARP_MAX_STOPS) return entry;
    const paceRule = getPaceRule(profile.pace);
    const context = { weekday: calendar[dayIndex], dateIso: "", paceRule, edgeIndex, options };
    const closedOf = (stops) => simulateDay(prevEntry, { ...entry, stops }, context);
    const current = closedOf(entry.stops);
    if (current.run.closedViolations === 0) return entry;

    const stops = solveWithTimeWindows(entry.stops, entry.lodging, {
        weekday: calendar[dayIndex],
        startMinutes: current.dayOptions.startMinutes ?? DAY_START_MINUTES,
        hadLunch: Boolean(current.dayOptions.preInsertedLunchBreak),
        edgeIndex,
        options
    });
    if (!stops) return entry;
    const travelMinutes = computeRouteMinutes(stops, entry.lodging, entry.lodging, edgeIndex, options);
    const better = closedOf(stops).run.closedViolations < current.run.closedViolations;
    return better && travelMinutes <= Math.max(paceRule.maxTravelMinutes, entry.travelMinutes)
        ? { ...entry, stops, travelMinutes, algorithm: "held-karp-time-windows" }
        : entry;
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
    let totalTravelMinutes = 0;
    // Đường ngắn nhất chỉ tính cho ban ngày. Chỗ chơi tối đi riêng một vòng từ khách sạn, Schedule xếp giờ sau.
    const split = days.map((d) => splitEvening(Array.isArray(d) ? d : [], options.eveningIds));
    const stopsOfDay = split.map((s) => s.daytime);
    const provinceOfDay = options.provinceDays?.flatMap((s) => Array(s.days).fill(s.provinceId)) ?? null;
    let prevLodging = null;
    const chosen = stopsOfDay.map((stops) => {
        const lodging = chooseLodgingForStops(stops, prevLodging, lodgings, profile, edgeIndex, options);
        prevLodging = lodging ?? prevLodging;
        return lodging;
    });

    const calendar = profile?.startDate && profile.days === days.length ? tripWeekdayKeys(profile.startDate, profile.days) : null;

    for (let i = 0; i < days.length; i++) {
        const dayStops = stopsOfDay[i];
        const lodging = dayStops.length > 0 ? chosen[i] : lodgingForEmptyDay(i, chosen, provinceOfDay);
        if (dayStops.length > 0 && !lodging) {
            warnings.push({ code: "NO_LODGING_FOR_DAY", day: i + 1, provinceId: primaryProvinceOfDay(dayStops, profile) });
        }
        const { optimizer, algorithm } = createRouteOptimizer(dayStops.length, edgeIndex, options);
        const stops = optimizer.solve(dayStops, lodging, lodging);
        const travelMinutes = stops.length > 0 ? computeRouteMinutes(stops, lodging, lodging, edgeIndex, options) : 0;
        const entry = respectOpeningHours(
            { day: i + 1, lodging, stops, travelMinutes, algorithm },
            orderedDays[i - 1] ?? null, i, calendar, profile, edgeIndex, options
        );
        totalTravelMinutes += entry.travelMinutes;
        const evening = split[i].evening[0];
        orderedDays.push(evening ? { ...entry, evening } : entry);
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
            { ...this.options, budgetPlan: ctx.budgetPlan ?? null, provinceDays: ctx.provinceDays ?? null, eveningIds: ctx.eveningIds ?? null }
        );
        return {
            ...ctx,
            orderedDays,
            orderMeta: meta,
            warnings: [...(ctx.warnings ?? []), ...meta.warnings]
        };
    }
}
