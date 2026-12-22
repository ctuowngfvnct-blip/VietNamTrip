// Khung chuyến đi: những quyết định phải có TRƯỚC khi chọn điểm.
// - Tỉnh nào được mấy ngày (provinceDays).
// - Ví chia ra sao (budgetPlan).
// - Mỗi điểm cách khách sạn bao xa, và có đi về nổi trong một ngày không (legs, unreachable).
// Trước đây Select chọn điểm trước rồi Group mới chia ngày theo số điểm đã chọn, nên tỉnh có Score thấp bị rớt im lặng.

import { computeBudgetPlan } from "./budgetPlan.js";
import { affordableLodgings } from "./lodgingChoice.js";
import { allocateProvinceDays } from "./groupBalance.js";
import { getPaceRule } from "./paceConfig.js";
import { buildEdgeIndex, getTravelInfo } from "./travelGraph.js";

const VISITABLE = new Set(["attraction", "experience"]);

function isCandidate(poi) {
    return VISITABLE.has(poi?.type) && poi.visit_minutes?.short > 0;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length === 0 ? 0 : sorted[Math.floor((sorted.length - 1) / 2)];
}

/**
 * Với mỗi điểm tham quan: giờ và tiền của chặng ngắn nhất từ một khách sạn khách thật sự ở nổi (vừa trần giá).
 * O(c * L) mỗi tỉnh, c là số điểm, L là số khách sạn.
 */
function measureLegs(candidates, lodgings, edgeIndex, options) {
    const legs = new Map();
    for (const p of candidates) {
        const infos = lodgings.map((l) => getTravelInfo(l, p, edgeIndex, options));
        legs.set(p.id, infos.length === 0 ? { hotelMinutes: 0, legCostVnd: 0 } : {
            hotelMinutes: Math.min(...infos.map((x) => x.minutes)),
            legCostVnd: Math.min(...infos.map((x) => x.costVnd))
        });
    }
    return legs;
}

/**
 * Dựng khung chuyến đi từ địa điểm sau Filter.
 *
 * Luật loại điểm quá xa: mọi vòng đi trong ngày có ghé p đều phải đi từ khách sạn tới p rồi quay về, nên tốn ít nhất
 * 2 x (giờ tới khách sạn gần nhất). Nếu cận dưới đó đã vượt trần đi đường thì không lịch nào chứa được p: bỏ luôn,
 * không để Validate phát hiện hộ. (Điểm người dùng ghim thì vẫn giữ để báo lỗi rõ ràng.)
 *
 * O(P log P + tổng c * L) thời gian, O(P) bộ nhớ.
 * @param {{ validPois: object[], profile: object, edges?: object[], edgeIndex?: Map, options?: object }} input
 */
export function buildTripFrame({ validPois, profile, edges = [], edgeIndex = buildEdgeIndex(edges), options = {} }) {
    const maxTravel = getPaceRule(profile.pace).maxTravelMinutes;
    const pinned = new Set([...(profile.mustVisit ?? []), ...(profile.wishlist ?? [])]);
    const byProvince = new Map();
    for (const poi of validPois) {
        if (!byProvince.has(poi?.province_id)) byProvince.set(poi?.province_id, []);
        byProvince.get(poi?.province_id).push(poi);
    }

    // Khách sạn nào ở nổi thì phụ thuộc trần giá, trần giá lại phụ thuộc tiền đi lại, nên nhớ kết quả theo trần.
    const memo = new Map();
    const legsOf = (provinceId, capVnd) => {
        const pois = byProvince.get(provinceId) ?? [];
        const lodgings = affordableLodgings(pois.filter((p) => p.type === "lodging"), capVnd);
        const key = `${provinceId}|${lodgings.map((l) => l.id).join(",")}`;
        if (!memo.has(key)) memo.set(key, measureLegs(pois.filter(isCandidate), lodgings, edgeIndex, options));
        return memo.get(key);
    };
    const inReach = (leg, id) => 2 * leg.hotelMinutes <= maxTravel || pinned.has(id);

    const reachable = [...byProvince].flatMap(([provinceId, pois]) => {
        const legs = legsOf(provinceId, Infinity);
        return pois.filter((p) => isCandidate(p) && inReach(legs.get(p.id), p.id));
    });
    const wanted = [...new Set(profile.provinceIds?.length ? profile.provinceIds : byProvince.keys())];
    const present = new Set(reachable.map((p) => p.province_id));
    const emptyProvinces = wanted.filter((id) => !present.has(id));
    const inTrip = reachable.filter((p) => wanted.includes(p.province_id));
    const tripProvinces = new Set(inTrip.map((p) => p.province_id));

    let provinceDays = null;
    if (tripProvinces.size === 1) {
        provinceDays = [{ provinceId: [...tripProvinces][0], days: profile.days }];
    } else if (tripProvinces.size > 1) {
        provinceDays = allocateProvinceDays(inTrip, profile.days)?.map(({ provinceId, days }) => ({ provinceId, days })) ?? null;
    }
    const budgetPlan = computeBudgetPlan(profile, validPois, {
        provinceDays,
        legCostOf: (provinceId, capVnd) => median(
            [...legsOf(provinceId, capVnd)].filter(([id, leg]) => inReach(leg, id)).map(([, leg]) => leg.legCostVnd)
        )
    });
    const finalCap = budgetPlan.minimizeCost ? Infinity : budgetPlan.lodgingCapPerNightVnd;
    const legs = new Map([...byProvince.keys()].flatMap((id) => [...legsOf(id, finalCap)]));
    return {
        provinceDays,
        emptyProvinces,
        provinceCount: wanted.length,
        legs,
        unreachable: new Set([...legs].filter(([id, leg]) => !inReach(leg, id)).map(([id]) => id)),
        budgetPlan
    };
}
