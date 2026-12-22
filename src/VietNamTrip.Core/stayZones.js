// Vùng lưu trú: chọn ở vùng nào, mấy đêm, TRƯỚC khi chọn từng điểm.
// Một tỉnh sau sáp nhập có thể gồm hai nơi cách nhau mấy tiếng (Đà Lạt và Phan Thiết, Long Xuyên và Phú Quốc).
// Nếu Select chỉ nhìn "cách khách sạn gần nhất bao xa" thì điểm ở cả hai nơi đều trông gần, và chuyến xe nối hai nơi
// không nằm trong bảng tính nào. File này gom khách sạn gần nhau thành vùng, rồi so: ở yên một vùng, hay trả tiền xe
// và giờ đi đường để qua thêm vùng khác.

import { knapsackTable2D } from "./knapsackDp.js";
import { getTravelInfo } from "./travelGraph.js";

/** Hai khách sạn cách nhau không quá chừng này phút thì coi như cùng một vùng. */
export const SAME_ZONE_MINUTES = 30;
const MAX_ZONES_PER_PROVINCE = 3;
const MONEY_CELLS = 60;
// Điểm đã ghim phải thắng mọi tổng Score có thể có, để vùng chứa nó không bao giờ bị bỏ vì lý do điểm số.
const PINNED_BONUS = 1000;
// Dọn đồ cũng là một cái giá: qua vùng khác phải hơn ở yên ít nhất chừng này phần Score.
const MOVING_GAIN = 0.05;
const EPS = 1e-9;

/** Gom khách sạn thành vùng bằng union-find: nối mọi cặp đủ gần, mỗi nhóm liên thông là một vùng. O(L^2). */
export function groupHotelsIntoZones(lodgings, edgeIndex, options = {}) {
    const hotels = [...lodgings].sort((a, b) => (a.id < b.id ? -1 : 1));
    const parent = hotels.map((_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) i = parent[i];
        return i;
    };
    for (let i = 0; i < hotels.length; i++) {
        for (let j = 0; j < i; j++) {
            if (getTravelInfo(hotels[i], hotels[j], edgeIndex, options).minutes > SAME_ZONE_MINUTES) continue;
            const [low, high] = [find(i), find(j)].sort((a, b) => a - b);
            parent[high] = low;
        }
    }
    const zones = new Map();
    hotels.forEach((hotel, i) => {
        const root = find(i);
        if (!zones.has(root)) zones.set(root, []);
        zones.get(root).push(hotel);
    });
    return [...zones.values()];
}

/** Chuyến xe giữa hai vùng: cặp khách sạn gần nhau nhất. */
export function moveBetween(zoneA, zoneB, edgeIndex, options = {}) {
    let best = null;
    for (const a of zoneA) {
        for (const b of zoneB) {
            const { minutes, costVnd } = getTravelInfo(a, b, edgeIndex, options);
            if (!best || minutes < best.minutes) best = { minutes, costVnd };
        }
    }
    return best;
}

/** Vùng gần điểm này nhất trong các vùng cho phép; null nếu đi về trong ngày không nổi từ vùng nào. */
export function nearestZone(poiId, zones, maxTravelMinutes) {
    let best = null;
    for (const zone of zones) {
        const leg = zone.legs.get(poiId);
        if (leg && 2 * leg.hotelMinutes <= maxTravelMinutes && (!best || leg.hotelMinutes < best.legs.get(poiId).hotelMinutes - EPS)) best = zone;
    }
    return best;
}

/**
 * Chọn dãy vùng và số ngày mỗi vùng cho một tỉnh.
 *
 *   V_z[t][m]   = tổng Score lớn nhất của các điểm quanh vùng z trong t ô giờ và m ô tiền (bảng knapsack 2 chiều)
 *   best[d][m]  = max theo d', m' của  best_trước[d - d'][m - m' - tiền xe] + V_z[d' ngày - giờ xe][m']
 *
 * Bảng knapsack chứa sẵn đáp án cho mọi số ngày, nên mỗi vùng chỉ giải một lần rồi tra. Thử mọi thứ tự của tối đa 3 vùng.
 * O(Z n T M + S D^2 M^2): Z số vùng, S số dãy vùng, D số ngày, M = 60 ô tiền.
 *
 * @param {{ zones: object[], items: object[], days: number, moneyVnd: number, maxTravelMinutes: number, vehicles: number,
 *           dayCells: number, cellMinutes: number, weigh: (item: object, zone: object) => { timeWeight: number, moneyWeight: number } }} input
 * @returns {Array<{ zone: object, days: number, moveMinutes: number, moveVnd: number }>}
 */
