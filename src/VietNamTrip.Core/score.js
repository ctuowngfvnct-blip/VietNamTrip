// Step 2 of the pipeline: Score (docs/spec.md, section 4).
//
//   Score(p) = wi*I(p) + wg*G(p) + ws*S(p) + wr*R(p) + wu*U(p) - wc*C(p)
//
// Input : validPois (from Filter), TripProfile, context.json rows, score config
// Output: { scores, details }
//   - scores : Map<poiId, number> in [0, 1]. Negative raw scores are clamped to 0, and
//              Select drops every POI with score <= 0 (spec decision 2).
//   - details: Map<poiId, { raw, I, G, S, R, U, C, stale, pinned }> for explanations (BR 8.3).
//
// Every component is in [0, 1]. Nothing here is random, so the same input gives the same output.

import { computeHeadcountFactors } from "./budgetRules.js";
import { tripDates, tripMonths } from "./openingHours.js";
import { loadScoreConfig, effectiveWeights } from "./scoreConfig.js";
import { buildTripFrame } from "./tripFrame.js";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function clamp01(value) {
    return Math.min(1, Math.max(0, value));
}

function normalizeStrings(items) {
    if (!Array.isArray(items)) return [];
    return items.filter((item) => item != null).map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

function tagSet(poi) {
    return new Set(normalizeStrings(poi?.tags));
}

// I(p): share of the chosen interests (Q5) that this POI matches.
// Sở thích gắn với một loại địa điểm khác (vd "food" là chuyện của nhà hàng) không tính vào mẫu số của điểm tham quan,
// nếu không thì chỉ cần thích ăn ngon là mọi thắng cảnh bị chia đôi điểm.
export function interestMatch(poi, interests, config) {
    const wanted = [...new Set(normalizeStrings(interests))];
    if (wanted.length === 0) return 1;

    const tags = tagSet(poi);
    let matched = 0;
    let applicable = 0;

    for (const interest of wanted) {
        const interestTags = config.interestTags[interest] ?? [interest];
        const interestTypes = config.interestTypes?.[interest] ?? [];
        if (interestTags.some((tag) => tags.has(tag)) || interestTypes.includes(poi.type)) {
            matched++;
            applicable++;
        } else if (interestTypes.length === 0) {
            applicable++;
        }
    }
    return applicable === 0 ? 0 : matched / applicable;
}

// G(p): how well the POI suits the travel group (Q4, BR 5.2).
// For each group: 2 or more favored tags = 1, one tag = 0.5, none = 0. Groups are averaged.
export function groupFit(poi, groupTypes, config) {
    const groups = [...new Set(normalizeStrings(groupTypes))]
        .filter((group) => config.groupTags[group]);
    if (groups.length === 0) return config.neutral.group;

    const tags = tagSet(poi);
    let total = 0;
    for (const group of groups) {
        const matches = config.groupTags[group].filter((tag) => tags.has(tag)).length;
        total += Math.min(1, matches / 2);
    }
    return total / groups.length;
}

// Linear drop from 1 (at or below "good") to minFactor (at or above "bad").
function slopeFactor(value, good, bad, minFactor) {
    if (!Number.isFinite(value) || value <= good) return 1;
    if (value >= bad) return minFactor;
    return 1 - ((value - good) / (bad - good)) * (1 - minFactor);
}

function stormFactor(risk, table) {
    if (typeof risk === "number" && Number.isFinite(risk)) return 1 - clamp01(risk);
    if (typeof risk === "string") return table[risk.trim().toLowerCase()] ?? 1;
    return 1;
}

// How exposed a POI is to weather: outdoor 1, indoor 0, unknown or mixed 0.5.
function weatherExposure(poi) {
    const tags = tagSet(poi);
    const outdoor = tags.has("outdoor");
    const indoor = tags.has("indoor");
    if (outdoor && !indoor) return 1;
    if (indoor && !outdoor) return 0;
    return 0.5;
}

function hasWeatherData(record) {
    return (
        Number.isFinite(record.rain_mm) ||
        Number.isFinite(record.avg_temp_c) ||
        record.storm_flood_risk != null ||
        record.crowd_level != null
    );
}

// S(p): season and weather fit for one month. Rain and heat hit outdoor places;
// storm and flood risk hit everyone (roads), outdoor places more; peak season lowers all.
// A month without data is neutral (no known problem).
export function seasonFitForMonth(poi, record, config) {
    if (!record || !hasWeatherData(record)) return config.neutral.season;

    const w = config.weather;
    const exposure = weatherExposure(poi);

    const rain = slopeFactor(record.rain_mm, w.rainGoodMm, w.rainBadMm, w.rainMinFactor);
    const heat = slopeFactor(record.avg_temp_c, w.heatGoodC, w.heatBadC, w.heatMinFactor);
    const storm = stormFactor(record.storm_flood_risk, w.stormFactor);
    const crowd =
        typeof record.crowd_level === "string"
            ? w.crowdFactor[record.crowd_level.trim().toLowerCase()] ?? 1
            : 1;

    const rainEffect = 1 - exposure * (1 - rain);
    const heatEffect = 1 - exposure * (1 - heat);
    const stormEffect = 1 - (0.5 + 0.5 * exposure) * (1 - storm);

    return clamp01(rainEffect * heatEffect * stormEffect * crowd);
}

// R(p): popularity from the data, or neutral when it is missing.
export function popularityScore(poi, config) {
    const value = poi.popularity;
    if (typeof value !== "number" || !Number.isFinite(value)) return config.neutral.popularity;
    return clamp01(value);
}

// U(p): 1 for wishlist or must-visit POIs.
export function userPriority(poi, pinnedIds) {
    return pinnedIds.has(poi.id) ? 1 : 0;
}

// C(p): giá vé cả nhóm so với phần phong bì vé dành cho một điểm (spec decision 4).
// Tiền đã là ràng buộc cứng trong knapsack; C(p) chỉ còn là sở thích "đừng dồn hết tiền vào một chỗ".
// Không có budgetPlan (gọi hàm lẻ) thì so với cả ngân sách như trước.
export function costPenalty(poi, profile, config, budgetPlan = null) {
    const pace = profile.pace ?? "balanced";
    const perDay = config.poisPerDay[pace];
    if (perDay === undefined) {
        throw new Error(`pace must be one of ${Object.keys(config.poisPerDay).join(", ")}: ${pace}`);
    }
    if (typeof poi.price_vnd !== "number" || !Number.isFinite(poi.price_vnd)) return 1;
    if (!budgetPlan) return clamp01(poi.price_vnd / (profile.budgetVnd / (profile.days * perDay)));

    const groupPrice = poi.price_vnd * computeHeadcountFactors(profile).headcount;
    if (groupPrice === 0) return 0;
    if (budgetPlan.activityEnvelopeVnd <= 0) return 1;
    return clamp01(groupPrice / (budgetPlan.activityEnvelopeVnd / (profile.days * perDay)));
}

// BR 11.2: prices and opening hours verified more than `months` before the trip start are stale.
export function isStale(poi, startDate, months) {
    const verified = ISO_DATE.exec(typeof poi.last_verified === "string" ? poi.last_verified : "");
    if (!verified) return true;

    const start = ISO_DATE.exec(startDate);
    const limit = Date.UTC(Number(start[1]), Number(start[2]) - 1 - months, Number(start[3]));
    const verifiedAt = Date.UTC(Number(verified[1]), Number(verified[2]) - 1, Number(verified[3]));
    return verifiedAt < limit;
}

function checkProfile(profile) {
    if (!profile || typeof profile !== "object") {
        throw new TypeError("scorePois: profile is required");
    }
    if (typeof profile.budgetVnd !== "number" || !(profile.budgetVnd > 0)) {
        throw new RangeError(`budgetVnd must be a positive number: ${profile.budgetVnd}`);
    }
    // Throws when startDate or days are invalid.
    tripDates(profile.startDate, profile.days);
}

function contextMap(records) {
    const map = new Map();
    for (const record of records ?? []) {
        map.set(`${record.province_id}:${record.month}`, record);
    }
    return map;
}

export function scorePois(validPois, profile, contextRecords = [], config = loadScoreConfig(), budgetPlan = null) {
    if (!Array.isArray(validPois)) {
        throw new TypeError("scorePois: validPois must be an array");
    }
    checkProfile(profile);

    const w = effectiveWeights(config, profile.landmarks ?? "few");
    const records = contextMap(contextRecords);
    const months = tripMonths(profile.startDate, profile.days);
    const pinnedIds = new Set([...(profile.wishlist ?? []), ...(profile.mustVisit ?? [])]);

    const scores = new Map();
    const details = new Map();

    for (const poi of validPois) {
        const I = interestMatch(poi, profile.interests, config);
        const G = groupFit(poi, profile.groupTypes, config);

        // Average S over the days of the trip; each day uses the record of its own month.
        let seasonTotal = 0;
        for (const month of months) {
            seasonTotal += seasonFitForMonth(poi, records.get(`${poi.province_id}:${month}`), config);
        }
        const S = seasonTotal / months.length;

        const R = popularityScore(poi, config);
        const U = userPriority(poi, pinnedIds);
        const C = costPenalty(poi, profile, config, budgetPlan);
        const stale = isStale(poi, profile.startDate, config.stale.months);

        const raw =
            w.wi * I + w.wg * G + w.ws * S + w.wr * R + w.wu * U - w.wc * C -
            (stale ? config.stale.penalty : 0);

        scores.set(poi.id, clamp01(raw));
        details.set(poi.id, { raw, I, G, S, R, U, C, stale, pinned: U === 1 });
    }

    return { scores, details };
}

// Pipeline step wrapper (docs/spec.md, section 9).
// Reads ctx.validPois, ctx.profile and ctx.contextRecords; writes ctx.scores and ctx.scoreDetails.
export class ScoreStep {
    constructor(config = loadScoreConfig()) {
        this.config = config;
    }

    run(ctx) {
        checkProfile(ctx.profile);
        // C(p) cần biết phong bì vé, nên khung chuyến đi được dựng ở đây; Select dùng lại, không tính lần hai.
        const tripFrame = buildTripFrame({ validPois: ctx.validPois, profile: ctx.profile, edges: ctx.edges });
        const { scores, details } = scorePois(
            ctx.validPois,
            ctx.profile,
            ctx.contextRecords ?? [],
            this.config,
            tripFrame.budgetPlan
        );
        return { ...ctx, tripFrame, scores, scoreDetails: details };
    }
}
