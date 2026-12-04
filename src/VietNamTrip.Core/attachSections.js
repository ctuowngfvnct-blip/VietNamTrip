// Pure section builders for Step 7 (Attach): food, healthcare, backup, context, guide, and souvenirs.

import { parseOpeningRanges } from "./openingHours.js";
import { topKNearest } from "./spatialStructures.js";
import { getTravelInfo } from "./travelGraph.js";

const MEAL_WINDOWS = [
    { meal: "breakfast", window: "07:00-09:00", startMin: 7 * 60, endMin: 9 * 60 },
    { meal: "lunch", window: "11:30-13:30", startMin: 11 * 60 + 30, endMin: 13 * 60 + 30 },
    { meal: "dinner", window: "18:00-20:00", startMin: 18 * 60, endMin: 20 * 60 }
];
const EMERGENCY_NUMBERS = Object.freeze({ police: "113", fire: "114", ambulance: "115" });
const DRESS_CODE_TAGS = new Set(["pagoda", "temple", "spiritual", "heritage", "ethnic-culture"]);

function isOpenDuring(poi, weekday, startMin, endMin) {
    const ranges = parseOpeningRanges(poi?.opening_hours?.[weekday]);
    if (!ranges || ranges.length === 0) return false;
    return ranges.some((r) => r.start < endMin && r.end > startMin);
}

function is24HourVenue(poi) {
    const mon = poi?.opening_hours?.mon;
    const ranges = parseOpeningRanges(mon);
    return Boolean(ranges && ranges.some((r) => r.start === 0 && r.end >= 23 * 60 + 55));
}

function anchorNearTime(dayStops, lodging, targetMin) {
    if (!Array.isArray(dayStops) || dayStops.length === 0) return lodging;
    let best = dayStops[0].poi;
    let bestDiff = Infinity;
    for (const stop of dayStops) {
        const mid = ((stop.arriveMinutes ?? 540) + (stop.departMinutes ?? 600)) / 2;
        const diff = Math.abs(mid - targetMin);
        if (diff < bestDiff) {
            bestDiff = diff;
            best = stop.poi;
        }
    }
    return best;
}

export function buildFoodSection(scheduledDays, orderedDays, pois, edgeIndex, options) {
    const restaurants = pois.filter((p) => p?.type === "restaurant");
    const travelFn = (a, b) => getTravelInfo(a, b, edgeIndex, options);

    return scheduledDays.map((dayStops, idx) => {
        const dayInfo = orderedDays[idx] ?? {};
        const weekday = dayStops[0]?.weekday ?? "mon";
        const provinceId = dayStops[0]?.poi?.province_id ?? dayInfo.lodging?.province_id;
        const inProv = restaurants.filter((r) => !provinceId || r.province_id === provinceId);
        const usedToday = new Set();
        const meals = [];

        for (const slot of MEAL_WINDOWS) {
            const anchor = anchorNearTime(dayStops, dayInfo.lodging ?? inProv[0], slot.startMin);
            const openOnes = inProv.filter((r) => isOpenDuring(r, weekday, slot.startMin, slot.endMin));
            const nearest = topKNearest(anchor, openOnes, 5, travelFn);
            const fresh = nearest.find((x) => !usedToday.has(x.poi.id)) ?? nearest[0] ?? null;
            if (fresh) usedToday.add(fresh.poi.id);
            meals.push({
                meal: slot.meal,
                window: slot.window,
                chosen: fresh ? { id: fresh.poi.id, name: fresh.poi.name, priceVnd: fresh.poi.price_vnd ?? 0, travelMinutes: fresh.minutes } : null,
                alternatives: nearest.filter((x) => x.poi.id !== fresh?.poi.id).slice(0, 2).map((x) => ({ id: x.poi.id, name: x.poi.name, travelMinutes: x.minutes }))
            });
        }
        return { day: idx + 1, meals };
    });
}

