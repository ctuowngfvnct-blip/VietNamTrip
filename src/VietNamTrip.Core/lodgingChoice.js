// Chọn khách sạn cho một ngày và ước lượng giờ đi đường của ngày đó.
// Group và Order cùng dùng file này: Group đoán, Order làm thật, nên hai bên phải theo cùng một luật.

import { computeHeadcountFactors } from "./budgetRules.js";
import { getPaceRule } from "./paceConfig.js";
import { getTravelInfo } from "./travelGraph.js";

const EPS = 1e-9;
const MOVING_TOLERANCE = 1.1;

export function primaryProvinceOfDay(dayStops, profile) {
    const counts = new Map();
    for (const poi of dayStops) {
        counts.set(poi.province_id, (counts.get(poi.province_id) ?? 0) + 1);
    }
    let bestProv = profile?.provinceIds?.[0] ?? null;
    let bestCount = -1;
    for (const [prov, count] of counts) {
        if (count > bestCount || (count === bestCount && prov < bestProv)) {
            bestCount = count;
            bestProv = prov;
        }
    }
    return bestProv;
}

/**
 * Chu trình láng giềng gần nhất: xuất phát từ khách sạn, luôn tới điểm gần nhất chưa ghé, cuối ngày quay về.
 * Là cận trên của đường Held-Karp tìm được. O(c^2) thời gian, O(c) bộ nhớ, c là số điểm trong ngày.
 */
export function estimateTourMinutes(stops, lodging, edgeIndex, options = {}) {
    if (stops.length === 0) return 0;
    const left = [...stops].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let cur = lodging ?? left.shift();
    let total = 0;
    while (left.length > 0) {
        let bestIdx = 0;
        let bestMin = Infinity;
        for (let i = 0; i < left.length; i++) {
            const { minutes } = getTravelInfo(cur, left[i], edgeIndex, options);
            if (minutes < bestMin) {
                bestMin = minutes;
                bestIdx = i;
            }
        }
        total += bestMin;
        cur = left.splice(bestIdx, 1)[0];
    }
    return lodging ? total + getTravelInfo(cur, lodging, edgeIndex, options).minutes : total;
}

// Không có budgetPlan (gọi hàm lẻ trong test) thì dùng trần cũ: 70% ngân sách một ngày.
function nightCapOf(profile, budgetPlan) {
    if (budgetPlan) return budgetPlan.lodgingCapPerNightVnd;
    const { rooms } = computeHeadcountFactors(profile);
    return Number.isFinite(profile?.budgetVnd) && profile.days > 0
        ? ((profile.budgetVnd / profile.days) * 0.7) / rooms
        : Infinity;
}

/** Các khách sạn vừa trần giá; nếu không có cái nào vừa thì chỉ còn (các) cái rẻ nhất. O(L). */
export function affordableLodgings(lodgings, capVnd) {
    const fit = lodgings.filter((l) => (l.price_vnd ?? 0) <= capVnd);
    if (fit.length > 0 || lodgings.length === 0) return fit;
    const cheapest = Math.min(...lodgings.map((l) => l.price_vnd ?? 0));
    return lodgings.filter((l) => (l.price_vnd ?? 0) === cheapest);
}

/**
 * Khi ví đã cạn: khách sạn rẻ nhất chưa chắc là rẻ nhất, vì ở xa thì tiền xe ăn hết phần tiết kiệm được.
 * So thẳng bằng tiền: phòng x rooms + tiền xe từ khách sạn tới từng điểm x vehicles, và nếu đổi chỗ trong cùng tỉnh
 * thì cộng cả chuyến chở đồ từ khách sạn cũ sang. Khách sạn cũ đắt hơn không quá 10% thì ở lại: không ai muốn dọn đồ mỗi sáng để tiết kiệm vài chục nghìn. O(L * c + L log L).
 */
function cheapestDay(dayStops, prevLodging, lodgings, profile, edgeIndex, options) {
    const { rooms, vehicles } = computeHeadcountFactors(profile);
    const moveCost = (l) => (prevLodging?.province_id === l.province_id ? getTravelInfo(prevLodging, l, edgeIndex, options).costVnd : 0);
    const costOf = (l) => (l.price_vnd ?? 0) * rooms + moveCost(l) * vehicles
        + dayStops.reduce((sum, s) => sum + getTravelInfo(l, s, edgeIndex, options).costVnd, 0) * vehicles;
    const ranked = lodgings
        .map((lodging) => ({ lodging, cost: costOf(lodging) }))
        .sort((a, b) => a.cost - b.cost || (a.lodging.id < b.lodging.id ? -1 : 1));
    const stay = ranked.find((x) => x.lodging.id === prevLodging?.id);
    return stay && stay.cost <= ranked[0].cost * MOVING_TOLERANCE ? stay.lodging : ranked[0].lodging;
}

/**
 * Chọn khách sạn cho một ngày có điểm tham quan.
 * 1. Người dùng đã đánh sao một khách sạn trong tỉnh: dùng nó.
 * 2. BR 7.2.1: giữ khách sạn hôm trước "khi còn hợp lệ", tức là đi một vòng trong ngày vẫn <= maxTravelMinutes.
 * 3. Còn lại: khách sạn vừa trần giá, có tổng giờ tới các điểm trong ngày nhỏ nhất (hoà thì rẻ hơn, rồi theo id).
 * O(L * c + c^2), L là số khách sạn trong tỉnh.
 */
export function chooseLodgingForStops(dayStops, prevLodging, lodgings, profile, edgeIndex, options = {}) {
    if (dayStops.length === 0) return null;
    const provinceId = primaryProvinceOfDay(dayStops, profile);
    const inProvince = lodgings.filter((l) => l.province_id === provinceId);
    if (inProvince.length === 0) return null;

    const pinned = new Set([...(profile?.mustVisit ?? []), ...(profile?.wishlist ?? [])]);
    const starred = inProvince.filter((l) => pinned.has(l.id)).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (starred) return starred;

    if (options.budgetPlan?.minimizeCost) return cheapestDay(dayStops, prevLodging, inProvince, profile, edgeIndex, options);

    const maxTravel = getPaceRule(profile?.pace).maxTravelMinutes;
    if (
        prevLodging && inProvince.some((l) => l.id === prevLodging.id) &&
        estimateTourMinutes(dayStops, prevLodging, edgeIndex, options) <= maxTravel
    ) {
        return prevLodging;
    }

    let best = null;
    let bestScore = Infinity;
    for (const lodging of affordableLodgings(inProvince, nightCapOf(profile, options.budgetPlan))) {
        const travelSum = dayStops.reduce((sum, s) => sum + getTravelInfo(lodging, s, edgeIndex, options).minutes, 0);
        const score = travelSum + (lodging.price_vnd ?? 0) * 1e-6;
        if (score < bestScore - EPS || (Math.abs(score - bestScore) <= EPS && (!best || lodging.id < best.id))) {
            bestScore = score;
            best = lodging;
        }
    }
    return best;
}
