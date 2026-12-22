// Hàm phụ cân bằng số điểm, phân bổ ngày theo tỉnh và chống trùng loại hình cho GroupStep (Lỗi #6).

import { haversineKm } from "./travelGraph.js";

const THEME_RULES = [
    ["museum", ["museum", "exhibition"]],
    ["spiritual", ["pagoda", "temple", "spiritual", "church"]],
    ["market", ["market", "shopping", "walking-street", "craft"]],
    ["water", ["waterfall", "lake", "beach", "island", "boat-tour"]],
    ["mountain", ["mountain", "hiking", "trekking", "cave", "national-park", "forest"]],
    ["garden", ["flower-garden", "animal-farm", "park", "ecological-tourism"]],
    ["heritage", ["heritage", "history", "architecture", "palace"]]
];

export function primaryThemeOf(poi) {
    const tags = new Set((poi?.tags ?? []).map((t) => String(t).toLowerCase()));
    for (const [theme, keywords] of THEME_RULES) {
        if (keywords.some((kw) => tags.has(kw))) return theme;
    }
    return poi?.type ?? "general";
}

const SOFT_SWAP_MAX_KM = 35;

export function clusterDiversityPenalty(cluster) {
    if (cluster.length <= 1) return 0;
    const counts = new Map();
    let duplicates = 0;
    for (const poi of cluster) {
        const theme = primaryThemeOf(poi);
        const next = (counts.get(theme) ?? 0) + 1;
        counts.set(theme, next);
        if (next > 1) duplicates++;
    }
    return duplicates * 40;
}

export function clusterImbalancePenalty(cluster, balanceRange) {
    if (!balanceRange) return 0;
    const under = Math.max(0, balanceRange.min - cluster.length);
    const over = Math.max(0, cluster.length - balanceRange.max);
    return (under + over) * 45;
}

function isNearCluster(poi, targetCluster) {
    if (targetCluster.length === 0) return true;
    return targetCluster.some((other) => haversineKm(poi, other) <= SOFT_SWAP_MAX_KM);
}

export function mixedProvincePenalty(cluster) {
    const provs = new Set(cluster.map((p) => p?.province_id).filter(Boolean));
    return provs.size > 1 ? (provs.size - 1) * 500 : 0;
}

export function computeBalanceRange(totalPois, clusterCount) {
    if (clusterCount <= 1 || totalPois <= 0) return null;
    return { min: Math.floor(totalPois / clusterCount), max: Math.ceil(totalPois / clusterCount) };
}

function centroidOfPois(pois) {
    const n = pois.length;
    if (n === 0) return { lat: 0, lon: 0 };
    return {
        lat: pois.reduce((s, p) => s + (p.lat ?? 0), 0) / n,
        lon: pois.reduce((s, p) => s + (p.lon ?? 0), 0) / n
    };
}

function orderProvinceEntries(entries) {
    const remaining = [...entries];
    const ordered = [remaining.shift()];
    while (remaining.length > 0) {
        const prev = ordered[ordered.length - 1].centroid;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const d = haversineKm(prev, remaining[i].centroid);
            if (d < bestDist - 1e-9) {
                bestDist = d;
                bestIdx = i;
            }
        }
        ordered.push(remaining.splice(bestIdx, 1)[0]);
    }
    return ordered;
}

/**
 * Chia số ngày cho từng tỉnh có mặt trong `selected` theo phương pháp số dư lớn nhất
 * rồi sắp thứ tự tỉnh gần nhau nhất (tất định). Trả null nếu chỉ 1 tỉnh hoặc số tỉnh > số ngày.
 */
export function allocateProvinceDays(selected, totalDays) {
    const byProv = new Map();
    for (const poi of selected) {
        const key = poi.province_id ?? "unknown";
        if (!byProv.has(key)) byProv.set(key, []);
        byProv.get(key).push(poi);
    }
    const provIds = [...byProv.keys()].sort();
    if (provIds.length <= 1 || provIds.length > totalDays) return null;

    const alloc = new Map(provIds.map((id) => [id, 1]));
    let remaining = totalDays - provIds.length;
    const remainders = provIds.map((id) => {
        const ideal = (byProv.get(id).length / selected.length) * totalDays;
        const give = Math.min(Math.max(0, Math.floor(ideal) - 1), Math.max(0, byProv.get(id).length - 1), remaining);
        alloc.set(id, 1 + give);
        remaining -= give;
        return { id, frac: ideal - Math.floor(ideal), count: byProv.get(id).length };
    });
    remainders.sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.id < b.id ? -1 : 1));
    for (const item of remainders) {
        if (remaining > 0 && alloc.get(item.id) < item.count) {
            alloc.set(item.id, alloc.get(item.id) + 1);
            remaining--;
        }
    }
    while (remaining > 0) {
        const target = provIds.reduce((a, b) => (byProv.get(b).length > byProv.get(a).length ? b : a));
        alloc.set(target, alloc.get(target) + 1);
        remaining--;
    }
    return orderProvinceEntries(
        provIds.map((id) => ({ provinceId: id, pois: byProv.get(id), days: alloc.get(id), centroid: centroidOfPois(byProv.get(id)) }))
    );
}

