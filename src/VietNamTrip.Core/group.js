// Step 4 of the pipeline: Group (docs/spec.md, section 6 & 7; docs/schema.md, section 9.2).
// Partitions selected POIs into daily geographic clusters via deterministic K-Means
// and rebalances clusters against daily travel and active-time ceilings.

import {
    allocateProvinceDays,
    clusterDiversityPenalty,
    clusterImbalancePenalty,
    mixedProvincePenalty,
    rebalanceClusterList
} from "./groupBalance.js";
import { chooseLodgingForStops, estimateTourMinutes } from "./lodgingChoice.js";
import { effectiveActiveMinutes, getPaceRule } from "./paceConfig.js";
import { buildEdgeIndex, haversineKm } from "./travelGraph.js";

const MAX_KMEANS_ITERATIONS = 20;

function centroidOf(pois) {
    const n = pois.length;
    if (n === 0) return { lat: 0, lon: 0 };
    const lat = pois.reduce((sum, p) => sum + (p.lat ?? 0), 0) / n;
    const lon = pois.reduce((sum, p) => sum + (p.lon ?? 0), 0) / n;
    return { lat, lon };
}

function pickFarthestPoint(pois, anchors) {
    let best = null;
    let bestDist = -1;
    for (const poi of pois) {
        const minDist = Math.min(...anchors.map((a) => haversineKm(poi, a)));
        const isBetter = minDist > bestDist + 1e-9 || (Math.abs(minDist - bestDist) <= 1e-9 && (!best || poi.id < best.id));
        if (isBetter) {
            bestDist = minDist;
            best = poi;
        }
    }
    return best;
}

function initDeterministicCentroids(pois, k) {
    const first = pickFarthestPoint(pois, [centroidOf(pois)]);
    const centroids = [{ lat: first.lat, lon: first.lon }];
    const chosenIds = new Set([first.id]);

    while (centroids.length < k) {
        const pool = pois.filter((p) => !chosenIds.has(p.id));
        const next = pickFarthestPoint(pool, centroids);
        centroids.push({ lat: next.lat, lon: next.lon });
        chosenIds.add(next.id);
    }
    return centroids;
}

function repairEmptyClusters(clusters, centroids) {
    for (let c = 0; c < clusters.length; c++) {
        if (clusters[c].length > 0) continue;
        let donorIdx = -1;
        let poiIdx = -1;
        let maxDist = -1;
        for (let i = 0; i < clusters.length; i++) {
            if (clusters[i].length <= 1) continue;
            clusters[i].forEach((p, idx) => {
                const d = haversineKm(p, centroids[i]);
                if (d > maxDist) {
                    maxDist = d;
                    donorIdx = i;
                    poiIdx = idx;
                }
            });
        }
        if (donorIdx !== -1) clusters[c].push(clusters[donorIdx].splice(poiIdx, 1)[0]);
    }
}

function runDeterministicKMeans(pois, k) {
    const orderedPois = [...pois].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let centroids = initDeterministicCentroids(orderedPois, k);
    let prevSig = "";
    let clusters = Array.from({ length: k }, () => []);

    for (let iter = 0; iter < MAX_KMEANS_ITERATIONS; iter++) {
        clusters = Array.from({ length: k }, () => []);
        for (const poi of orderedPois) {
            let bestIdx = 0;
            let bestDist = Infinity;
            for (let i = 0; i < k; i++) {
                const d = haversineKm(poi, centroids[i]);
                if (d < bestDist - 1e-9) {
                    bestDist = d;
                    bestIdx = i;
                }
            }
            clusters[bestIdx].push(poi);
        }
        repairEmptyClusters(clusters, centroids);
        const sig = clusters.map((g) => g.map((p) => p.id).sort().join(",")).join("|");
        if (sig === prevSig) return clusters;
        prevSig = sig;
        centroids = clusters.map(centroidOf);
    }
    return clusters;
}

/**
 * Giờ đi đường dự kiến của một ngày: chọn khách sạn theo đúng luật của Order rồi đi vòng láng giềng gần nhất,
 * tính cả lượt đi và lượt về. Trong lúc cân bằng, cùng một cụm bị hỏi lại rất nhiều lần nên kết quả được nhớ lại.
 * Lần đầu O(L * c + c^2), những lần sau O(c log c) để dựng khoá; c là số điểm trong cụm, L là số khách sạn.
 */
function estimateClusterTravel(cluster, edgeIndex, options) {
    if (cluster.length === 0) return 0;
    const key = cluster.map((p) => p.id).sort().join("|");
    const known = options.travelMemo?.get(key);
    if (known !== undefined) return known;
    const lodging = chooseLodgingForStops(cluster, null, options.lodgings ?? [], options.profile, edgeIndex, options);
    const minutes = estimateTourMinutes(cluster, lodging, edgeIndex, options);
    options.travelMemo?.set(key, minutes);
    return minutes;
}

// Bản dự kiến cuối cùng đi lần lượt từng ngày, có tính chuyện giữ khách sạn hôm trước như Order.
function estimateTripTravel(days, edgeIndex, options) {
    let prev = null;
    return days.map((stops) => {
        const lodging = chooseLodgingForStops(stops, prev, options.lodgings ?? [], options.profile, edgeIndex, options);
        prev = lodging ?? prev;
        return estimateTourMinutes(stops, lodging, edgeIndex, options);
    });
}

