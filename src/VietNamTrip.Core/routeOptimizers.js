// Strategy pattern implementations of IRouteOptimizer (docs/spec.md, sections 7 & 9).
// - HeldKarpOptimizer: exact Bitmask DP TSP for <= 15 stops, O(n^2 * 2^n) time / O(n * 2^n) space.
// - NearestNeighborTwoOptOptimizer: polynomial heuristic for > 15 stops, O(n^2) NN + O(n^2) mỗi vòng 2-opt (tính chênh lệch cạnh).

import { getTravelInfo } from "./travelGraph.js";

export const HELD_KARP_MAX_STOPS = 15;

/** @interface */
export class IRouteOptimizer {
    constructor(edgeIndex = new Map(), options = {}) {
        this._edgeIndex = edgeIndex;
        this._options = options;
    }

    /**
     * Order `stops` starting at `start` and ending at `end`.
     * @param {Object[]} _stops
     * @param {Object|null} [_start]
     * @param {Object|null} [_end]
     * @returns {Object[]}
     */
    solve(_stops, _start = null, _end = null) {
        throw new Error("IRouteOptimizer.solve() must be implemented");
    }
}

function buildTravelMatrix(stops, start, end, edgeIndex, options) {
    const n = stops.length;
    const nodes = [...stops, start, end];
    const size = n + 2;
    const matrix = new Float64Array(size * size);
    for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
            if (i === j || !nodes[i] || !nodes[j]) continue;
            matrix[i * size + j] = getTravelInfo(nodes[i], nodes[j], edgeIndex, options).minutes;
        }
    }
    return { matrix, stride: size, startIdx: n, endIdx: n + 1 };
}

function runBitmaskDp(n, matrix, stride, startIdx) {
    const numMasks = 1 << n;
    const dp = new Float64Array(numMasks * n).fill(Infinity);
    const parent = new Int8Array(numMasks * n).fill(-1);

    for (let i = 0; i < n; i++) {
        dp[(1 << i) * n + i] = matrix[startIdx * stride + i];
    }
    for (let mask = 1; mask < numMasks; mask++) {
        for (let last = 0; last < n; last++) {
            if (!(mask & (1 << last))) continue;
            const curCost = dp[mask * n + last];
            if (!Number.isFinite(curCost)) continue;
            for (let next = 0; next < n; next++) {
                if (mask & (1 << next)) continue;
                const nextMask = mask | (1 << next);
                const candidate = curCost + matrix[last * stride + next];
                const slot = nextMask * n + next;
                if (candidate < dp[slot] - 1e-9) {
                    dp[slot] = candidate;
                    parent[slot] = last;
                }
            }
        }
    }
    return { dp, parent, fullMask: numMasks - 1 };
}

function reconstructDpOrder(stops, dp, parent, fullMask, matrix, stride, endIdx) {
    const n = stops.length;
    let bestLast = 0;
    let bestCost = Infinity;
    for (let i = 0; i < n; i++) {
        const total = dp[fullMask * n + i] + matrix[i * stride + endIdx];
        if (total < bestCost - 1e-9) {
            bestCost = total;
            bestLast = i;
        }
    }
    const order = [];
    let mask = fullMask;
    let cur = bestLast;
    while (cur !== -1) {
        order.push(stops[cur]);
        const prev = parent[mask * n + cur];
        mask ^= 1 << cur;
        cur = prev;
    }
    return order.reverse();
}

/** Exact Bitmask DP TSP optimizer for small day routes (<= 15 stops). */
export class HeldKarpOptimizer extends IRouteOptimizer {
    solve(stops, start = null, end = null) {
        if (!Array.isArray(stops)) throw new TypeError("HeldKarpOptimizer: stops must be an array");
        if (stops.length <= 1) return [...stops];
        if (stops.length > HELD_KARP_MAX_STOPS) {
            throw new RangeError(`HeldKarpOptimizer supports at most ${HELD_KARP_MAX_STOPS} stops`);
        }
        const sorted = [...stops].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const { matrix, stride, startIdx, endIdx } = buildTravelMatrix(
            sorted, start, end, this._edgeIndex, this._options
        );
        const { dp, parent, fullMask } = runBitmaskDp(sorted.length, matrix, stride, startIdx);
        return reconstructDpOrder(sorted, dp, parent, fullMask, matrix, stride, endIdx);
    }
}

function reverseSlice(arr, i, j) {
    const next = [...arr];
    while (i < j) {
        [next[i], next[j]] = [next[j], next[i]];
        i++;
        j--;
    }
    return next;
}

/** Nearest Neighbor + 2-opt heuristic TSP optimizer for larger routes (> 15 stops). */
export class NearestNeighborTwoOptOptimizer extends IRouteOptimizer {
    solve(stops, start = null, end = null) {
        if (!Array.isArray(stops)) throw new TypeError("NearestNeighborTwoOptOptimizer: stops must be an array");
        if (stops.length <= 1) return [...stops];
        let route = this._buildNearestNeighbor(stops, start);
        // Đảo đoạn i..j chỉ thay 2 cạnh ở hai đầu bằng 2 cạnh khác (đường đi hai chiều như nhau nên bên trong đoạn không đổi).
        // Vì vậy mỗi ứng viên chỉ cần O(1) phép tính, mỗi vòng O(n^2), thay vì cộng lại cả tuyến là O(n^3).
        const minutes = (a, b) => (a && b ? getTravelInfo(a, b, this._edgeIndex, this._options).minutes : 0);
        let improved = true;
        while (improved) {
            improved = false;
            for (let i = 0; i < route.length - 1; i++) {
                for (let j = i + 1; j < route.length; j++) {
                    const before = route[i - 1] ?? start;
                    const after = route[j + 1] ?? end;
                    const delta = minutes(before, route[j]) + minutes(route[i], after)
                        - minutes(before, route[i]) - minutes(route[j], after);
                    if (delta < -1e-9) {
                        route = reverseSlice(route, i, j);
                        improved = true;
                    }
                }
            }
        }
        return route;
    }

    _buildNearestNeighbor(stops, start) {
        const remaining = [...stops].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const route = [];
        let cursor = start ?? remaining.shift();
        if (!start) route.push(cursor);
        while (remaining.length > 0) {
            let bestIdx = 0;
            let bestCost = Infinity;
            for (let i = 0; i < remaining.length; i++) {
                const cost = getTravelInfo(cursor, remaining[i], this._edgeIndex, this._options).minutes;
                if (cost < bestCost - 1e-9) {
                    bestCost = cost;
                    bestIdx = i;
                }
            }
            cursor = remaining.splice(bestIdx, 1)[0];
            route.push(cursor);
        }
        return route;
    }
}

/**
 * Factory selecting optimal TSP strategy based on stop count.
 * @param {number} stopCount
 * @param {Map<string, Object>} edgeIndex
 * @param {Object} [options]
 * @returns {{ optimizer: IRouteOptimizer, algorithm: "held-karp" | "nearest-neighbor-2opt" }}
 */
export function createRouteOptimizer(stopCount, edgeIndex = new Map(), options = {}) {
    if (stopCount <= HELD_KARP_MAX_STOPS) {
        return { optimizer: new HeldKarpOptimizer(edgeIndex, options), algorithm: "held-karp" };
    }
    return {
        optimizer: new NearestNeighborTwoOptOptimizer(edgeIndex, options),
        algorithm: "nearest-neighbor-2opt"
    };
}
