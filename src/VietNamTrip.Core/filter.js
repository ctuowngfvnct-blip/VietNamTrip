// Step 1 of the pipeline: Filter (docs/spec.md, section 3).
// Removes every POI that breaks a hard constraint, before any scoring happens.
//
// Input : candidate POIs (already read by the repository) + TripProfile
// Output: { validPois, rejected, warnings }
//   - validPois: POIs that pass, in the same order as the input
//   - rejected : [{ poiId, reasons: [{ code, ... }] }], so every removal can be explained
//   - warnings : problems the user must be told about (for example a must-visit POI was dropped)
//
// Old prices/opening hours are NOT filtered here (BR 11.2): they only lose score later.

import { tripWeekdayKeys, parseOpeningRanges } from "./openingHours.js";

export const POI_TYPES = [
    "attraction",
    "restaurant",
    "lodging",
    "hospital",
    "pharmacy",
    "transport_hub",
    "shop",
    "experience"
];

const DIFFICULTIES = ["easy", "moderate", "hard"];

// Tag vocabulary used by the group-safety rules. Kept in one place so B can extend it
// without touching the logic below.
export const HIGH_RISK_TAGS = ["high-risk", "cliff", "deep-water", "diving", "rafting", "trekking"];
export const ROUGH_TERRAIN_TAGS = ["steep", "stairs"];
export const PET_FRIENDLY_TAG = "pet-friendly";
export const ALLERGY_SAFE_PREFIX = "allergy-safe:";
export const DIET_TAGS = { vegetarian: "vegetarian-friendly", halal: "halal" };

// Pet rule applies to venues only, not to medical or transport places.
const PET_RULE_TYPES = ["lodging", "restaurant", "attraction", "experience", "shop"];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isText(value) {
    return typeof value === "string" && value.trim() !== "";
}

function isPositiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isNonNegativeNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// Mandatory fields of BR 7.1. Returns the names of fields that are missing or invalid.
export function findMissingFields(poi) {
    const missing = [];

    if (!isText(poi.id)) missing.push("id");
    if (!isText(poi.name)) missing.push("name");
    if (!isText(poi.province_id)) missing.push("province_id");
    if (!POI_TYPES.includes(poi.type)) missing.push("type");
    if (typeof poi.lat !== "number" || !Number.isFinite(poi.lat)) missing.push("lat");
    if (typeof poi.lon !== "number" || !Number.isFinite(poi.lon)) missing.push("lon");
    if (poi.opening_hours === null || typeof poi.opening_hours !== "object" || Array.isArray(poi.opening_hours)) {
        missing.push("opening_hours");
    }
    if (!isNonNegativeNumber(poi.price_vnd)) missing.push("price_vnd");
    if (!Array.isArray(poi.tags)) missing.push("tags");
    if (!isText(poi.last_verified) || !ISO_DATE.test(poi.last_verified)) {
        missing.push("last_verified");
    }

    if (poi.type === "attraction") {
        const visit = poi.visit_minutes;
        if (!visit || !isPositiveNumber(visit.short) || !isPositiveNumber(visit.long)) {
            missing.push("visit_minutes");
        }
        if (!DIFFICULTIES.includes(poi.difficulty)) missing.push("difficulty");
    }

    return missing;
}

