// Chọn vùng lưu trú trước khi chọn điểm (docs/algorithms.md, mục 9).
import { describe, expect, it } from "vitest";
import { knapsackTable2D, solveKnapsack2D } from "../../src/VietNamTrip.Core/knapsackDp.js";
import { groupHotelsIntoZones, nearestZone, planStays } from "../../src/VietNamTrip.Core/stayZones.js";
import { buildEdgeIndex } from "../../src/VietNamTrip.Core/travelGraph.js";

const hotel = (id) => ({ id, province_id: "x", type: "lodging", lat: 11.9, lon: 108.4 });
const edge = (from, to, minutes) => ({ from, to, minutes, km: minutes, cost_vnd: minutes * 1000 });

describe("gom khách sạn thành vùng", () => {
    it("nối bắc cầu những khách sạn gần nhau, tách nhóm ở xa", () => {
        const index = buildEdgeIndex([
            edge("a", "b", 20), edge("b", "c", 20), edge("a", "c", 40), edge("a", "z", 180), edge("b", "z", 180), edge("c", "z", 180)
        ]);
        const zones = groupHotelsIntoZones(["z", "c", "a", "b"].map(hotel), index);
        expect(zones.map((g) => g.map((h) => h.id))).toEqual([["a", "b", "c"], ["z"]]);
    });
});

describe("bảng giá trị knapsack", () => {
    it("mỗi ô bằng đúng tổng Score mà solveKnapsack2D chọn với sức chứa đó", () => {
        const items = [[3, 2, 0.9], [2, 4, 0.7], [4, 1, 0.8], [1, 3, 0.3], [2, 2, 0.5]]
            .map(([timeCells, moneyCells, score], i) => ({ poi: { id: `p${i}`, score }, timeCells, moneyCells, score }));
        const table = knapsackTable2D(items, 9, 8);
        for (let t = 1; t <= 9; t++) {
            for (let m = 0; m <= 8; m++) {
                const best = solveKnapsack2D(items, t, m).reduce((sum, p) => sum + p.score, 0);
                expect(table[t * 9 + m], `t=${t} m=${m}`).toBeCloseTo(best, 9);
            }
        }
    });
});

// Mỗi ngày 2 ô giờ, mỗi điểm nặng 1 ô (60 phút). Điểm "a*" gần vùng A, "b*" gần vùng B; từ vùng này không đi về vùng kia trong ngày được.
const items = (spec) => Object.entries(spec).flatMap(([side, scores]) =>
    scores.map((score, i) => ({ poi: { id: `${side}${i}` }, score, pinned: false })));
function zone(id, own, { moves = {}, extraPerNightVnd = 0, extraPerDayVnd = 0 } = {}) {
    const legs = new Map(own.map((it) => [it.poi.id, { hotelMinutes: it.poi.id[0] === id ? 10 : 200, legCostVnd: 0 }]));
    return { id, hotels: [hotel(id)], legs, extraPerNightVnd, extraPerDayVnd, moves: new Map(Object.entries(moves)) };
}
function plan(own, { days = 3, moneyVnd = Infinity, moveMinutes = 0, moveVnd = 0, a = {}, b = {}, priceVnd = 0, ...rest } = {}) {
    const move = { minutes: moveMinutes, costVnd: moveVnd };
    const zones = [zone("a", own, { ...a, moves: { b: move } }), zone("b", own, { ...b, moves: { a: move } })];
    return planStays({
        zones, items: own, days, moneyVnd, maxTravelMinutes: 180, vehicles: 1, dayCells: 2, cellMinutes: 60,
        weigh: () => ({ timeWeight: 60, moneyWeight: priceVnd }), ...rest
    }).map((s) => [s.zone.id, s.days]);
}

describe("chọn vùng và số ngày", () => {
    const own = items({ a: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], b: [0.9, 0.9] });

    it("qua vùng thứ hai khi điểm ở đó đáng hơn: 4 x 0,5 + 2 x 0,9 > 6 x 0,5", () => {
        expect(Object.fromEntries(plan(own))).toEqual({ a: 2, b: 1 });
    });

    it("xe mất nửa ngày thì qua B trước cho đỡ phí; mất trọn ngày thì ở yên", () => {
        expect(plan(own, { moveMinutes: 60 })).toEqual([["b", 1], ["a", 2]]); // 2 x 0,9 + 3 x 0,5 = 3,3
        expect(plan(own, { moveMinutes: 120 })).toEqual([["a", 3]]); // 2 x 0,9 + 2 x 0,5 = 2,8
    });

    it("tiền xe vượt ví thì ở yên", () => {
        expect(plan(own, { moneyVnd: 1_000_000, moveVnd: 2_000_000 })).toEqual([["a", 3]]);
        expect(plan(own, { moneyVnd: 5_000_000, moveVnd: 2_000_000 })).toHaveLength(2);
    });

    it("hơn chưa tới 5% thì không đáng dọn đồ", () => {
        expect(plan(items({ a: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], b: [0.52, 0.52] }))).toEqual([["a", 3]]);
    });

    it("điểm đã ghim kéo theo vùng của nó dù Score thấp", () => {
        const pinned = items({ a: [0.9, 0.9, 0.9, 0.9], b: [0.1] }).map((it) => ({ ...it, pinned: it.poi.id === "b0" }));
        expect(plan(pinned, { days: 1 })).toEqual([["b", 1]]);
    });

    it("phòng rẻ mà xe về mỗi ngày đắt thì thua vùng có tổng rẻ hơn", () => {
        const equal = items({ a: [0.5, 0.5], b: [0.5, 0.5] });
        const a = { extraPerDayVnd: 900_000 }, b = { extraPerNightVnd: 500_000 };
        expect(plan(equal, { days: 1, moneyVnd: 600_000, a, b })).toEqual([["b", 1]]);
        expect(plan(equal, { days: 1, moneyVnd: 1, a, b })).toEqual([["b", 1]]); // không vùng nào vừa ví: lấy vùng rẻ nhất
    });

    it("đêm cuối không ngủ lại thì không tính tiền phòng đêm đó", () => {
        const equal = items({ a: [0.5], b: [0.9, 0.9] });
        const opts = { days: 1, moneyVnd: 100_000, b: { extraPerNightVnd: 500_000 } };
        expect(plan(equal, opts)).toEqual([["a", 1]]);
        expect(plan(equal, { ...opts, lastNightCharged: false })).toEqual([["b", 1]]);
    });
});

it("nearestZone: lấy vùng gần nhất, null nếu không đi về nổi trong ngày", () => {
    const own = items({ a: [0.5], b: [0.5] });
    const zones = [zone("a", own), zone("b", own)];
    expect(nearestZone("b0", zones, 180)?.id).toBe("b");
    expect(nearestZone("b0", zones.slice(0, 1), 180)).toBeNull();
});
