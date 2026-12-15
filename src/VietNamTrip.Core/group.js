// Step 4 of the pipeline: Group (docs/spec.md, section 6 & 7; docs/schema.md, section 9.2).
// Partitions selected POIs into daily geographic clusters via deterministic K-Means
// and rebalances clusters against daily travel and active-time ceilings.

import { getPaceRule } from "./paceConfig.js";
import { buildEdgeIndex, getTravelInfo, haversineKm } from "./travelGraph.js";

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

function estimateClusterTravel(cluster, edgeIndex, options) {
    if (cluster.length <= 1) return 0;
    const left = [...cluster].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let cur = left.shift();
    let total = 0;
    while (left.length > 0) {
        let bestIdx = 0;
        let bestMin = Infinity;
        for (let i = 0; i < left.length; i++) {
            const min = getTravelInfo(cur, left[i], edgeIndex, options).minutes;
            if (min < bestMin) {
                bestMin = min;
                bestIdx = i;
            }
        }
        total += bestMin;
        cur = left.splice(bestIdx, 1)[0];
    }
    return total;
}

function clusterPenalty(cluster, paceRule, edgeIndex, options) {
    const travel = estimateClusterTravel(cluster, edgeIndex, options);
    const visit = cluster.reduce((sum, p) => sum + (p.visit_minutes?.short ?? 60), 0);
    const effectiveMaxActive = Math.round(paceRule.maxActiveHours * 60 * (1 - paceRule.bufferRatio));
    const poiExcess = Math.max(0, cluster.length - paceRule.poisPerDay[1]) * 120;
    return Math.max(0, travel - paceRule.maxTravelMinutes) + Math.max(0, visit + travel - effectiveMaxActive) + poiExcess;
}

function findBestMove(clusters, srcIdx, paceRule, edgeIndex, options) {
    let best = null;
    const baseScore = clusters.reduce((s, c) => s + clusterPenalty(c, paceRule, edgeIndex, options), 0);
    let bestScore = baseScore;
    for (let pIdx = 0; pIdx < clusters[srcIdx].length; pIdx++) {
        for (let dstIdx = 0; dstIdx < clusters.length; dstIdx++) {
            if (dstIdx === srcIdx) continue;
            const trial = clusters.map((c) => [...c]);
            trial[dstIdx].push(trial[srcIdx].splice(pIdx, 1)[0]);
            const score = trial.reduce((s, c) => s + clusterPenalty(c, paceRule, edgeIndex, options), 0);
            if (score < bestScore - 1e-9) {
                bestScore = score;
                best = { pIdx, dstIdx };
            }
        }
    }
    return best;
}

function rebalanceClusters(clusters, paceRule, edgeIndex, options) {
    const limit = clusters.reduce((s, c) => s + c.length, 0) * 2;
    for (let step = 0; step < limit; step++) {
        let worstIdx = -1;
        let worstPenalty = 0;
        clusters.forEach((c, idx) => {
            if (c.length <= 1) return;
            const pen = clusterPenalty(c, paceRule, edgeIndex, options);
            if (pen > worstPenalty) {
                worstPenalty = pen;
                worstIdx = idx;
            }
        });
        if (worstIdx === -1) break;
        const move = findBestMove(clusters, worstIdx, paceRule, edgeIndex, options);
        if (!move) break;
        clusters[move.dstIdx].push(clusters[worstIdx].splice(move.pIdx, 1)[0]);
    }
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

/**
 * Partition selected POIs into daily clusters bounded by travel and active-time caps.
 * @param {Object[]} selected
 * @param {Object} profile
 * @param {Object[]} [edges]
 * @param {Object} [options]
 */
export function groupPois(selected, profile, edges = [], options = {}) {
    if (!Array.isArray(selected)) throw new TypeError("groupPois: selected must be an array");
    if (!profile || !Number.isInteger(profile.days) || profile.days < 1) {
        throw new RangeError(`days must be a positive integer: ${profile?.days}`);
    }
    const paceRule = getPaceRule(profile.pace ?? "balanced");
    const edgeIndex = buildEdgeIndex(edges);
    const warnings = [];
    if (selected.length === 0) {
        return { days: Array.from({ length: profile.days }, () => []), meta: { clusterTravelMinutes: [], warnings } };
    }
    const k = Math.min(profile.days, selected.length);
    const clusters = runDeterministicKMeans(selected, k);
    rebalanceClusters(clusters, paceRule, edgeIndex, options);
    const ordered = orderClustersGeographically(clusters);
    const days = [...ordered, ...Array.from({ length: profile.days - ordered.length }, () => [])];
    if (selected.length < profile.days) warnings.push({ code: "FEWER_POIS_THAN_DAYS", selectedCount: selected.length, days: profile.days });
    const clusterTravelMinutes = days.map((d) => estimateClusterTravel(d, edgeIndex, options));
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
        const { days, meta } = groupPois(ctx.selected, ctx.profile, ctx.edges ?? this.options.edges ?? [], this.options);
        return { ...ctx, days, groupMeta: meta, warnings: [...(ctx.warnings ?? []), ...meta.warnings] };
    }
}
