// Step 6 of the pipeline: Schedule (docs/spec.md, section 7 & Appendix A; docs/schema.md, section 9.2).
// Assigns concrete arrival/departure times and waiting durations respecting opening hours,
// pace buffers, and smart start-time shifting to avoid long morning waits.

import { planEvening } from "./evening.js";
import { estimateInterProvinceTransfer, resolveDayAnchor } from "./interProvinceTravel.js";
import { parseOpeningRanges, tripDates, tripWeekdayKeys } from "./openingHours.js";
import { effectiveActiveMinutes, getPaceRule } from "./paceConfig.js";
import { buildEdgeIndex, getTravelInfo } from "./travelGraph.js";

export const DEFAULT_START_MINUTES = 8 * 60;
const MAX_SHIFT_MINUTES = 11 * 60;
const LUNCH_WINDOW_START = 11 * 60 + 30;
const LUNCH_DURATION_MINUTES = 60;
const LUNCH_STRADDLE_END = 13 * 60;

export function formatMinutesAsHHMM(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function resolveOpeningWindow(poi, weekday, rawArrive) {
    const rawHours = poi?.opening_hours?.[weekday];
    const ranges = parseOpeningRanges(rawHours);
    if (!ranges || ranges.length === 0) {
        return { openStart: rawArrive, openEnd: rawArrive, closedAllDay: true };
    }
    const matching = ranges.find((r) => r.end > rawArrive) ?? ranges[ranges.length - 1];
    return { openStart: matching.start, openEnd: matching.end, closedAllDay: false };
}

function buildScheduledStop(poi, prev, cursor, weekday, dateIso, edgeIndex, options) {
    const travel = prev ? getTravelInfo(prev, poi, edgeIndex, options).minutes : 0;
    const rawArrive = cursor + travel;
    const win = resolveOpeningWindow(poi, weekday, rawArrive);
    const waitMinutes = !win.closedAllDay && rawArrive < win.openStart ? win.openStart - rawArrive : 0;
    const visitMinutes = poi.visit_minutes?.short ?? 60;
    const depart = rawArrive + waitMinutes + visitMinutes;
    const closedViolation = win.closedAllDay || depart > win.openEnd;
    const violationReason = win.closedAllDay ? "CLOSED_ON_DAY" : closedViolation ? "CLOSES_BEFORE_DEPART" : null;
    return {
        poi,
        arrive: formatMinutesAsHHMM(rawArrive),
        depart: formatMinutesAsHHMM(depart),
        arriveMinutes: rawArrive,
        departMinutes: depart,
        waitMinutes,
        travelMinutesFromPrev: travel,
        visitMinutes,
        date: dateIso,
        weekday,
        closedViolation,
        violationReason
    };
}

function makeLunchBreak(startMinutes) {
    const start = Math.round(startMinutes);
    const end = start + LUNCH_DURATION_MINUTES;
    return {
        startMinutes: start,
        endMinutes: end,
        start: formatMinutesAsHHMM(start),
        end: formatMinutesAsHHMM(end)
    };
}

function shouldTakeLunchBeforeStop(cursor, rawArrive, projectedDepart, stopIndex) {
    if (stopIndex <= 0) return false;
    return (
        cursor >= LUNCH_WINDOW_START ||
        rawArrive >= LUNCH_WINDOW_START ||
        (rawArrive < 12 * 60 && projectedDepart > LUNCH_STRADDLE_END)
    );
}

function resolveFallbackLunchBreak(scheduled, returnMinutes) {
    if (scheduled.length === 0) return makeLunchBreak(LUNCH_WINDOW_START);
    const firstEffectiveStart = scheduled[0].arriveMinutes + scheduled[0].waitMinutes;
    if (firstEffectiveStart >= 12 * 60 + 30) return makeLunchBreak(LUNCH_WINDOW_START);
    return makeLunchBreak(Math.max(LUNCH_WINDOW_START, returnMinutes));
}

function scheduleStopsFromStart(stops, lodging, weekday, dateIso, startMinutes, edgeIndex, options) {
    let cursor = startMinutes;
    let prev = lodging;
    let totalTravel = 0;
    let totalVisit = 0;
    let totalWait = 0;
    let closedViolations = 0;
    let lunchBreak = options.preInsertedLunchBreak ?? null;
    let midRouteLunchMinutes = 0;
    const scheduled = [];

    for (let i = 0; i < stops.length; i++) {
        const poi = stops[i];
        let entry = buildScheduledStop(poi, prev, cursor, weekday, dateIso, edgeIndex, options);
        if (!lunchBreak && shouldTakeLunchBeforeStop(cursor, entry.arriveMinutes, entry.departMinutes, i)) {
            lunchBreak = makeLunchBreak(Math.max(cursor, LUNCH_WINDOW_START));
            midRouteLunchMinutes = LUNCH_DURATION_MINUTES;
            cursor = lunchBreak.endMinutes;
            entry = buildScheduledStop(poi, prev, cursor, weekday, dateIso, edgeIndex, options);
        }
        if (entry.closedViolation) closedViolations++;
        totalTravel += entry.travelMinutesFromPrev;
        totalVisit += entry.visitMinutes;
        totalWait += entry.waitMinutes;
        scheduled.push(entry);
        cursor = entry.departMinutes;
        prev = poi;
    }
    const returnTravel = stops.length > 0 && lodging ? getTravelInfo(prev, lodging, edgeIndex, options).minutes : 0;
    // Điểm cuối kéo qua trưa mà vẫn chưa ăn: ăn ngay khi rời điểm đó, đừng đợi về tới khách sạn lúc 16 giờ.
    if (!lunchBreak && scheduled.length > 0 && cursor >= LUNCH_WINDOW_START && cursor + returnTravel > LUNCH_STRADDLE_END) {
        const ateBefore = scheduled[0].arriveMinutes + scheduled[0].waitMinutes >= 12 * 60 + 30;
        if (!ateBefore) {
            lunchBreak = makeLunchBreak(cursor);
            midRouteLunchMinutes = LUNCH_DURATION_MINUTES;
            cursor = lunchBreak.endMinutes;
        }
    }
    const returnMinutes = cursor + returnTravel;
    if (!lunchBreak) lunchBreak = resolveFallbackLunchBreak(scheduled, returnMinutes);
    return { scheduled, returnMinutes, lunchBreak, midRouteLunchMinutes, totalTravel: totalTravel + returnTravel, totalVisit, totalWait, closedViolations };
}

function chooseBestStartSchedule(stops, lodging, weekday, dateIso, paceRule, edgeIndex, options) {
    const defaultStart = options.startMinutes ?? DEFAULT_START_MINUTES;
    const base = scheduleStopsFromStart(stops, lodging, weekday, dateIso, defaultStart, edgeIndex, options);
    if (stops.length === 0 || base.scheduled[0].waitMinutes <= 30) {
        return { ...base, startMinutes: defaultStart };
    }
    const firstTravel = base.scheduled[0].travelMinutesFromPrev;
    const win = resolveOpeningWindow(stops[0], weekday, defaultStart + firstTravel);
    if (win.closedAllDay) return { ...base, startMinutes: defaultStart };
    const candidateStart = Math.min(MAX_SHIFT_MINUTES, Math.max(defaultStart, win.openStart - firstTravel));
    if (candidateStart <= defaultStart) return { ...base, startMinutes: defaultStart };
    const shifted = scheduleStopsFromStart(stops, lodging, weekday, dateIso, candidateStart, edgeIndex, options);
    const fitsWindow = shifted.closedViolations <= base.closedViolations && shifted.totalWait < base.totalWait;
    return fitsWindow ? { ...shifted, startMinutes: candidateStart } : { ...base, startMinutes: defaultStart };
}

function normalizeDayInputs(orderedDays) {
    return orderedDays.map((entry, idx) =>
        Array.isArray(entry)
            ? { day: idx + 1, lodging: null, stops: entry, evening: null }
            : { day: entry.day ?? idx + 1, lodging: entry.lodging ?? null, stops: entry.stops ?? [], evening: entry.evening ?? null }
    );
}

// Đổi khách sạn trong cùng một tỉnh: sáng ra phải chở đồ từ chỗ cũ sang chỗ mới rồi mới đi chơi. Giờ và tiền lấy từ đồ thị đường đi.
function hotelTransferBetween(from, to, departMinutes, edgeIndex, options) {
    if (!from || !to || from.id === to.id || from.province_id !== to.province_id) return null;
    const travel = getTravelInfo(from, to, edgeIndex, options);
    return { isHotelTransfer: true, from: from.id, to: to.id, mode: "road", ...travel, departMinutes, arriveMinutes: departMinutes + travel.minutes };
}

function resolveTransferScheduleOptions(prevDay, curDay, edgeIndex, options) {
    const baseStart = options.startMinutes ?? DEFAULT_START_MINUTES;
    const rawTransfer = prevDay
        ? estimateInterProvinceTransfer(resolveDayAnchor(prevDay, [], true), resolveDayAnchor(curDay, [], false), baseStart)
            ?? hotelTransferBetween(prevDay.lodging, curDay.lodging, baseStart, edgeIndex, options)
        : null;
    if (!rawTransfer) return { transfer: null, dayOptions: options };
    const transfer = {
        ...rawTransfer,
        depart: formatMinutesAsHHMM(rawTransfer.departMinutes),
        arrive: formatMinutesAsHHMM(rawTransfer.arriveMinutes)
    };
    const arrivesAtLunch = transfer.arriveMinutes >= 11 * 60 && transfer.arriveMinutes <= 13 * 60;
    const preInsertedLunchBreak = arrivesAtLunch ? makeLunchBreak(transfer.arriveMinutes) : null;
    const startMinutes = Math.min(16 * 60, preInsertedLunchBreak ? preInsertedLunchBreak.endMinutes : transfer.arriveMinutes);
    return { transfer, dayOptions: { ...options, startMinutes, preInsertedLunchBreak } };
}

function buildDaySummary(day, dateIso, weekday, lodging, run, paceRule, bufferMinutes, transfer = null) {
    const spanMinutes = run.scheduled.length > 0
        ? Math.max(0, run.returnMinutes - run.startMinutes - (run.midRouteLunchMinutes ?? 0))
        : 0;
    const maxActiveMinutes = paceRule.maxActiveHours * 60;
    const effectiveMaxActiveMinutes = maxActiveMinutes - bufferMinutes;
    const dayWarnings = [];
    if (run.closedViolations > 0) dayWarnings.push({ code: "STOP_CLOSED_VIOLATION", day, count: run.closedViolations });
    if (spanMinutes > effectiveMaxActiveMinutes) {
        dayWarnings.push({ code: "DAY_ACTIVE_TIME_EXCEEDED", day, spanMinutes, limitMinutes: effectiveMaxActiveMinutes });
    }
    return {
        warnings: dayWarnings,
        summary: {
            day, date: dateIso, weekday, lodgingId: lodging?.id ?? null,
            startTime: formatMinutesAsHHMM(run.startMinutes),
            returnTime: formatMinutesAsHHMM(run.returnMinutes),
            totalTravelMinutes: run.totalTravel, totalVisitMinutes: run.totalVisit,
            totalWaitMinutes: run.totalWait, bufferMinutes, maxActiveMinutes, effectiveMaxActiveMinutes,
            startMinutes: run.startMinutes, returnMinutes: run.returnMinutes, totalSpanMinutes: spanMinutes, closedViolations: run.closedViolations,
            lunchBreak: run.lunchBreak,
            ...(transfer && { [transfer.isHotelTransfer ? "hotelTransfer" : "interProvinceTransfer"]: transfer })
        }
    };
}

/** Xếp giờ cho chỗ chơi tối: ăn tối gần khách sạn, đi một vòng khách sạn - chỗ chơi - khách sạn. O(1). */
function scheduleEvening(poi, lodging, weekday, dateIso, dayReturnMinutes, pace, edgeIndex, options) {
    const legMinutes = getTravelInfo(lodging, poi, edgeIndex, options).minutes;
    const times = planEvening(poi, weekday, { legMinutes, dayReturnMinutes, pace });
    const stop = {
        poi, evening: true,
        arrive: formatMinutesAsHHMM(times.arrive), depart: formatMinutesAsHHMM(times.depart),
        arriveMinutes: times.arrive, departMinutes: times.depart,
        waitMinutes: times.wait, travelMinutesFromPrev: legMinutes, visitMinutes: times.visit,
        date: dateIso, weekday, closedViolation: times.reason === "EVENING_CLOSED", violationReason: times.reason
    };
    return { stop, times: { poiId: poi.id, legMinutes, ...times, returnTime: formatMinutesAsHHMM(times.back) } };
}

/**
 * Chạy đồng hồ cho đúng một ngày. Order cũng gọi hàm này để biết một thứ tự có bị trúng giờ đóng cửa không.
 * `dayOptions.startMinutes` là giờ xuất phát (đã cộng chặng chuyển tỉnh hoặc đổi khách sạn nếu có). O(m), m là số điểm trong ngày.
 */
export function simulateDay(prevDay, curDay, { weekday, dateIso, paceRule, edgeIndex, options = {} }) {
    const { transfer, dayOptions } = resolveTransferScheduleOptions(prevDay, curDay, edgeIndex, options);
    const run = chooseBestStartSchedule(curDay.stops, curDay.lodging, weekday, dateIso, paceRule, edgeIndex, dayOptions);
    return { run, transfer, dayOptions };
}

/**
 * Schedule arrival and departure times for each ordered day.
 * @param {Array<Object|Object[]>} orderedDays
 * @param {Object} profile
 * @param {Object[]} [edges]
 * @param {Object} [options]
 */
export function scheduleDays(orderedDays, profile, edges = [], options = {}) {
    if (!Array.isArray(orderedDays)) throw new TypeError("scheduleDays: orderedDays must be an array");
    const paceRule = getPaceRule(profile?.pace ?? "balanced");
    const dates = tripDates(profile.startDate, profile.days);
    const weekdays = tripWeekdayKeys(profile.startDate, profile.days);
    const edgeIndex = buildEdgeIndex(edges);
    const normalized = normalizeDayInputs(orderedDays);
    const bufferMinutes = paceRule.maxActiveHours * 60 - effectiveActiveMinutes(profile?.pace);

    const scheduledDays = [];
    const daysMeta = [];
    const warnings = [];

    for (let i = 0; i < normalized.length; i++) {
        const { day, lodging, evening } = normalized[i];
        const dateIso = dates[i]?.toISOString().slice(0, 10) ?? profile.startDate;
        const weekday = weekdays[i] ?? weekdays[0];
        const { run, transfer } = simulateDay(i > 0 ? normalized[i - 1] : null, normalized[i], { weekday, dateIso, paceRule, edgeIndex, options });
        const built = buildDaySummary(day, dateIso, weekday, lodging, run, paceRule, bufferMinutes, transfer);
        const night = evening
            ? scheduleEvening(evening, lodging, weekday, dateIso, run.scheduled.length > 0 ? run.returnMinutes : 0, profile?.pace, edgeIndex, options)
            : null;
        scheduledDays.push(night ? [...run.scheduled, night.stop] : run.scheduled);
        daysMeta.push(night ? { ...built.summary, evening: night.times } : built.summary);
        warnings.push(...built.warnings);
    }
    return { scheduledDays, meta: { days: daysMeta, warnings } };
}

/** Pipeline step wrapper for Schedule (docs/spec.md, section 9). */
export class ScheduleStep {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const sourceDays = ctx.orderedDays ?? ctx.days;
        const { scheduledDays, meta } = scheduleDays(
            sourceDays,
            ctx.profile,
            ctx.edges ?? this.options.edges ?? [],
            this.options
        );
        return {
            ...ctx,
            scheduledDays,
            scheduleMeta: meta,
            warnings: [...(ctx.warnings ?? []), ...meta.warnings]
        };
    }
}
