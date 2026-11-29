// Step 3 of the pipeline: Select (docs/spec.md, sections 5 and 10).
//
// Solves a 1D 0/1 Knapsack problem over time capacity (in minutes) to pick the subset
// of POIs with maximum total Score:
//   dp[w] = max(dp[w], score[i] + dp[w - weight[i]])   for w from W down to weight[i]
//
// Rules (docs/spec.md, sections 5, 7, 10):
//   - Capacity W = days * maxHoursPerDay(pace) * 60 minutes.
//   - Weight of each POI = visit_minutes.short (minutes).
//   - Only selectable types (default: attraction, experience) enter knapsack;
//     restaurants, lodging, hospitals, etc. are handled later by Attach.
//   - POIs with score <= 0 are dropped before knapsack.
//   - Pinned POIs (mustVisit, wishlist) are reserved first if they fit in capacity.
//   - Near-similar POIs of the same type are capped at `days` (1/day) unless pinned.
//   - Ties are broken by: higher score -> higher rating/popularity -> lower price -> id.

export const PACE_HOURS_PER_DAY = {
    relaxed: 7,
    balanced: 9,
    packed: 11
};

const DEFAULT_SELECTABLE_TYPES = new Set(["attraction", "experience"]);
const SCORE_EPS = 1e-12;
const DEFAULT_SIMILARITY_THRESHOLD = 0.6;

/**
 * Compute time capacity in minutes for the trip.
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
    const pace = profile.pace ?? "balanced";
    const hours = PACE_HOURS_PER_DAY[pace];
    if (hours === undefined) {
        throw new RangeError(`pace must be one of ${Object.keys(PACE_HOURS_PER_DAY).join(", ")}: ${pace}`);
    }
    return profile.days * hours * 60;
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

/**
 * Run 1D 0/1 Knapsack DP with backtracking.
 * @param {Array<{poi: object, weight: number, score: number}>} items
 * @param {number} capacity
 * @returns {object[]}
 */
function solveKnapsackDP(items, capacity) {
    const n = items.length;
    if (n === 0 || capacity <= 0) return [];

    const dp = new Float64Array(capacity + 1);
    const keep = Array.from({ length: n }, () => new Uint8Array(capacity + 1));

    for (let i = 0; i < n; i++) {
        const { weight, score } = items[i];
        if (weight > capacity) continue;

        // Iterate w from high to low so each POI is considered at most once (0/1).
        for (let w = capacity; w >= weight; w--) {
            const take = dp[w - weight] + score;
            if (take > dp[w] + SCORE_EPS) {
                dp[w] = take;
                keep[i][w] = 1;
            }
        }
    }

    // Pick smallest w achieving the maximum score (prefers less time on ties).
    const bestScore = dp[capacity];
    let bestW = capacity;
    for (let w = 0; w <= capacity; w++) {
        if (dp[w] >= bestScore - SCORE_EPS) {
            bestW = w;
            break;
        }
    }

    const chosen = [];
    let w = bestW;
    for (let i = n - 1; i >= 0; i--) {
        if (keep[i][w] === 1) {
            chosen.push(items[i].poi);
            w -= items[i].weight;
        }
    }
    return chosen;
}

/**
 * Select optimal subset of POIs within the trip's time capacity.
 *
 * @param {object[]} validPois
 * @param {Map<string, number>} scores
 * @param {object} profile
 * @param {object} [options]
 * @returns {{ selected: object[], meta: object }}
 */
export function selectPois(validPois, scores, profile, options = {}) {
    if (!Array.isArray(validPois)) {
        throw new TypeError("selectPois: validPois must be an array");
    }
    if (!(scores instanceof Map)) {
        throw new TypeError("selectPois: scores must be a Map");
    }

    const capacityMinutes = computeCapacityMinutes(profile);
    const selectableTypes = options.selectableTypes
        ? new Set(options.selectableTypes)
        : DEFAULT_SELECTABLE_TYPES;
    const similarityThreshold = options.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;
    const pinnedIds = new Set([...(profile.mustVisit ?? []), ...(profile.wishlist ?? [])]);

    const droppedByType = [];
    const droppedByScore = [];
    const droppedInvalidWeight = [];
    const candidates = [];

    for (const poi of validPois) {
        if (!selectableTypes.has(poi.type)) {
            droppedByType.push(poi.id);
            continue;
        }
        const score = scores.get(poi.id) ?? 0;
        if (score <= 0) {
            droppedByScore.push(poi.id);
            continue;
        }
        const weight = getVisitMinutes(poi);
        if (weight === null) {
            droppedInvalidWeight.push(poi.id);
            continue;
        }
        candidates.push({ poi, weight, score, pinned: pinnedIds.has(poi.id) });
    }

    // Sort deterministically by score + tie-break rules before pinning and deduplication.
    candidates.sort((a, b) => comparePois(a.poi, b.poi, scores));

    const pinnedSelected = [];
    const pinnedDropped = [];
    const warnings = [];
    let remainingCapacity = capacityMinutes;

    for (const item of candidates) {
        if (!item.pinned) continue;
        if (item.weight <= remainingCapacity) {
            pinnedSelected.push(item.poi);
            remainingCapacity -= item.weight;
        } else {
            pinnedDropped.push(item.poi.id);
            warnings.push({ code: "PINNED_OVER_CAPACITY", poiId: item.poi.id });
        }
    }

    // Cap near-similar non-pinned POIs at `profile.days` (at most 1 per day on average).
    const keptForSimilarity = [...pinnedSelected];
    const droppedBySimilarity = [];
    const dpItems = [];

    for (const item of candidates) {
        if (item.pinned) continue;
        const similarCount = keptForSimilarity.filter((kept) =>
            areSimilarPois(kept, item.poi, similarityThreshold)
        ).length;

        if (similarCount >= profile.days) {
            droppedBySimilarity.push(item.poi.id);
            continue;
        }
        keptForSimilarity.push(item.poi);
        dpItems.push(item);
    }

    const dpSelected = solveKnapsackDP(dpItems, remainingCapacity);
    const selected = [...pinnedSelected, ...dpSelected].sort((a, b) =>
        comparePois(a, b, scores)
    );

    const usedMinutes = selected.reduce((sum, poi) => sum + getVisitMinutes(poi), 0);
    const totalScore = selected.reduce((sum, poi) => sum + (scores.get(poi.id) ?? 0), 0);

    return {
        selected,
        meta: {
            capacityMinutes,
            usedMinutes,
            totalScore,
            droppedByType,
            droppedByScore,
            droppedInvalidWeight,
            droppedBySimilarity,
            pinnedDropped,
            warnings
        }
    };
}

// Pipeline step wrapper (docs/spec.md, section 9).
// Reads ctx.validPois, ctx.scores, ctx.profile; writes ctx.selected and ctx.selectionMeta.
export class KnapsackSelector {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const { selected, meta } = selectPois(
            ctx.validPois,
            ctx.scores,
            ctx.profile,
            this.options
        );
        return { ...ctx, selected, selectionMeta: meta };
    }
}
