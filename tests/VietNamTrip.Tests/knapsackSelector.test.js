import { describe, it, expect } from "vitest";
import {
    PACE_HOURS_PER_DAY,
    computeCapacityMinutes,
    comparePois,
    areSimilarPois,
    selectPois,
    KnapsackSelector
} from "../../src/VietNamTrip.Core/knapsackSelector.js";
import { dayCapacity, effectiveActiveMinutes } from "../../src/VietNamTrip.Core/paceConfig.js";

function makePoi(overrides = {}) {
    return {
        id: "poi_1",
        name: "Sample POI",
        province_id: "lam_dong",
        type: "attraction",
        visit_minutes: { short: 60, long: 120 },
        price_vnd: 50000,
        popularity: 0.7,
        tags: ["nature", "viewpoint"],
        ...overrides
    };
}

function makeProfile(overrides = {}) {
    return {
        days: 1,
        pace: "balanced",
        mustVisit: [],
        wishlist: [],
        ...overrides
    };
}

describe("computeCapacityMinutes", () => {
    it("calculates capacity for relaxed, balanced (default), and packed paces", () => {
        expect(computeCapacityMinutes({ days: 2, pace: "relaxed" })).toBe(2 * dayCapacity("relaxed").dayMinutes);
        expect(computeCapacityMinutes({ days: 2 })).toBe(2 * 396);
        expect(computeCapacityMinutes({ days: 3, pace: "packed" })).toBe(Math.floor(3 * dayCapacity("packed").dayMinutes));
        // Vali giờ là quỹ giờ đã trừ đệm, không phải cả 7/9/11 tiếng (mục 2.1 của spec sửa pipeline).
        for (const pace of ["relaxed", "balanced", "packed"]) {
            expect(computeCapacityMinutes({ days: 1, pace })).toBeLessThanOrEqual(effectiveActiveMinutes(pace));
        }
        expect(PACE_HOURS_PER_DAY).toEqual({ relaxed: 7, balanced: 9, packed: 11 });
    });

    it("throws on invalid profile, days, or pace", () => {
        expect(() => computeCapacityMinutes(null)).toThrow(TypeError);
        expect(() => computeCapacityMinutes({ days: 0 })).toThrow(RangeError);
        expect(() => computeCapacityMinutes({ days: 1.5 })).toThrow(RangeError);
        expect(() => computeCapacityMinutes({ days: 1, pace: "ultra" })).toThrow(RangeError);
    });
});

describe("selectPois - pre-filtering", () => {
    it("drops POIs with score <= 0 and missing/invalid scores", () => {
        const pois = [
            makePoi({ id: "pos", tags: ["a"] }),
            makePoi({ id: "zero", tags: ["b"] }),
            makePoi({ id: "neg", tags: ["c"] }),
            makePoi({ id: "missing", tags: ["d"] })
        ];
        const scores = new Map([
            ["pos", 0.5],
            ["zero", 0],
            ["neg", -0.2],
            ["nan_score", Number.NaN]
        ]);
        pois.push(makePoi({ id: "nan_score", tags: ["e"] }));

        const { selected, meta } = selectPois(pois, scores, makeProfile());
        expect(selected.map((p) => p.id)).toEqual(["pos"]);
        expect(meta.droppedByScore).toEqual(["zero", "neg", "missing", "nan_score"]);
    });

    it("only selects attraction and experience types by default", () => {
        const pois = [
            makePoi({ id: "attr", type: "attraction" }),
            makePoi({ id: "exp", type: "experience", tags: ["craft"] }),
            makePoi({ id: "rest", type: "restaurant" }),
            makePoi({ id: "hotel", type: "lodging" }),
            makePoi({ id: "hosp", type: "hospital" })
        ];
        const scores = new Map(pois.map((p) => [p.id, 0.8]));

        const { selected, meta } = selectPois(pois, scores, makeProfile());
        expect(selected.map((p) => p.id)).toEqual(["attr", "exp"]);
        expect(meta.droppedByType).toEqual(["rest", "hotel", "hosp"]);
    });

    it("drops POIs with missing or non-positive visit_minutes.short", () => {
        const pois = [
            makePoi({ id: "ok" }),
            makePoi({ id: "no_vm", visit_minutes: null }),
            makePoi({ id: "zero_vm", visit_minutes: { short: 0, long: 30 } })
        ];
        const scores = new Map(pois.map((p) => [p.id, 0.8]));

        const { selected, meta } = selectPois(pois, scores, makeProfile());
        expect(selected.map((p) => p.id)).toEqual(["ok"]);
        expect(meta.droppedInvalidWeight).toEqual(["no_vm", "zero_vm"]);
    });
});

