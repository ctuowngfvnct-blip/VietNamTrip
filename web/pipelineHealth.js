// Khám sức khoẻ tám bước: chạy hàng loạt chuyến đi rồi đếm. Không đụng HTML, không đụng file hệ thống,
// nên cùng một thước đo dùng được ở hai nơi: scripts/do-pipeline.mjs (dòng lệnh) và trang hậu trường (trình duyệt).

export const DEMO_PROVINCES = ["lam_dong", "thai_nguyen", "bac_ninh", "quang_ninh", "ninh_binh"];
const MIXES = [["lam_dong", "ninh_binh"], ["thai_nguyen", "bac_ninh"], ["bac_ninh", "quang_ninh", "ninh_binh"], DEMO_PROVINCES];

/** Hồ sơ mặc định từ data/questionnaire.json: người dùng bấm Tiếp mà không đổi gì. */
export function buildDefaultProfile(questionnaire, overrides = {}) {
    const profile = {
        mustVisit: [],
        mustAvoid: [],
        accessibility: ["none"],
        landmarks: "few",
        wishlist: []
    };

    for (const q of questionnaire) {
        if (q.default === undefined) continue;
        if (Array.isArray(q.profile_field)) {
            Object.assign(profile, q.default);
        } else {
            profile[q.profile_field] = q.default;
        }
    }

    return { ...profile, ...overrides };
}

/** Bộ đề thi cố định: (tỉnh đơn + 4 tổ hợp) x {2, 4 ngày} x {2, 6 người} x {6, 15 triệu}. */
export function healthCases(provinceIds) {
    const cases = [];
    for (const set of [...provinceIds.map((id) => [id]), ...MIXES]) {
        for (const days of [2, 4]) {
            for (const headcount of [2, 6]) {
                for (const budgetVnd of [6e6, 15e6]) cases.push({ provinceIds: set, days, headcount, budgetVnd });
            }
        }
    }
    return cases;
}

export function createHealth() {
    return {
        runs: 0, httpErrors: 0, ok: 0, fail: 0, healthy: 0, badOk: 0, emptyDay: 0, nightNoLodging: 0, droppedProvince: 0,
        missingMeal: 0, selected: 0, pruned: 0, stops: 0, score: 0, reasons: {}, failCodes: {}, times: [], examples: []
    };
}

const bump = (table, key, by = 1) => { table[key] = (table[key] ?? 0) + by; };

/** Chấm một chuyến. `result` là đúng thứ /api/plan trả về. */
export function recordRun(h, testCase, result, ms, status = 200) {
    h.runs++;
    h.times.push(ms);
    if (status !== 200) { h.httpErrors++; return h; }
    if (!result.ok) {
        h.fail++;
        bump(h.failCodes, result.validation?.violations?.[0]?.code ?? result.error ?? "UNKNOWN");
        return h;
    }
    h.ok++;
    const scoreOf = (id) => (result.scores instanceof Map ? result.scores.get(id) : result.scores?.[id]) ?? 0;
    const cuts = (result.validation?.repairActions ?? []).filter((a) => a.action === "PRUNED_POI");
    for (const a of cuts) bump(h.reasons, a.reason);
    h.selected += result.selected.length;
    h.pruned += cuts.length;

    // Ngày chỉ có buổi tối vẫn là ngày trống: cả ban ngày khách không biết làm gì.
    const empty = result.days.some((d) => d.length === 0)
        || (result.plan.activities ?? []).some((d) => d.stops.every((s) => s.evening));
    const noBed = result.plan.lodging.slice(0, Math.max(0, testCase.days - 1)).some((l) => !l.lodging);
    const present = new Set(result.days.flat().map((p) => p.province_id));
    const dropped = testCase.provinceIds.filter((id) => !present.has(id));
    if (empty) h.emptyDay++;
    if (noBed) h.nightNoLodging++;
    if (dropped.length) h.droppedProvince++;
    if (result.plan.food.some((d) => d.meals.some((m) => !m.chosen))) h.missingMeal++;
    if (empty || noBed || dropped.length) {
        h.badOk++;
        if (h.examples.length < 8) {
            h.examples.push(`${testCase.provinceIds.join("+")} ${testCase.days}d ${testCase.headcount}p ${testCase.budgetVnd / 1e6}M -> stops/day [${result.days.map((d) => d.length)}], lodging ${result.plan.lodging.map((l) => (l.lodging ? 1 : 0)).join("")}, dropped [${dropped}]`);
        }
        return h;
    }
    h.healthy++;
    h.stops += result.days.flat().length;
    h.score += result.days.flat().reduce((s, p) => s + scoreOf(p.id), 0);
    return h;
}

export function summarizeHealth(h) {
    const times = [...h.times].sort((a, b) => a - b);
    return {
        runs: h.runs, httpErrors: h.httpErrors, ok: h.ok, fail: h.fail, healthy: h.healthy, badOk: h.badOk,
        emptyDay: h.emptyDay, nightNoLodging: h.nightNoLodging, droppedProvince: h.droppedProvince, missingMeal: h.missingMeal,
        selected: h.selected, pruned: h.pruned, prunedRate: h.selected ? h.pruned / h.selected : 0,
        budgetCutRate: h.selected ? (h.reasons.BUDGET_EXCEEDED ?? 0) / h.selected : 0,
        stopsPerHealthyTrip: h.healthy ? h.stops / h.healthy : 0,
        reasons: h.reasons, failCodes: h.failCodes, p95Ms: Math.round(times[Math.floor(times.length * 0.95)] ?? 0)
    };
}

/** Các dòng của bảng so sánh. `better`: số nhỏ hay số lớn thì tốt. */
export const HEALTH_ROWS = [
    { key: "badOk", label: "Plans marked ok but actually broken", better: "low", goal: "0" },
    { key: "emptyDay", label: "has an empty day", better: "low", sub: true },
    { key: "nightNoLodging", label: "has a night without lodging", better: "low", sub: true },
    { key: "droppedProvince", label: "dropped a chosen province", better: "low", sub: true },
    { key: "healthy", label: "Truly healthy plans", better: "high", goal: "at least 181" },
    { key: "fail", label: "Rejected with a clear reason" },
    { key: "prunedRate", label: "Selected places later pruned by Validate", better: "low", percent: true, goal: "max 15%" },
    { key: "budgetCutRate", label: "of which over budget", better: "low", percent: true, goal: "max 5%", sub: true },
    { key: "stopsPerHealthyTrip", label: "Places per healthy trip", better: "high", decimals: 1 },
    { key: "p95Ms", label: "Runtime (95th percentile)", unit: " ms", goal: "under 1,000 ms" }
];

export function formatHealth(row, summary) {
    const v = summary[row.key];
    if (row.percent) return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    return v.toLocaleString("en-US", { minimumFractionDigits: row.decimals ?? 0, maximumFractionDigits: row.decimals ?? 0 }) + (row.unit ?? "");
}