function findBestMoveOnly(clusters, srcIdx, scoreFn) {
    let best = null;
    let bestScore = clusters.reduce((s, c) => s + scoreFn(c), 0);
    if (clusters[srcIdx].length <= 1) return null;
    for (let pIdx = 0; pIdx < clusters[srcIdx].length; pIdx++) {
        for (let dstIdx = 0; dstIdx < clusters.length; dstIdx++) {
            if (dstIdx === srcIdx) continue;
            const moved = clusters.map((c) => [...c]);
            moved[dstIdx].push(moved[srcIdx].splice(pIdx, 1)[0]);
            const score = moved.reduce((s, c) => s + scoreFn(c), 0);
            if (score < bestScore - 1e-9) {
                bestScore = score;
                best = { kind: "move", pIdx, dstIdx };
            }
        }
    }
    return best;
}

function findBestNearAdjustment(clusters, srcIdx, scoreFn, hardFn) {
    let best = null;
    let bestScore = clusters.reduce((s, c) => s + scoreFn(c), 0);
    for (let pIdx = 0; pIdx < clusters[srcIdx].length; pIdx++) {
        const movingPoi = clusters[srcIdx][pIdx];
        for (let dstIdx = 0; dstIdx < clusters.length; dstIdx++) {
            if (dstIdx === srcIdx) continue;
            if (clusters[srcIdx].length > 1 && isNearCluster(movingPoi, clusters[dstIdx])) {
                const moved = clusters.map((c) => [...c]);
                moved[dstIdx].push(moved[srcIdx].splice(pIdx, 1)[0]);
                if (!hardFn || (hardFn(moved[srcIdx]) === 0 && hardFn(moved[dstIdx]) === 0)) {
                    const score = moved.reduce((s, c) => s + scoreFn(c), 0);
                    if (score < bestScore - 1e-9) {
                        bestScore = score;
                        best = { kind: "move", pIdx, dstIdx };
                    }
                }
            }
            for (let qIdx = 0; qIdx < clusters[dstIdx].length; qIdx++) {
                const swapPoi = clusters[dstIdx][qIdx];
                if (!isNearCluster(movingPoi, clusters[dstIdx]) || !isNearCluster(swapPoi, clusters[srcIdx])) continue;
                const swapped = clusters.map((c) => [...c]);
                [swapped[srcIdx][pIdx], swapped[dstIdx][qIdx]] = [swapped[dstIdx][qIdx], swapped[srcIdx][pIdx]];
                if (!hardFn || (hardFn(swapped[srcIdx]) === 0 && hardFn(swapped[dstIdx]) === 0)) {
                    const score = swapped.reduce((s, c) => s + scoreFn(c), 0);
                    if (score < bestScore - 1e-9) {
                        bestScore = score;
                        best = { kind: "swap", pIdx, dstIdx, qIdx };
                    }
                }
            }
        }
    }
    return best;
}

function applyAdjustment(clusters, srcIdx, adj) {
    if (adj.kind === "move") {
        clusters[adj.dstIdx].push(clusters[srcIdx].splice(adj.pIdx, 1)[0]);
    } else {
        [clusters[srcIdx][adj.pIdx], clusters[adj.dstIdx][adj.qIdx]] = [clusters[adj.dstIdx][adj.qIdx], clusters[srcIdx][adj.pIdx]];
    }
}

function runRebalancePass(clusters, minSize, limit, measureFn, pickAdjFn) {
    for (let step = 0; step < limit; step++) {
        let worstIdx = -1;
        let worstVal = 0;
        clusters.forEach((c, idx) => {
            if (c.length < minSize) return;
            const pen = measureFn(c);
            if (pen > worstVal) {
                worstVal = pen;
                worstIdx = idx;
            }
        });
        if (worstIdx === -1) break;
        const adj = pickAdjFn(worstIdx);
        if (!adj) break;
        applyAdjustment(clusters, worstIdx, adj);
    }
}

/**
 * Cân bằng 2 pha:
 * - Pha 1: sửa vi phạm cứng (travel, active, poisPerDay, mixed province) bằng di chuyển POI.
 * - Pha 2: khi mọi cụm đã sạch vi phạm cứng, cân đối số điểm và giảm trùng chủ đề trong bán kính gần.
 */
export function rebalanceClusterList(clusters, scoreClusterFn, issueClusterFn = scoreClusterFn, hardClusterFn = null) {
    const totalPois = clusters.reduce((s, c) => s + c.length, 0);
    const balanceRange = computeBalanceRange(totalPois, clusters.length);
    const hardFn = hardClusterFn ?? ((c) => issueClusterFn(c, balanceRange));
    const limit = totalPois * 2;

    runRebalancePass(clusters, 2, limit, hardFn, (idx) => findBestMoveOnly(clusters, idx, hardFn));
    if (clusters.some((c) => hardFn(c) > 0)) return;
    const scoreFn = (c) => scoreClusterFn(c, balanceRange);
    const issueFn = (c) => issueClusterFn(c, balanceRange);
    runRebalancePass(clusters, 1, limit, issueFn, (idx) => findBestNearAdjustment(clusters, idx, scoreFn, hardFn));
}