export function planStays({ zones, items, days, moneyVnd, maxTravelMinutes, vehicles, dayCells, cellMinutes, weigh, entryVndOf = () => 0, lastNightCharged = true }) {
    if (zones.length === 1) return [{ zone: zones[0], days, moveMinutes: 0, moveVnd: 0 }];
    const finite = Number.isFinite(moneyVnd);
    const M = finite ? MONEY_CELLS : 0;
    const cellVnd = finite ? Math.max(1, moneyVnd) / M : Infinity;
    const T = days * dayCells;
    const cellsOf = (vnd) => (finite ? Math.round(vnd / cellVnd) : 0);
    const tableOf = (own, zone) => {
        const weighed = own.map((it) => ({ ...weigh(it, zone), score: it.score + (it.pinned ? PINNED_BONUS : 0) }));
        const prices = weighed.map((w) => w.moneyWeight).sort((a, b) => a - b);
        // cheapest[d]: mỗi ngày một điểm trong d ngày thì tiền điểm ít nhất là bao nhiêu.
        const cheapest = Array.from({ length: days + 1 }, (_, d) => (
            d > own.length ? Infinity : prices.slice(0, d).reduce((a, b) => a + b, 0)));
        const values = knapsackTable2D(weighed.map((w) => ({
            score: w.score, timeCells: Math.ceil(w.timeWeight / cellMinutes - 1e-6), moneyCells: cellsOf(w.moneyWeight)
        })), T, M);
        return { zone, cheapest, values };
    };
    const inReach = (it, zone) => 2 * zone.legs.get(it.poi.id)?.hotelMinutes <= maxTravelMinutes;
    const alone = zones.map((z) => tableOf(items.filter((it) => inReach(it, z)), z));
    const shared = zones.map((z) => tableOf(items.filter((it) => nearestZone(it.poi.id, zones, maxTravelMinutes) === z), z));
    // Phần vùng này đắt hơn mức bảng chia tiền đã dự trù: phòng theo đêm, chặng về khách sạn theo ngày.
    const stayingVnd = (zone, d, isEnd) => (isEnd && !lastNightCharged ? d - 1 : d) * zone.extraPerNightVnd + d * zone.extraPerDayVnd;
    // Giá trị của "d ngày ở vùng này, trong tay có m ô tiền". Không đủ cho mỗi ngày một điểm thì coi như không đi được.
    const lookup = ({ zone, cheapest, values }, d, moveCells, m, isEnd) => {
        const extra = stayingVnd(zone, d, isEnd);
        if (cheapest[d] === Infinity || cellsOf(extra + cheapest[d]) > m) return -Infinity;
        return values[Math.max(0, d * dayCells - moveCells) * (M + 1) + m - cellsOf(extra)];
    };
    const entryCells = (zone) => cellsOf(entryVndOf(zone));

    let winner = null;
    const consider = (value, stays) => {
        if (value === -Infinity) return;
        // Phần dư sau khi bỏ các suất PINNED_BONUS là tổng Score thật.
        const margin = winner && stays.length > winner.stays.length ? MOVING_GAIN * (winner.value % PINNED_BONUS) : 0;
        if (!winner || value > winner.value + margin + EPS) winner = { value, stays };
    };
    zones.forEach((zone, z) => consider(entryCells(zone) > M ? -Infinity : lookup(alone[z], days, 0, M - entryCells(zone), true), [{ zone, days, moveMinutes: 0, moveVnd: 0 }]));

    let level = zones.map((_, z) => {
        const best = Array.from({ length: days + 1 }, (_, d) => Array.from({ length: M + 1 }, (_, m) => ({
            value: d === 0 || m < entryCells(zones[z]) ? -Infinity : lookup(shared[z], d, 0, m - entryCells(zones[z]), d === days), split: null
        })));
        return { order: [z], best, prev: null };
    });
    for (let size = 2; size <= Math.min(days, zones.length, MAX_ZONES_PER_PROVINCE); size++) {
        level = level.flatMap((path) => zones.flatMap((_, z) => {
            if (path.order.includes(z)) return [];
            const move = zones[path.order.at(-1)].moves.get(zones[z].id);
            const vnd = move.costVnd * vehicles;
            const moveMoney = finite ? Math.ceil(vnd / cellVnd - 1e-6) : 0;
            const moveCells = Math.ceil(move.minutes / cellMinutes - 1e-6);
            const best = Array.from({ length: days + 1 }, () => Array.from({ length: M + 1 }, () => ({ value: -Infinity, split: null })));
            for (let d = size; d <= days; d++) {
                for (let here = 1; here <= d - size + 1; here++) {
                    for (let m = moveMoney; m <= M; m++) {
                        for (let spent = 0; spent <= m - moveMoney; spent++) {
                            const value = path.best[d - here][m - moveMoney - spent].value + lookup(shared[z], here, moveCells, spent, d === days);
                            if (value > best[d][m].value + EPS) best[d][m] = { value, split: { here, before: m - moveMoney - spent } };
                        }
                    }
                }
            }
            return [{ order: [...path.order, z], best, prev: path, move: { moveMinutes: move.minutes, moveVnd: vnd } }];
        }));
        for (const path of level) consider(path.best[days][M].value, unfold(path, zones, days, M));
    }
    if (winner) return winner.stays;
    // Ví không đủ cho phương án nào: ở yên vùng rẻ nhất, rồi để Validate phán xử bằng hoá đơn thật.
    const billOf = (t) => entryVndOf(t.zone) + stayingVnd(t.zone, days, true) + t.cheapest[days];
    const { zone } = alone.reduce((best, t) => (billOf(t) < billOf(best) ? t : best));
    return [{ zone, days, moveMinutes: 0, moveVnd: 0 }];
}

function unfold(path, zones, days, m) {
    const zone = zones[path.order.at(-1)];
    if (!path.prev) return [{ zone, days, moveMinutes: 0, moveVnd: 0 }];
    const split = path.best[days][m].split;
    if (!split) return [];
    return [...unfold(path.prev, zones, days - split.here, split.before), { zone, days: split.here, ...path.move }];
}
