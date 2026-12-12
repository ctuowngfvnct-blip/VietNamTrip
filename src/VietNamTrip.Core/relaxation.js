// Cận dưới ngân sách tối thiểu khả thi (BR 5.1, task A1a).
// Tính khớp với buildBudgetSection (attach.js) và buildFoodSection (attachSections.js):
// mỗi ngày gồm lodging rẻ nhất + tổng 3 quán ăn rẻ nhất trong các tỉnh đã chọn, không nhân headcount.

const MEALS_PER_DAY = 3;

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
export function estimateMinFeasibleBudget(pois = [], profile = {}) {
    const hasProvinceList = Array.isArray(profile?.provinceIds);
    const provinceIds = hasProvinceList
        ? profile.provinceIds.filter((id) => typeof id === "string" && id.trim() !== "")
        : [];
    const provinceSet = hasProvinceList ? new Set(provinceIds) : null;

    const { minLodgingVnd, cheapestMeals, lodgingCount, restaurantCount } = scanCheapestDailyCosts(pois, provinceSet);
    const minMealsVnd = cheapestMeals.reduce((sum, price) => sum + price, 0);
    const perDayVnd = minLodgingVnd + minMealsVnd;

    const rawDays = Number(profile?.days);
    const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : 0;
    const rawBudget = Number(profile?.budgetVnd);
    const budgetVnd = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : 0;

    const minBudgetVnd = days * perDayVnd;
    const suggestedDays = perDayVnd > 0 ? Math.floor(budgetVnd / perDayVnd) : 0;
    const warnings = buildBudgetFloorWarnings(lodgingCount, restaurantCount, provinceIds);

    return {
        minBudgetVnd,
        perDayVnd,
        suggestedDays,
        ...(warnings.length > 0 && { warnings })
    };
}