function clusterHardPenalty(cluster, paceRule, edgeIndex, options) {
    const travel = estimateClusterTravel(cluster, edgeIndex, options);
    const visit = cluster.reduce((sum, p) => sum + (p.visit_minutes?.short ?? 60), 0);
    const effectiveMaxActive = effectiveActiveMinutes(options.profile.pace);
    const poiExcess = Math.max(0, cluster.length - paceRule.poisPerDay[1]) * 200;
    const travelExcess = Math.max(0, travel - paceRule.maxTravelMinutes) * 4;
    const activeExcess = Math.max(0, visit + travel - effectiveMaxActive) * 4;
    return travelExcess + activeExcess + poiExcess + mixedProvincePenalty(cluster);
}

function clusterIssuePenalty(cluster, paceRule, edgeIndex, options, balanceRange = null) {
    return (
        clusterHardPenalty(cluster, paceRule, edgeIndex, options) +
        clusterImbalancePenalty(cluster, balanceRange) +
        clusterDiversityPenalty(cluster)
    );
}

function rebalanceClusters(clusters, paceRule, edgeIndex, options) {
    rebalanceClusterList(
        clusters,
        (cluster, balanceRange) =>
            clusterIssuePenalty(cluster, paceRule, edgeIndex, options, balanceRange) +
            estimateClusterTravel(cluster, edgeIndex, options) * 0.35,
        (cluster, balanceRange) => clusterIssuePenalty(cluster, paceRule, edgeIndex, options, balanceRange),
        (cluster) => clusterHardPenalty(cluster, paceRule, edgeIndex, options)
    );
}

function orderClustersGeographically(clusters) {
    if (clusters.length <= 1) return clusters;
    const remaining = clusters.map((items, idx) => {
        const sorted = [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        return { items: sorted, centroid: centroidOf(sorted), key: sorted[0]?.id ?? String(idx) };
    });
    remaining.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const ordered = [remaining.shift()];
    while (remaining.length > 0) {
        const prev = ordered[ordered.length - 1].centroid;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const d = haversineKm(prev, remaining[i].centroid);
            if (d < bestDist) {
                bestDist = d;
                bestIdx = i;
            }
        }
        ordered.push(remaining.splice(bestIdx, 1)[0]);
    }
    return ordered.map((entry) => entry.items);
}

function clusterSubset(pois, dayCount, paceRule, edgeIndex, options) {
    if (pois.length === 0) return Array.from({ length: dayCount }, () => []);
    const k = Math.min(dayCount, pois.length);
    const clusters = runDeterministicKMeans(pois, k);
    rebalanceClusters(clusters, paceRule, edgeIndex, options);
    const ordered = orderClustersGeographically(clusters);
    return [...ordered, ...Array.from({ length: dayCount - ordered.length }, () => [])];
}

/**
 * Partition selected POIs into daily clusters bounded by travel and active-time caps.
 * @param {Object[]} selected
 * @param {Object} profile
 * @param {Object[]} [edges]
 * @param {Object} [groupOptions]
 * @param {Array<{provinceId: string, days: number}>} [groupOptions.provinceDays] - số ngày mỗi tỉnh đã chốt trước Select
 * @param {Object[]} [groupOptions.lodgings] - khách sạn hợp lệ, để ước lượng cả lượt đi và về
 */
export function groupPois(selected, profile, edges = [], groupOptions = {}) {
    if (!Array.isArray(selected)) throw new TypeError("groupPois: selected must be an array");
    if (!profile || !Number.isInteger(profile.days) || profile.days < 1) {
        throw new RangeError(`days must be a positive integer: ${profile?.days}`);
    }
    const paceRule = getPaceRule(profile.pace ?? "balanced");
    const edgeIndex = buildEdgeIndex(edges);
    const options = { ...groupOptions, profile, travelMemo: new Map() };
    const warnings = [];
    if (selected.length === 0) {
        return { days: Array.from({ length: profile.days }, () => []), meta: { clusterTravelMinutes: [], warnings } };
    }
    const provinceGroups = options.provinceDays
        ? options.provinceDays.map((s) => ({ ...s, pois: selected.filter((p) => p.province_id === s.provinceId) }))
        : allocateProvinceDays(selected, profile.days);
    const days = provinceGroups
        ? provinceGroups.flatMap((g) => clusterSubset(g.pois, g.days, paceRule, edgeIndex, options))
        : clusterSubset(selected, profile.days, paceRule, edgeIndex, options);
    if (selected.length < profile.days) warnings.push({ code: "FEWER_POIS_THAN_DAYS", selectedCount: selected.length, days: profile.days });
    const clusterTravelMinutes = estimateTripTravel(days, edgeIndex, options);
    clusterTravelMinutes.forEach((minutes, i) => {
        if (minutes > paceRule.maxTravelMinutes) {
            warnings.push({ code: "DAY_TRAVEL_EXCEEDED", day: i + 1, travelMinutes: minutes, limitMinutes: paceRule.maxTravelMinutes });
        }
    });
    return { days, meta: { clusterTravelMinutes, warnings } };
}

/** Pipeline step wrapper for Group (docs/spec.md, section 9). */
export class GroupStep {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const pool = ctx.validPois?.length ? ctx.validPois : ctx.pois ?? [];
        const { days, meta } = groupPois(ctx.selected, ctx.profile, ctx.edges ?? this.options.edges ?? [], {
            ...this.options,
            provinceDays: ctx.provinceDays ?? null,
            budgetPlan: ctx.budgetPlan ?? null,
            lodgings: this.options.lodgings ?? pool.filter((p) => p?.type === "lodging")
        });
        return { ...ctx, days, groupMeta: meta, warnings: [...(ctx.warnings ?? []), ...meta.warnings] };
    }
}
