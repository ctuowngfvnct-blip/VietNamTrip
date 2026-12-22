// Một bảng chia tiền dùng chung cho Score, Select, Order và Attach.
// Trước đây mỗi bước tự đặt trần riêng: tiền phòng được 70% một ngày, mỗi bữa ăn được tiêu hết phần còn lại,
// Select thì không biết tiền. Từng trần nghe hợp lý, cộng lại vượt 100%. File này chia ví ra phong bì một lần duy nhất.

import { computeHeadcountFactors, computeLodgingNights, isLodgingChargedDay } from "./budgetRules.js";
import { estimateInterProvinceTransfer } from "./interProvinceTravel.js";
import { getPaceRule } from "./paceConfig.js";

const MEALS_PER_DAY = 3;
const LODGING_SHARE = 0.35;
const FOOD_SHARE = 0.3;
// Mức thoải mái của phòng và bữa ăn, thử từ rộng tới chật. 0 nghĩa là chỉ còn nhìn vào giá.
const COMFORT_LEVELS = [2, 1.5, 1.2, 1, 0.8, 0.6, 0.45, 0.3, 0];
const VISITABLE = new Set(["attraction", "experience"]);

const priceOf = (p) => (Number.isFinite(p.price_vnd) ? p.price_vnd : 0);
const ascending = (a, b) => a - b;

function median(sorted) {
    return sorted.length === 0 ? 0 : sorted[Math.floor((sorted.length - 1) / 2)];
}

function groupPrices(pois, type) {
    const byProvince = new Map();
    for (const p of pois) {
        if (p?.type !== type) continue;
        if (!byProvince.has(p.province_id)) byProvince.set(p.province_id, []);
        byProvince.get(p.province_id).push(priceOf(p));
    }
    for (const list of byProvince.values()) list.sort(ascending);
    return byProvince;
}

// Phòng: một lựa chọn nhân với mọi đêm, đoán sai là sai lớn, nên dự trù theo giá cao nhất còn vừa trần.
function expectedLodging(prices, cap) {
    if (prices.length === 0) return 0;
    const fit = prices.filter((v) => v <= cap);
    return fit.length > 0 ? fit.at(-1) : prices[0];
}

// Bữa ăn: nhiều lần chọn nhỏ, đắt rẻ bù nhau, nên dự trù theo giá trung bình (tổng của nhiều lần chọn thì bám trung bình,
// không bám trung vị). Mỗi ngày cần 3 quán khác nhau, vì vậy luôn tính ít nhất 3 quán rẻ nhất dù chúng vượt trần.
function expectedMeal(prices, cap) {
    const fit = prices.filter((v) => v <= cap);
    const pool = prices.slice(0, Math.max(MEALS_PER_DAY, fit.length));
    return pool.length === 0 ? 0 : pool.reduce((a, b) => a + b, 0) / pool.length;
}

function centroidByProvince(pois, provinceDays) {
    return provinceDays.map(({ provinceId }) => {
        const inProv = pois.filter((p) => p?.province_id === provinceId && Number.isFinite(p.lat) && Number.isFinite(p.lon));
        const n = inProv.length;
        return n === 0 ? null : {
            id: provinceId,
            province_id: provinceId,
            lat: inProv.reduce((s, p) => s + p.lat, 0) / n,
            lon: inProv.reduce((s, p) => s + p.lon, 0) / n
        };
    });
}

function transferCost(pois, provinceDays) {
    const centers = centroidByProvince(pois, provinceDays);
    let total = 0;
    for (let i = 1; i < centers.length; i++) {
        total += estimateInterProvinceTransfer(centers[i - 1], centers[i])?.costVnd ?? 0;
    }
    return total;
}

