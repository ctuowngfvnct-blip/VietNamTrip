// Pure 1D 0/1 Knapsack dynamic programming solver with backtracking (docs/spec.md, section 5).

const SCORE_EPS = 1e-12;

function findBestCapacity(dp, capacity) {
    const bestScore = dp[capacity];
    for (let w = 0; w <= capacity; w++) {
        if (dp[w] >= bestScore - SCORE_EPS) return w;
    }
    return capacity;
}

function backtrackChosen(items, keep, bestW) {
    const chosen = [];
    let w = bestW;
    for (let i = items.length - 1; i >= 0; i--) {
        if (keep[i][w] === 1) {
            chosen.push(items[i].poi);
            w -= items[i].weight;
        }
    }
    return chosen;
}

/**
 * Run 1D 0/1 Knapsack DP with backtracking.
 * @param {Array<{poi: object, weight: number, score: number}>} items
 * @param {number} capacity
 * @returns {object[]}
 */
export function solveKnapsackDP(items, capacity) {
    const n = items.length;
    if (n === 0 || capacity <= 0) return [];

    const dp = new Float64Array(capacity + 1);
    const keep = Array.from({ length: n }, () => new Uint8Array(capacity + 1));

    for (let i = 0; i < n; i++) {
        const { weight, score } = items[i];
        if (!Number.isInteger(weight) || weight <= 0 || weight > capacity) continue;
        if (typeof score !== "number" || !Number.isFinite(score) || score <= 0) continue;
        // Iterate w from high to low so each POI is considered at most once (0/1).
        for (let w = capacity; w >= weight; w--) {
            const take = dp[w - weight] + score;
            if (take > dp[w] + SCORE_EPS) {
                dp[w] = take;
                keep[i][w] = 1;
            }
        }
    }
    return backtrackChosen(items, keep, findBestCapacity(dp, capacity));
}