function normalizeList(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((item) => item != null).map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

function asArray(value) {
    return Array.isArray(value) ? value : [];
}

function normalizeProfile(profile) {
    if (!profile || typeof profile !== "object") {
        throw new TypeError("filterPois: profile is required");
    }

    return {
        // Throws when startDate or days are invalid.
        tripDays: new Set(tripWeekdayKeys(profile.startDate, profile.days)),
        provinceIds: new Set(asArray(profile.provinceIds)),
        mustAvoid: new Set(asArray(profile.mustAvoid)),
        mustVisit: asArray(profile.mustVisit),
        groups: new Set(normalizeList(profile.groupTypes)),
        accessibility: new Set(normalizeList(profile.accessibility)),
        allergies: normalizeList(profile.allergies),
        dietary: normalizeList(profile.dietary)
    };
}

// Opening hours: the POI must be open on at least one trip day.
// A weekday key that is absent counts as "not confirmed open".
// Returns null when fine, otherwise the rejection reason.
function checkOpeningHours(poi, tripDays) {
    let openOnSomeDay = false;

    for (const day of tripDays) {
        const value = poi.opening_hours[day];
        if (value === undefined) continue;

        const ranges = parseOpeningRanges(value);
        if (ranges === null) {
            return { code: "INVALID_OPENING_HOURS", day, value };
        }
        if (ranges.length > 0) openOnSomeDay = true;
    }

    return openOnSomeDay ? null : { code: "CLOSED_ALL_TRIP" };
}

function hasAnyTag(tags, wanted) {
    return wanted.some((tag) => tags.includes(tag));
}

function collectDietaryReasons(poi, tags, p) {
    if (poi.type !== "restaurant") return [];
    const reasons = [];
    for (const allergen of p.allergies) {
        if (!tags.includes(ALLERGY_SAFE_PREFIX + allergen)) {
            reasons.push({ code: "ALLERGY_UNCONFIRMED", allergen });
        }
    }
    for (const diet of p.dietary) {
        if (!tags.includes(DIET_TAGS[diet] ?? diet)) {
            reasons.push({ code: "DIET_UNCONFIRMED", diet });
        }
    }
    return reasons;
}

function collectSafetyReasons(poi, tags, p) {
    const reasons = [];
    const limitedMobility = ["wheelchair", "limited-walking", "stroller"].some((need) =>
        p.accessibility.has(need)
    );
    if (limitedMobility && poi.difficulty === "hard") {
        reasons.push({ code: "ACCESSIBILITY", detail: "difficulty-hard" });
    }
    if (p.accessibility.has("wheelchair") && hasAnyTag(tags, ROUGH_TERRAIN_TAGS)) {
        reasons.push({ code: "ACCESSIBILITY", detail: "steep-or-stairs" });
    }
    if (p.groups.has("children") && hasAnyTag(tags, HIGH_RISK_TAGS)) {
        reasons.push({ code: "CHILD_SAFETY" });
    }
    if (
        p.groups.has("seniors") &&
        (poi.difficulty === "hard" || hasAnyTag(tags, HIGH_RISK_TAGS) || hasAnyTag(tags, ROUGH_TERRAIN_TAGS))
    ) {
        reasons.push({ code: "SENIOR_SAFETY" });
    }
    if (p.groups.has("pets") && PET_RULE_TYPES.includes(poi.type) && !tags.includes(PET_FRIENDLY_TAG)) {
        reasons.push({ code: "PET_UNFRIENDLY" });
    }
    return reasons;
}

// Reasons of one POI that already has all mandatory fields.
function collectReasons(poi, p) {
    const reasons = [];
    const tags = normalizeList(poi.tags);
    if (!p.provinceIds.has(poi.province_id)) reasons.push({ code: "WRONG_PROVINCE" });
    if (p.mustAvoid.has(poi.id)) reasons.push({ code: "MUST_AVOID" });
    const hoursProblem = checkOpeningHours(poi, p.tripDays);
    if (hoursProblem) reasons.push(hoursProblem);
    return [...reasons, ...collectDietaryReasons(poi, tags, p), ...collectSafetyReasons(poi, tags, p)];
}

function collectMustVisitWarnings(mustVisit, rejected, pois) {
    const warnings = [];
    const rejectedById = new Map(rejected.map((entry) => [entry.poiId, entry]));
    const knownIds = new Set(pois.map((poi) => poi?.id));
    for (const id of mustVisit) {
        if (rejectedById.has(id)) {
            warnings.push({ code: "MUST_VISIT_DROPPED", poiId: id, reasons: rejectedById.get(id).reasons });
        } else if (!knownIds.has(id)) {
            warnings.push({ code: "MUST_VISIT_NOT_FOUND", poiId: id });
        }
    }
    return warnings;
}

export function filterPois(pois, profile) {
    if (!Array.isArray(pois)) throw new TypeError("filterPois: pois must be an array");
    const p = normalizeProfile(profile);
    const validPois = [];
    const rejected = [];

    for (const poi of pois) {
        const missing = poi && typeof poi === "object" ? findMissingFields(poi) : ["id"];
        // Without mandatory fields the other rules cannot be evaluated (BR 7.1).
        const reasons = missing.length > 0 ? [{ code: "MISSING_FIELD", fields: missing }] : collectReasons(poi, p);
        if (reasons.length === 0) validPois.push(poi);
        else rejected.push({ poiId: poi?.id ?? null, reasons });
    }
    // BR 8.1: pinned POIs are kept unless a hard constraint makes them impossible.
    return { validPois, rejected, warnings: collectMustVisitWarnings(p.mustVisit, rejected, pois) };
}

// Pipeline step wrapper (docs/spec.md, section 9).
// Reads ctx.pois and ctx.profile, writes ctx.validPois, ctx.rejected and ctx.warnings.
export class FilterStep {
    run(ctx) {
        const { validPois, rejected, warnings } = filterPois(ctx.pois, ctx.profile);
        return { ...ctx, validPois, rejected, warnings, filterWarnings: warnings };
    }
}