describe("selectPois - 0/1 Knapsack DP", () => {
    it("finds the optimal combination rather than greedy-by-score", () => {
        // Vali 1 ngày relaxed còn 285 phút (7h, trừ đệm 25%, trừ chặng về); mỗi điểm cõng thêm 30 phút đi đường.
        // Greedy picks p_big (0.9, 240+30m) leaving 15m -> total 0.9.
        // Optimal 0/1 DP picks p1 (0.6, 100+30m) + p2 (0.65, 110+30m) = 1.25 (270m).
        const pois = [
            makePoi({ id: "p_big", visit_minutes: { short: 240 }, tags: ["a"] }),
            makePoi({ id: "p1", visit_minutes: { short: 100 }, tags: ["b"] }),
            makePoi({ id: "p2", visit_minutes: { short: 110 }, tags: ["c"] })
        ];
        const scores = new Map([
            ["p_big", 0.9],
            ["p1", 0.6],
            ["p2", 0.65]
        ]);

        const { selected, meta } = selectPois(pois, scores, makeProfile({ pace: "relaxed" }));
        expect(selected.map((p) => p.id)).toEqual(["p2", "p1"]);
        expect(meta.usedMinutes).toBe(210);
        expect(meta.totalScore).toBeCloseTo(1.25, 6);
    });

    it("picks each POI at most once (0/1, not unbounded)", () => {
        const pois = [makePoi({ id: "only_one", visit_minutes: { short: 100 } })];
        const scores = new Map([["only_one", 0.8]]);

        const { selected, meta } = selectPois(pois, scores, makeProfile());
        expect(selected).toHaveLength(1);
        expect(meta.usedMinutes).toBe(100);
    });
});

describe("selectPois - pinned POIs (mustVisit & wishlist)", () => {
    it("reserves pinned POIs first even when non-pinned items have higher combined score", () => {
        // Vali 285 phút (relaxed, 1 ngày), mỗi điểm cõng thêm 30 phút đi đường.
        // Pinned p_pin takes 150+30m (score 0.4), leaving 105m.
        // p_a (100+30m, 0.8) and p_b (100+30m, 0.8) cannot fit with p_pin,
        // so p_pin must stay and p_small (60+30m, 0.5) fills the rest.
        const pois = [
            makePoi({ id: "p_pin", visit_minutes: { short: 150 }, tags: ["x"] }),
            makePoi({ id: "p_a", visit_minutes: { short: 100 }, tags: ["y"] }),
            makePoi({ id: "p_b", visit_minutes: { short: 100 }, tags: ["z"] }),
            makePoi({ id: "p_small", visit_minutes: { short: 60 }, tags: ["w"] })
        ];
        const scores = new Map([
            ["p_pin", 0.4],
            ["p_a", 0.8],
            ["p_b", 0.8],
            ["p_small", 0.5]
        ]);

        const { selected } = selectPois(
            pois,
            scores,
            makeProfile({ pace: "relaxed", mustVisit: ["p_pin"] })
        );
        expect(selected.map((p) => p.id)).toEqual(["p_small", "p_pin"]);
    });

    it("warns when a pinned POI exceeds remaining capacity", () => {
        const pois = [makePoi({ id: "huge", visit_minutes: { short: 600 } })];
        const scores = new Map([["huge", 0.9]]);

        const { selected, meta } = selectPois(
            pois,
            scores,
            makeProfile({ pace: "relaxed", wishlist: ["huge"] })
        );
        expect(selected).toEqual([]);
        expect(meta.pinnedDropped).toEqual(["huge"]);
        expect(meta.warnings).toEqual([{ code: "PINNED_OVER_CAPACITY", poiId: "huge" }]);
    });
});