/**
 * Chia ngân sách thành các phong bì.
 *
 *   activityEnvelope = budget - phòng - ăn - đi lại trong tỉnh - chuyển tỉnh
 *   phòng            = tổng theo đêm (rooms x giá dự kiến), giá dự kiến <= lodgingCapPerNightVnd
 *   ăn               = tổng theo ngày (3 x headcount x giá dự kiến), giá dự kiến <= mealCapVnd
 *   đi lại trong tỉnh = tổng theo ngày (vehicles x giá một chặng về khách sạn); chặng tới từng điểm do Select tính vào điểm đó
 *
 * Mức 1: phòng tối đa 35%, ăn tối đa 30% ngân sách. Thử từ mức rộng nhất, hạ dần (COMFORT_LEVELS) tới khi tiền vé
 * còn lại đủ đi kín số điểm mỗi ngày. Nhờ vậy ví dày thì ăn ngon ngủ kỹ, ví mỏng thì nhường tiền cho việc đi chơi.
 *
 * O(P log P + d * P) thời gian vì phải sắp giá (số mức là hằng số), O(P) bộ nhớ; P là số địa điểm sau Filter, d là số ngày.
 *
 * @param {object} profile
 * @param {object[]} pois - địa điểm sau Filter
 * @param {{ provinceDays?: Array<{provinceId: string, days: number}>, legCostOf?: (provinceId: string, lodgingCapVnd: number) => number }} [frame] - legCostOf: giá trung vị một chặng điểm - khách sạn, khi chỉ được ở những khách sạn vừa trần
 */
export function computeBudgetPlan(profile, pois, { provinceDays, legCostOf = () => 0 } = {}) {
    const { headcount, rooms, vehicles } = computeHeadcountFactors(profile);
    const days = profile.days;
    const budgetVnd = Number.isFinite(profile.budgetVnd) ? profile.budgetVnd : Infinity;
    const nights = computeLodgingNights(days, profile);
    const segments = provinceDays?.length ? provinceDays : [{ provinceId: profile.provinceIds?.[0], days }];
    const dayProvinces = segments.flatMap((s) => Array(s.days).fill(s.provinceId));
    const lodgingPrices = groupPrices(pois, "lodging");
    const mealPrices = groupPrices(pois, "restaurant");
    const tickets = pois.filter((p) => VISITABLE.has(p?.type)).map(priceOf).sort(ascending);

    const interProvinceReserveVnd = transferCost(pois, segments) * vehicles;
    const poisPerDay = getPaceRule(profile.pace).poisPerDay[1];

    let plan = null;
    for (const comfort of COMFORT_LEVELS) {
        const lodgingCapPerNightVnd = nights > 0 ? (budgetVnd * LODGING_SHARE * comfort) / (nights * rooms) : Infinity;
        const mealCapVnd = (budgetVnd * FOOD_SHARE * comfort) / (days * MEALS_PER_DAY * headcount);
        const localTransportReserveVnd = Math.round(
            dayProvinces.reduce((sum, id) => sum + legCostOf(id, comfort === 0 ? Infinity : lodgingCapPerNightVnd), 0) * vehicles
        );
        // Đi kín kMax điểm mỗi ngày cần từng này tiền: vé, cộng chặng tới từng điểm (xấp xỉ bằng chặng về).
        const needed = poisPerDay * (days * median(tickets) * headcount + localTransportReserveVnd);
        let lodgingReserveVnd = 0;
        let foodReserveVnd = 0;
        dayProvinces.forEach((id, i) => {
            if (isLodgingChargedDay(i, days, profile)) {
                lodgingReserveVnd += rooms * expectedLodging(lodgingPrices.get(id) ?? [], lodgingCapPerNightVnd);
            }
            foodReserveVnd += MEALS_PER_DAY * headcount * expectedMeal(mealPrices.get(id) ?? [], mealCapVnd);
        });
        foodReserveVnd = Math.round(foodReserveVnd);
        plan = {
            comfort,
            minimizeCost: comfort === 0, // Order so phòng + tiền xe thay vì theo trần giá phòng
            lodgingCapPerNightVnd: Math.floor(lodgingCapPerNightVnd),
            mealCapVnd: Math.floor(mealCapVnd),
            lodgingReserveVnd,
            foodReserveVnd,
            localTransportReserveVnd,
            interProvinceReserveVnd,
            activityEnvelopeVnd: budgetVnd - lodgingReserveVnd - foodReserveVnd - localTransportReserveVnd - interProvinceReserveVnd
        };
        if (plan.activityEnvelopeVnd >= needed) break;
    }
    return plan;
}

/** Bản thắt lưng buộc bụng: tổng phòng + xe rẻ nhất, bữa rẻ nhất. Validate dùng khi hoá đơn thật vẫn vượt mà không còn gì để bỏ. */
export function cheapestComfort(budgetPlan) {
    return { ...budgetPlan, comfort: 0, lodgingCapPerNightVnd: 0, mealCapVnd: 0, minimizeCost: true };
}