export function buildHealthcareSection(orderedDays, scheduledDays, pois, edgeIndex, options) {
    const hospitals = pois.filter((p) => p?.type === "hospital");
    const pharmacies = pois.filter((p) => p?.type === "pharmacy");
    const travelFn = (a, b) => getTravelInfo(a, b, edgeIndex, options);
    const warnings = [];

    const byDay = orderedDays.map((dayInfo, idx) => {
        const anchor = dayInfo.lodging ?? scheduledDays[idx]?.[0]?.poi ?? null;
        const prov = anchor?.province_id;
        const hPool = hospitals.filter((h) => !prov || h.province_id === prov);
        const h24 = hPool.filter(is24HourVenue);
        const nearestHosp = topKNearest(anchor, h24.length > 0 ? h24 : hPool, 1, travelFn)[0] ?? null;
        const pPool = pharmacies.filter((ph) => !prov || ph.province_id === prov);
        const nearestPharm = topKNearest(anchor, pPool, 1, travelFn)[0] ?? null;
        if (nearestHosp && nearestHosp.minutes > 30) {
            warnings.push({ code: "HOSPITAL_OVER_30_MIN", day: idx + 1, hospitalId: nearestHosp.poi.id, minutes: nearestHosp.minutes });
        }
        return {
            day: idx + 1,
            anchorId: anchor?.id ?? null,
            nearestHospital: nearestHosp ? { id: nearestHosp.poi.id, name: nearestHosp.poi.name, minutes: nearestHosp.minutes, is24h: is24HourVenue(nearestHosp.poi) } : null,
            nearestPharmacy: nearestPharm ? { id: nearestPharm.poi.id, name: nearestPharm.poi.name, minutes: nearestPharm.minutes } : null
        };
    });
    return { emergencyNumbers: EMERGENCY_NUMBERS, byDay, warnings };
}

export function buildBackupSection(scheduledDays, pois, edgeIndex, options) {
    const travelFn = (a, b) => getTravelInfo(a, b, edgeIndex, options);
    const indoorCandidates = pois.filter(
        (p) => (p?.type === "attraction" || p?.type === "experience") && (p.tags ?? []).some((t) => String(t).toLowerCase() === "indoor")
    );
    const warnings = [];
    const items = [];

    scheduledDays.forEach((dayStops, idx) => {
        for (const stop of dayStops) {
            const tags = (stop.poi.tags ?? []).map((t) => String(t).toLowerCase());
            if (!tags.includes("outdoor")) continue;
            const pool = indoorCandidates.filter((c) => c.province_id === stop.poi.province_id && c.id !== stop.poi.id);
            const best = topKNearest(stop.poi, pool, 2, travelFn);
            if (best.length === 0) {
                warnings.push({ code: "NO_INDOOR_BACKUP", day: idx + 1, poiId: stop.poi.id });
            }
            items.push({
                day: idx + 1,
                outdoorPoiId: stop.poi.id,
                outdoorName: stop.poi.name,
                alternatives: best.map((x) => ({ id: x.poi.id, name: x.poi.name, minutes: x.minutes, km: x.km }))
            });
        }
    });
    return { items, warnings };
}

export function buildGuideAndContext(scheduledDays, pois, contextRecords, profile, scoreDetails) {
    const months = [...new Set(scheduledDays.flat().map((s) => Number(s.date.slice(5, 7))))];
    const usedProvs = new Set(profile?.provinceIds ?? []);
    const weatherRecords = (contextRecords ?? []).filter(
        (r) => usedProvs.has(r.province_id) && (months.length === 0 || months.includes(r.month))
    );
    const stalePoiIds = [...(scoreDetails?.entries() ?? [])].filter(([, d]) => d?.stale).map(([id]) => id);
    const allStops = scheduledDays.flat().map((s) => s.poi);
    const dressCodePois = allStops
        .filter((p) => (p.tags ?? []).some((t) => DRESS_CODE_TAGS.has(String(t).toLowerCase())))
        .map((p) => p.name);
    const souvenirs = pois
        .filter((p) => usedProvs.has(p.province_id) && (p.type === "shop" || (p.tags ?? []).some((t) => /specialty|shopping|market|craft/.test(String(t).toLowerCase()))))
        .map((p) => ({ id: p.id, name: p.name, provinceId: p.province_id }));

    return {
        context: { weatherRecords, stalePoiIds },
        practicalGuide: {
            emergencyNumbers: EMERGENCY_NUMBERS,
            dressCodeRequiredFor: dressCodePois,
            groupNotes: profile?.groupTypes ?? [],
            advisory: "Lịch trình chỉ mang tính gợi ý; luôn ưu tiên cảnh báo thời tiết và quy định tại điểm đến."
        },
        souvenirs
    };
}
