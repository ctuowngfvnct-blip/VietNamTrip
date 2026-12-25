// Pure section builders for Step 7 (Attach): food, healthcare, backup, context, guide, and souvenirs.

import { computeHeadcountFactors, isLodgingChargedDay } from "./budgetRules.js";
import { parseOpeningRanges } from "./openingHours.js";
import { normalizeViText, topKNearest } from "./spatialStructures.js";
import { getTravelInfo } from "./travelGraph.js";

const LUNCH_START_DEFAULT = 11 * 60 + 30;
const CAFE_TAGS = new Set(["cafe", "coffee", "tea", "drinks", "beverage"]);
const CAFE_NAME_RE = /\b(ca phe|cafe|coffee|capuchino|cappuccino|espresso|tra sua|milk tea)\b/;
const MAIN_FOOD_NAME_RE = /\b(nha hang|quan an|com|pho|bun|mi|my|chay|lau|nuong|pizza|bbq|buffet|banh mi|chao|xoi|cuon|hai san|hotpot)\b/;
const EMERGENCY_NUMBERS = Object.freeze({ police: "113", fire: "114", ambulance: "115" });
const DRESS_CODE_TAGS = new Set(["pagoda", "temple", "spiritual", "heritage", "ethnic-culture"]);

function fmtHHMM(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function isPureCafe(poi) {
    const tags = (poi?.tags ?? []).map((t) => String(t).trim().toLowerCase());
    if (tags.some((t) => CAFE_TAGS.has(t))) return true;
    const text = normalizeViText(`${poi?.name ?? ""} ${poi?.id ?? ""}`);
    return CAFE_NAME_RE.test(text) && !MAIN_FOOD_NAME_RE.test(text);
}

function buildDayMealSlots(dayMeta, allStops) {
    const dayStops = allStops.filter((s) => !s.evening);
    const firstArrive = dayStops[0]?.arriveMinutes ?? 8 * 60;
    const bStart = 7 * 60;
    const bEnd = firstArrive > bStart + 30 ? Math.min(8 * 60, firstArrive) : 8 * 60;

    let lStart = dayMeta?.lunchBreak?.startMinutes ?? LUNCH_START_DEFAULT;
    let lEnd = dayMeta?.lunchBreak?.endMinutes ?? (LUNCH_START_DEFAULT + 60);
    if (!dayMeta?.lunchBreak && dayStops.some((s) => s.arriveMinutes < lEnd && s.departMinutes > lStart)) {
        const lastDepart = dayStops[dayStops.length - 1]?.departMinutes ?? lStart;
        lStart = Math.max(lStart, lastDepart);
        lEnd = lStart + 60;
    }

    const lastDepart = dayStops.length > 0 ? (dayStops[dayStops.length - 1].departMinutes ?? 0) : 0;
    // Tối còn đi chơi thì bữa tối theo đúng giờ Schedule đã chừa ra; không thì ăn thong thả.
    const evening = dayMeta?.evening;
    const dStart = evening?.dinnerStart ?? (lastDepart > 0 ? Math.max(18 * 60, lastDepart + 15) : 18 * 60);
    const dEnd = evening?.dinnerEnd ?? (dStart === 18 * 60 ? 20 * 60 : dStart + 90);

    return [
        { meal: "breakfast", startMin: bStart, endMin: bEnd, window: `${fmtHHMM(bStart)}-${fmtHHMM(bEnd)}` },
        { meal: "lunch", startMin: lStart, endMin: lEnd, window: `${fmtHHMM(lStart)}-${fmtHHMM(lEnd)}` },
        { meal: "dinner", startMin: dStart, endMin: dEnd, window: `${fmtHHMM(dStart)}-${fmtHHMM(dEnd)}` }
    ];
}

// Không quán nào vừa trần: khi đã có budgetPlan thì lấy (các) quán rẻ nhất, vì phong bì ăn được tính theo giá đó.
function cheapestOf(pool) {
    const min = Math.min(...pool.map((r) => r.price_vnd ?? 0));
    return pool.filter((r) => (r.price_vnd ?? 0) === min);
}

function resolveMealPool(openOnes, mealPriceCap, usedToday, strict) {
    const unusedOpen = openOnes.filter((r) => !usedToday.has(r.id));
    const baseOpen = unusedOpen.length > 0 ? unusedOpen : openOnes;
    const mainFood = baseOpen.filter((r) => !isPureCafe(r));
    if (Number.isFinite(mealPriceCap)) {
        const affordableMain = mainFood.filter((r) => (r.price_vnd ?? 0) <= mealPriceCap);
        if (affordableMain.length > 0) return affordableMain;
        const affordableAny = baseOpen.filter((r) => (r.price_vnd ?? 0) <= mealPriceCap);
        if (affordableAny.length > 0) return affordableAny;
        if (strict && baseOpen.length > 0) {
            const cheapest = cheapestOf(baseOpen);
            const cheapestMain = cheapest.filter((r) => !isPureCafe(r));
            return cheapestMain.length > 0 ? cheapestMain : cheapest;
        }
    }
    return mainFood.length > 0 ? mainFood : baseOpen;
}

function pickRestaurantForSlot(anchor, openOnes, usedToday, tripUsedCount, travelFn, mealPriceCap, { strict = false, pinnedIds = new Set() } = {}) {
    // Quán người dùng đã đánh sao được ưu tiên một lần trong chuyến, nếu mở đúng bữa.
    const starred = openOnes.filter((r) => pinnedIds.has(r.id) && !tripUsedCount.has(r.id));
    const pool = starred.length > 0 ? starred : resolveMealPool(openOnes, mealPriceCap, usedToday, strict);
    const rawNearest = topKNearest(anchor, pool, 12, travelFn);
    const nearest = rawNearest.length > 0 ? rawNearest : (pool[0] ? [{ poi: pool[0], minutes: 0, km: 0 }] : []);
    if (nearest.length === 0) return { fresh: null, nearest };

    let fresh = nearest.find((x) => !usedToday.has(x.poi.id) && (tripUsedCount.get(x.poi.id) ?? 0) === 0);
    if (!fresh) {
        const unusedToday = nearest.filter((x) => !usedToday.has(x.poi.id));
        if (unusedToday.length > 0) {
            fresh = unusedToday.reduce((best, cur) =>
                (tripUsedCount.get(cur.poi.id) ?? 0) < (tripUsedCount.get(best.poi.id) ?? 0) ? cur : best
            );
        } else {
            fresh = nearest[0];
        }
    }
    return { fresh, nearest };
}

function isOpenDuring(poi, weekday, startMin, endMin) {
    const ranges = parseOpeningRanges(poi?.opening_hours?.[weekday]);
    if (!ranges || ranges.length === 0) return false;
    return ranges.some((r) => r.start < endMin && r.end > startMin);
}

// Trời mưa thì đổi chỗ ngay trong khung giờ của điểm ngoài trời, nên chỗ thay thế phải đang mở suốt lượt ghé đó.
function coversVisit(poi, stop) {
    if (!stop.weekday || !poi.opening_hours) return true;
    const start = (stop.arriveMinutes ?? 0) + (stop.waitMinutes ?? 0);
    const end = start + Math.min(poi.visit_minutes?.short ?? 60, Math.max(0, (stop.departMinutes ?? start) - start));
    return (parseOpeningRanges(poi.opening_hours[stop.weekday]) ?? []).some((r) => r.start <= start && r.end >= end);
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

export function buildFoodSection(scheduledDays, orderedDays, pois, edgeIndex, options, scheduleMeta = null, profile = {}) {
    const restaurants = pois.filter((p) => p?.type === "restaurant");
    const travelFn = (a, b) => getTravelInfo(a, b, edgeIndex, options);
    const tripUsedCount = new Map();
    const { headcount, rooms } = computeHeadcountFactors(profile);
    const dailyBudget = Number.isFinite(profile?.budgetVnd) && profile.days > 0 ? profile.budgetVnd / profile.days : Infinity;
    const budgetPlan = options?.budgetPlan ?? null;
    const pinnedIds = new Set([...(profile?.mustVisit ?? []), ...(profile?.wishlist ?? [])]);
    const fallbackLodging = orderedDays.find((d) => d?.lodging)?.lodging ?? null;

    return scheduledDays.map((dayStops, idx) => {
        const dayInfo = orderedDays[idx] ?? {};
        const weekday = dayStops[0]?.weekday ?? scheduleMeta?.days?.[idx]?.weekday ?? "mon";
        const provinceId = dayStops[0]?.poi?.province_id ?? dayInfo.lodging?.province_id ?? profile?.provinceIds?.[0];
        const inProv = restaurants.filter((r) => !provinceId || r.province_id === provinceId);
        const fallbackAnchor = dayInfo.lodging ?? fallbackLodging ?? (inProv[0] ? { id: "__food_anchor__", lat: inProv[0].lat, lon: inProv[0].lon } : null);
        const dayLodgingCost = isLodgingChargedDay(idx, scheduledDays.length, profile)
            ? (dayInfo.lodging?.price_vnd ?? 0) * rooms
            : 0;
        const mealPriceCap = budgetPlan ? budgetPlan.mealCapVnd : Number.isFinite(dailyBudget)
            ? Math.max(0, (dailyBudget - dayLodgingCost) / (3 * headcount))
            : Infinity;
        const usedToday = new Set();
        const meals = [];

        for (const slot of buildDayMealSlots(scheduleMeta?.days?.[idx], dayStops)) {
            const anchor = anchorNearTime(dayStops, fallbackAnchor, slot.startMin);
            const openOnes = inProv.filter((r) => isOpenDuring(r, weekday, slot.startMin, slot.endMin));
            const { fresh, nearest } = pickRestaurantForSlot(anchor, openOnes, usedToday, tripUsedCount, travelFn, mealPriceCap, { strict: Boolean(budgetPlan), pinnedIds });
            if (fresh) {
                usedToday.add(fresh.poi.id);
                tripUsedCount.set(fresh.poi.id, (tripUsedCount.get(fresh.poi.id) ?? 0) + 1);
            }
            meals.push({
                meal: slot.meal,
                window: slot.window,
                startMinutes: slot.startMin,
                endMinutes: slot.endMin,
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
        if (!nearestHosp && prov) warnings.push({ code: "NO_HOSPITAL_IN_PROVINCE", day: idx + 1, provinceId: prov });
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
            if (stop.evening) continue; // tối mà mưa thì ở khách sạn, không cần chỗ thay thế
            const tags = (stop.poi.tags ?? []).map((t) => String(t).toLowerCase());
            if (!tags.includes("outdoor")) continue;
            const pool = indoorCandidates.filter((c) => c.province_id === stop.poi.province_id && c.id !== stop.poi.id && coversVisit(c, stop));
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

const SOUVENIRS_PER_PROVINCE = 5;

function isSouvenirPlace(p) {
    return p?.type === "shop" || (p?.tags ?? []).some((t) => /specialty|shopping|market|craft/.test(String(t).toLowerCase()));
}

// Mỗi tỉnh có trong lịch lấy K chỗ bán quà gần khách sạn nhất (không có thì gần điểm đầu tiên). O(P log K) mỗi tỉnh.
function buildSouvenirs(scheduledDays, orderedDays, pois, travelFn) {
    const anchorOf = new Map();
    scheduledDays.forEach((stops, i) => {
        const provinceId = stops[0]?.poi.province_id;
        if (provinceId && !anchorOf.has(provinceId)) anchorOf.set(provinceId, orderedDays[i]?.lodging ?? stops[0].poi);
    });
    return [...anchorOf].flatMap(([provinceId, anchor]) =>
        topKNearest(anchor, pois.filter((p) => p.province_id === provinceId && isSouvenirPlace(p)), SOUVENIRS_PER_PROVINCE, travelFn)
            .map(({ poi }) => ({ id: poi.id, name: poi.name, provinceId })));
}

export function buildGuideAndContext(scheduledDays, pois, contextRecords, profile, scoreDetails, { orderedDays = [], edgeIndex, options } = {}) {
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
    const souvenirs = buildSouvenirs(scheduledDays, orderedDays, pois, (a, b) => getTravelInfo(a, b, edgeIndex, options));

    return {
        context: { weatherRecords, stalePoiIds },
        practicalGuide: {
            emergencyNumbers: EMERGENCY_NUMBERS,
            dressCodeRequiredFor: dressCodePois,
            groupNotes: profile?.groupTypes ?? [],
            advisory: "This itinerary is only a suggestion; always follow weather warnings and local rules first."
        },
        souvenirs
    };
}
