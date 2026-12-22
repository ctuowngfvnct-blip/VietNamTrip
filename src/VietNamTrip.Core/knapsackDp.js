// Pure 0/1 Knapsack dynamic programming solvers with backtracking (docs/spec.md, section 5).
// - solveKnapsackDP: 1 chiều (thời gian). Giữ lại để so sánh trong test và trang hậu trường.
// - solveKnapsack2D: 2 chiều (thời gian x tiền), bước Select đang dùng.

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

/**
 * Knapsack 0/1 hai chiều (multi-dimensional knapsack):
 *   dp[t][m] = tổng Score lớn nhất khi tốn không quá t ô thời gian và m ô tiền
 *   dp[t][m] = max(dp[t][m], dp[t - wt][m - wm] + score)   duyệt t và m từ cao xuống thấp
 *
 * Độ phức tạp: thời gian O(n * T * M), bộ nhớ O(n * T * M) byte cho bảng truy vết và O(T * M) cho dp.
 * Bài toán là NP-khó khi số chiều tăng tự do; với đúng 2 chiều nhỏ thì đây là thuật toán giả đa thức.
 * Hoà điểm thì giữ món đứng trước trong `items`, nên cùng input luôn ra cùng output.
 *
 * @param {Array<{poi: object, timeCells: number, moneyCells: number, score: number}>} items
 * @param {number} T - số ô thời gian
 * @param {number} M - số ô tiền (0 = không xét tiền, chỉ nhận món có moneyCells = 0)
 * @returns {object[]} các poi được chọn
 */
export function solveKnapsack2D(items, T, M) {
    const n = items.length;
    if (n === 0 || T <= 0 || M < 0) return [];
    const stride = M + 1;
    const cells = (T + 1) * stride;
    const dp = new Float64Array(cells);
    const keep = new Uint8Array(n * cells);

    for (let i = 0; i < n; i++) {
        const { timeCells: wt, moneyCells: wm, score } = items[i];
        if (!Number.isInteger(wt) || wt <= 0 || wt > T) continue;
        if (!Number.isInteger(wm) || wm < 0 || wm > M) continue;
        if (!Number.isFinite(score) || score <= 0) continue;
        const layer = i * cells;
        for (let t = T; t >= wt; t--) {
            for (let m = M; m >= wm; m--) {
                const slot = t * stride + m;
                const take = dp[slot - wt * stride - wm] + score;
                if (take > dp[slot] + SCORE_EPS) {
                    dp[slot] = take;
                    keep[layer + slot] = 1;
                }
            }
        }
    }

    const chosen = [];
    let slot = cells - 1;
    for (let i = n - 1; i >= 0; i--) {
        if (keep[i * cells + slot] === 1) {
            chosen.push(items[i].poi);
            slot -= items[i].timeCells * stride + items[i].moneyCells;
        }
    }
    return chosen;
}

/**
 * Cùng công thức với solveKnapsack2D nhưng chỉ trả bảng giá trị, không truy vết: ô [t * (M + 1) + m] là tổng Score lớn nhất
 * khi có t ô giờ và m ô tiền. Một lần giải trả lời được mọi sức chứa nhỏ hơn; stayZones.js tra bảng này cho từng số ngày.
 * O(n * T * M) thời gian, O(T * M) bộ nhớ.
 */
export function knapsackTable2D(items, T, M) {
    const stride = M + 1;
    const dp = new Float64Array((T + 1) * stride);
    for (const { timeCells: wt, moneyCells: wm, score } of items) {
        if (wt > T || wm > M) continue;
        for (let t = T; t >= wt; t--) {
            for (let m = M; m >= wm; m--) {
                const slot = t * stride + m;
                const take = dp[slot - wt * stride - wm] + score;
                if (take > dp[slot]) dp[slot] = take;
            }
        }
    }
    return dp;
}