describe("comparePois & tie-break", () => {
    it("breaks ties by score -> rating/popularity -> price -> id", () => {
        const scores = new Map([
            ["a", 0.8],
            ["b", 0.8],
            ["c", 0.8],
            ["d", 0.8],
            ["e", 0.9]
        ]);
        const pois = [
            makePoi({ id: "d", popularity: 0.7, price_vnd: 50000 }),
            makePoi({ id: "c", popularity: 0.7, price_vnd: 50000 }),
            makePoi({ id: "b", popularity: 0.7, price_vnd: 20000 }),
            makePoi({ id: "a", popularity: 0.9, price_vnd: 90000 }),
            makePoi({ id: "e", popularity: 0.5, price_vnd: 90000 })
        ];

        const sorted = [...pois].sort((x, y) => comparePois(x, y, scores));
        expect(sorted.map((p) => p.id)).toEqual(["e", "a", "b", "c", "d"]);
    });
});

describe("similarity deduplication", () => {
    it("detects near-similar POIs of the same type", () => {
        const beach1 = makePoi({ id: "b1", type: "attraction", tags: ["beach", "outdoor", "scenic"] });
        const beach2 = makePoi({ id: "b2", type: "attraction", tags: ["beach", "outdoor"] });
        const museum = makePoi({ id: "m1", type: "attraction", tags: ["museum", "indoor"] });
        const exp = makePoi({ id: "e1", type: "experience", tags: ["beach", "outdoor"] });

        expect(areSimilarPois(beach1, beach2)).toBe(true);
        expect(areSimilarPois(beach1, museum)).toBe(false);
        expect(areSimilarPois(beach1, exp)).toBe(false);
    });

    it("caps near-similar non-pinned POIs at `days` while keeping pinned ones", () => {
        const pois = [
            makePoi({ id: "b1", tags: ["beach", "outdoor"] }),
            makePoi({ id: "b2", tags: ["beach", "outdoor"] }),
            makePoi({ id: "b3", tags: ["beach", "outdoor"] })
        ];
        const scores = new Map([
            ["b1", 0.9],
            ["b2", 0.8],
            ["b3", 0.7]
        ]);

        // 1 day -> only top 1 non-pinned beach kept.
        const oneDay = selectPois(pois, scores, makeProfile({ days: 1 }));
        expect(oneDay.selected.map((p) => p.id)).toEqual(["b1"]);
        expect(oneDay.meta.droppedBySimilarity).toEqual(["b2", "b3"]);

        // 1 day with b3 pinned -> b3 is kept, b1 is kept (count=1 < 1? wait: b3 already in keptForSimilarity, so count=1 >= 1 drops b1 & b2).
        const oneDayPinned = selectPois(pois, scores, makeProfile({ days: 1, mustVisit: ["b3"] }));
        expect(oneDayPinned.selected.map((p) => p.id)).toEqual(["b3"]);

        // 2 days -> top 2 kept.
        const twoDays = selectPois(pois, scores, makeProfile({ days: 2 }));
        expect(twoDays.selected.map((p) => p.id)).toEqual(["b1", "b2"]);
    });
});

describe("KnapsackSelector step", () => {
    it("reads ctx and returns new ctx with selected and selectionMeta", () => {
        const poi = makePoi({ id: "p1" });
        const ctx = {
            profile: makeProfile(),
            validPois: [poi],
            scores: new Map([["p1", 0.75]]),
            extra: "kept"
        };

        const step = new KnapsackSelector();
        const next = step.run(ctx);

        expect(next.extra).toBe("kept");
        expect(next.selected).toEqual([poi]);
        expect(next.selectionMeta.capacityMinutes).toBe(396);
        expect(next.selectionMeta.usedMinutes).toBe(60);
    });
});
