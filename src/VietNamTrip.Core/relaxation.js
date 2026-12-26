// Cận dưới ngân sách tối thiểu khả thi (BR 5.1, task A1a).
// Tính khớp với buildBudgetSection (attach.js) và buildFoodSection (attachSections.js):
// mỗi ngày gồm 3 quán ăn rẻ nhất * headcount + số đêm lodging * lodging rẻ nhất * rooms (2 khách/phòng).

import {
    computeHeadcountFactors,
    computeLodgingNights,
    LODGING_NIGHTS_MODES,
    normalizeLodgingNightsMode,
} from "./budgetRules.js";

const MEALS_PER_DAY = 3;
const MAX_PLAN_CALLS = 6;
const NEXT_RELAXED_PACE = Object.freeze({ packed: "balanced", balanced: "relaxed" });
const BUDGET_ADVICE_ERRORS = new Set(["BUDGET_EXCEEDED", "NO_FEASIBLE_SET"]);

function isValidPrice(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Chèn giá quán ăn mới vào mảng tối đa 3 giá nhỏ nhất theo thứ tự tăng dần.
 * @param {number[]} cheapest
 * @param {number} price
 */
function insertTopThreeCheapest(cheapest, price) {
    let idx = cheapest.length;
    while (idx > 0 && cheapest[idx - 1] > price) {
        idx--;
    }
    if (idx < MEALS_PER_DAY) {
        cheapest.splice(idx, 0, price);
        if (cheapest.length > MEALS_PER_DAY) cheapest.pop();
    }
}

/**
 * Duyệt tuyến tính một lượt để tìm giá lodging rẻ nhất và 3 quán ăn rẻ nhất.
 * @param {Object[]} pois
 * @param {Set<string>|null} provinceSet
 */
function scanCheapestDailyCosts(pois, provinceSet) {
    const list = Array.isArray(pois) ? pois : [];
    const cheapestMeals = [];
    let minLodging = Infinity;
    let lodgingCount = 0;
    let restaurantCount = 0;

    for (const poi of list) {
        if (!poi || typeof poi !== "object") continue;
        if (provinceSet !== null && !provinceSet.has(poi.province_id)) continue;
        if (!isValidPrice(poi.price_vnd)) continue;

        if (poi.type === "lodging") {
            lodgingCount++;
            if (poi.price_vnd < minLodging) minLodging = poi.price_vnd;
        } else if (poi.type === "restaurant") {
            restaurantCount++;
            insertTopThreeCheapest(cheapestMeals, poi.price_vnd);
        }
    }

    return {
        minLodgingVnd: lodgingCount > 0 ? minLodging : 0,
        cheapestMeals,
        lodgingCount,
        restaurantCount
    };
}

/**
 * Tạo cảnh báo rõ ràng khi dữ liệu các tỉnh đã chọn thiếu lodging hoặc chưa đủ 3 quán ăn.
 * @param {number} lodgingCount
 * @param {number} restaurantCount
 * @param {string[]} provinceIds
 */
function buildBudgetFloorWarnings(lodgingCount, restaurantCount, provinceIds) {
    const warnings = [];
    if (lodgingCount === 0) {
        warnings.push({ code: "NO_LODGING_AVAILABLE", provinceIds });
    }
    if (restaurantCount === 0) {
        warnings.push({ code: "NO_RESTAURANT_AVAILABLE", provinceIds, found: 0, required: MEALS_PER_DAY });
    } else if (restaurantCount < MEALS_PER_DAY) {
        warnings.push({
            code: "INSUFFICIENT_RESTAURANTS",
            provinceIds,
            found: restaurantCount,
            required: MEALS_PER_DAY
        });
    }
    return warnings;
}

/**
 * Ước lượng cận dưới ngân sách khả thi: days * (minLodging + 3 quán ăn rẻ nhất).
 * @param {Object[]} [pois]
 * @param {Object} [profile]
 * @returns {{ minBudgetVnd: number, perDayVnd: number, suggestedDays: number, warnings?: Object[] }}
 */
function computeSuggestedDays(budgetVnd, perDayFoodVnd, perNightLodgingVnd, lodgingNightsMode) {
    const dailyCombo = perDayFoodVnd + perNightLodgingVnd;
    if (budgetVnd <= 0 || dailyCombo <= 0 || budgetVnd < perDayFoodVnd) return 0;
    if (lodgingNightsMode === LODGING_NIGHTS_MODES.N_NIGHTS || perNightLodgingVnd <= 0) {
        return Math.max(1, Math.floor(budgetVnd / dailyCombo));
    }
    return Math.max(1, Math.floor((budgetVnd + perNightLodgingVnd) / dailyCombo));
}

export function estimateMinFeasibleBudget(pois = [], profile = {}) {
    const hasProvinceList = Array.isArray(profile?.provinceIds);
    const provinceIds = hasProvinceList
        ? profile.provinceIds.filter((id) => typeof id === "string" && id.trim() !== "")
        : [];
    const provinceSet = hasProvinceList ? new Set(provinceIds) : null;

    const { minLodgingVnd, cheapestMeals, lodgingCount, restaurantCount } = scanCheapestDailyCosts(pois, provinceSet);
    const minMealsVnd = cheapestMeals.reduce((sum, price) => sum + price, 0);

    const { headcount, rooms } = computeHeadcountFactors(profile);
    const lodgingNightsMode = normalizeLodgingNightsMode(profile);

    const rawDays = Number(profile?.days);
    const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : 0;
    const rawBudget = Number(profile?.budgetVnd);
    const budgetVnd = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : 0;

    const nights = computeLodgingNights(days, profile);
    const perDayFoodVnd = minMealsVnd * headcount;
    const perNightLodgingVnd = minLodgingVnd * rooms;
    const minBudgetVnd = nights * perNightLodgingVnd + days * perDayFoodVnd;
    const perDayVnd = days > 0 ? Math.round(minBudgetVnd / days) : perDayFoodVnd + perNightLodgingVnd;
    const suggestedDays = computeSuggestedDays(budgetVnd, perDayFoodVnd, perNightLodgingVnd, lodgingNightsMode);
    const warnings = buildBudgetFloorWarnings(lodgingCount, restaurantCount, provinceIds);

    return {
        minBudgetVnd,
        perDayVnd,
        suggestedDays,
        headcount,
        rooms,
        nights,
        lodgingNightsMode,
        ...(warnings.length > 0 && { warnings })
    };
}

function cloneProfile(profile) {
    const copy = {};
    for (const [key, value] of Object.entries(profile)) {
        copy[key] = Array.isArray(value) ? [...value] : value;
    }
    return copy;
}

/**
 * Tạo chuỗi bước nới lỏng cộng dồn theo đúng thứ tự BR 8.3.2:
 * (1) bỏ dietary -> (2) lodging_type (skipped) -> (3) hạ pace -> (4) bỏ interest cuối.
 * @param {Object} profile
 */
function buildRelaxationActions(profile) {
    let working = cloneProfile(profile);
    const actions = [];
    if (Array.isArray(working.dietary) && working.dietary.length > 0) {
        const from = [...working.dietary];
        working = { ...working, dietary: [] };
        actions.push({ entry: { rule: "dietary", from, to: [] }, nextProfile: working, shouldRun: true });
    }
    actions.push({ entry: { rule: "lodging_type", skipped: true }, nextProfile: working, shouldRun: false });
    let curPace = working.pace ?? "balanced";
    while (NEXT_RELAXED_PACE[curPace]) {
        const nextPace = NEXT_RELAXED_PACE[curPace];
        working = { ...working, pace: nextPace };
        actions.push({ entry: { rule: "pace", from: curPace, to: nextPace }, nextProfile: working, shouldRun: true });
        curPace = nextPace;
    }
    while (Array.isArray(working.interests) && working.interests.length > 1) {
        const prev = working.interests;
        const next = prev.slice(0, -1);
        working = { ...working, interests: next };
        actions.push({
            entry: { rule: "interests", dropped: prev[prev.length - 1], from: prev, to: next },
            nextProfile: working,
            shouldRun: true
        });
    }
    return actions;
}

function shouldAttachBudgetAdvice(result, profile, advice) {
    if (!result || !BUDGET_ADVICE_ERRORS.has(result.error)) return false;
    const violations = result.validation?.violations ?? [];
    if (result.error === "BUDGET_EXCEEDED" || violations.some((v) => v?.code === "BUDGET_EXCEEDED")) {
        return true;
    }
    const budgetVnd = Number(profile?.budgetVnd);
    return Number.isFinite(budgetVnd) && advice.minBudgetVnd > 0 && budgetVnd < advice.minBudgetVnd;
}

/**
 * Thử lập lịch và nới dần ràng buộc mềm theo thứ tự BR 8.3.2, gọi planFn tối đa 6 lần.
 * @param {(profile: Object) => Object} planFn
 * @param {Object} profile
 * @param {{ pois?: Object[] }} [options]
 */
export function planWithRelaxation(planFn, profile, { pois = [] } = {}) {
    if (typeof planFn !== "function") throw new TypeError("planWithRelaxation: planFn phải là hàm");
    if (!profile || typeof profile !== "object") throw new TypeError("planWithRelaxation: profile là bắt buộc");

    let calls = 1;
    const firstResult = planFn(cloneProfile(profile));
    if (firstResult?.ok) return { ...firstResult, relaxations: [], budgetAdvice: null };

    const relaxations = [];
    for (const action of buildRelaxationActions(profile)) {
        if (action.shouldRun && calls >= MAX_PLAN_CALLS) break;
        relaxations.push(action.entry);
        if (!action.shouldRun) continue;
        calls++;
        const attempt = planFn(cloneProfile(action.nextProfile));
        if (attempt?.ok) return { ...attempt, relaxations, budgetAdvice: null };
    }
    const candidateAdvice = BUDGET_ADVICE_ERRORS.has(firstResult?.error)
        ? estimateMinFeasibleBudget(pois, profile)
        : null;
    const budgetAdvice = candidateAdvice && shouldAttachBudgetAdvice(firstResult, profile, candidateAdvice)
        ? candidateAdvice
        : null;
    return { ...firstResult, relaxations, budgetAdvice };
}
