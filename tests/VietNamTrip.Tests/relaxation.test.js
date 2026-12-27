import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { estimateMinFeasibleBudget, planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import {
    JsonContextRepository,
    JsonEdgeRepository,
    JsonPoiRepository,
    JsonProvinceRepository
} from "../../src/VietNamTrip.Core/repository.js";
import { buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (relPath) => JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));

function makeScopedFacade(provinceIds) {
    const wanted = new Set(provinceIds);
    const provinces = readJson("tests/fixtures/data-2026-12/provinces.json").filter((p) => wanted.has(p.id));
    const pois = readJson("tests/fixtures/data-2026-12/pois.json").filter((p) => wanted.has(p.province_id));
    const poiIds = new Set(pois.map((p) => p.id));
    const context = readJson("tests/fixtures/data-2026-12/context.json").filter((c) => wanted.has(c.province_id));
    const edges = readJson("tests/fixtures/data-2026-12/edges.json").filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
    return new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(context),
        edgeRepo: new JsonEdgeRepository(buildShortestPathEdges(edges, pois))
    });
}

function makePoi(id, type, priceVnd, provinceId = "p1") {
    return { id, name: id, province_id: provinceId, type, price_vnd: priceVnd };
}

describe("estimateMinFeasibleBudget (A1a)", () => {
    it("tính đúng cận dưới theo headcount, rooms (ceil(headcount/2)) và nights n_minus_1 khi đủ POI", () => {
        const pois = [
            makePoi("l1", "lodging", 500000),
            makePoi("l2", "lodging", 300000),
            makePoi("l_other", "lodging", 100000, "p2"),
            makePoi("r1", "restaurant", 90000),
            makePoi("r2", "restaurant", 40000),
            makePoi("r3", "restaurant", 60000),
            makePoi("r4", "restaurant", 50000),
            makePoi("r_other", "restaurant", 10000, "p2"),
            makePoi("a1", "attraction", 5000),
            makePoi("h1", "hospital", 1000)
        ];
        const profile = { days: 3, budgetVnd: 1500000, provinceIds: ["p1"], headcount: 4 };
        const poisSnapshot = JSON.stringify(pois);
        const profileSnapshot = JSON.stringify(profile);

        const advice = estimateMinFeasibleBudget(pois, profile);

        expect(advice).toEqual({
            perDayVnd: 1000000,
            minBudgetVnd: 3000000,
            suggestedDays: 1,
            headcount: 4,
            rooms: 2,
            nights: 2,
            lodgingNightsMode: "n_minus_1"
        });
        expect("warnings" in advice).toBe(false);
        expect(JSON.stringify(pois)).toBe(poisSnapshot);
        expect(JSON.stringify(profile)).toBe(profileSnapshot);
    });

    it("tính qua nhiều tỉnh đã chọn khi có nhiều provinceIds", () => {
        const pois = [
            makePoi("l_p1", "lodging", 450000, "p1"),
            makePoi("l_p2", "lodging", 350000, "p2"),
            makePoi("r_p1_a", "restaurant", 50000, "p1"),
            makePoi("r_p1_b", "restaurant", 80000, "p1"),
            makePoi("r_p2_a", "restaurant", 40000, "p2"),
            makePoi("r_p2_b", "restaurant", 70000, "p2")
        ];

        const advice = estimateMinFeasibleBudget(pois, {
            days: 2,
            budgetVnd: 1000000,
            provinceIds: ["p1", "p2"]
        });

        expect(advice).toEqual({
            perDayVnd: 335000,
            minBudgetVnd: 670000,
            suggestedDays: 2,
            headcount: 1,
            rooms: 1,
            nights: 1,
            lodgingNightsMode: "n_minus_1"
        });
    });

    it("dữ liệu thật Hà Nội 3 ngày với 1.000.000đ cho minBudgetVnd > 1.000.000đ", () => {
        const pois = readJson("tests/fixtures/data-2026-12/pois.json");
        const advice = estimateMinFeasibleBudget(pois, {
            days: 3,
            budgetVnd: 1000000,
            provinceIds: ["ha_noi"]
        });

        expect(advice.perDayVnd).toBe(510000);
        expect(advice.minBudgetVnd).toBe(1530000);
        expect(advice.minBudgetVnd).toBeGreaterThan(1000000);
        expect(advice.suggestedDays).toBe(2);
        expect(advice.warnings).toBeUndefined();
    });

    it("luôn là cận dưới thực sự (<= tổng tiền lịch trình thật) trên cả 5 tỉnh demo", () => {
        const pois = readJson("tests/fixtures/data-2026-12/pois.json");
        const provinces = readJson("tests/fixtures/data-2026-12/provinces.json").filter((p) => p.is_demo);
        const questionnaire = readJson("tests/fixtures/data-2026-12/questionnaire.json");
        const facade = makeScopedFacade(provinces.map((p) => p.id));

        for (const prov of provinces) {
            const profile = buildDefaultProfile(questionnaire, {
                days: 3,
                budgetVnd: 15000000,
                provinceIds: [prov.id]
            });
            const planResult = facade.plan(profile);
            const floor = estimateMinFeasibleBudget(pois, profile);

            expect(planResult.ok).toBe(true);
            expect(floor.warnings).toBeUndefined();
            expect(floor.minBudgetVnd).toBeLessThanOrEqual(planResult.plan.budget.totalVnd);
        }
    });

    it("cảnh báo NO_LODGING_AVAILABLE khi tỉnh thiếu khách sạn", () => {
        const pois = [
            makePoi("r1", "restaurant", 50000),
            makePoi("r2", "restaurant", 60000),
            makePoi("r3", "restaurant", 70000)
        ];

        const advice = estimateMinFeasibleBudget(pois, {
            days: 2,
            budgetVnd: 400000,
            provinceIds: ["p1"]
        });

        expect(advice).toEqual({
            perDayVnd: 180000,
            minBudgetVnd: 360000,
            suggestedDays: 2,
            headcount: 1,
            rooms: 1,
            nights: 1,
            lodgingNightsMode: "n_minus_1",
            warnings: [{ code: "NO_LODGING_AVAILABLE", provinceIds: ["p1"] }]
        });
    });

    it("cảnh báo INSUFFICIENT_RESTAURANTS khi chỉ có 1 hoặc 2 quán ăn", () => {
        const pois = [
            makePoi("l1", "lodging", 300000),
            makePoi("r1", "restaurant", 50000),
            makePoi("r2", "restaurant", 70000)
        ];

        const advice = estimateMinFeasibleBudget(pois, {
            days: 2,
            budgetVnd: 900000,
            provinceIds: ["p1"]
        });

        expect(advice).toEqual({
            perDayVnd: 270000,
            minBudgetVnd: 540000,
            suggestedDays: 2,
            headcount: 1,
            rooms: 1,
            nights: 1,
            lodgingNightsMode: "n_minus_1",
            warnings: [{ code: "INSUFFICIENT_RESTAURANTS", provinceIds: ["p1"], found: 2, required: 3 }]
        });
    });

    it("cảnh báo NO_RESTAURANT_AVAILABLE khi tỉnh chưa có quán ăn nào", () => {
        const pois = [makePoi("l1", "lodging", 400000)];

        const advice = estimateMinFeasibleBudget(pois, {
            days: 3,
            budgetVnd: 1000000,
            provinceIds: ["p1"]
        });

        expect(advice).toEqual({
            perDayVnd: 266667,
            minBudgetVnd: 800000,
            suggestedDays: 3,
            headcount: 1,
            rooms: 1,
            nights: 2,
            lodgingNightsMode: "n_minus_1",
            warnings: [{ code: "NO_RESTAURANT_AVAILABLE", provinceIds: ["p1"], found: 0, required: 3 }]
        });
    });

    it("trả suggestedDays = 0 và cảnh báo cả hai loại khi thiếu lodging lẫn restaurant hoặc rỗng", () => {
        const emptyAdvice = estimateMinFeasibleBudget([], {
            days: 3,
            budgetVnd: 1000000,
            provinceIds: ["p1"]
        });

        expect(emptyAdvice).toEqual({
            perDayVnd: 0,
            minBudgetVnd: 0,
            suggestedDays: 0,
            headcount: 1,
            rooms: 1,
            nights: 2,
            lodgingNightsMode: "n_minus_1",
            warnings: [
                { code: "NO_LODGING_AVAILABLE", provinceIds: ["p1"] },
                { code: "NO_RESTAURANT_AVAILABLE", provinceIds: ["p1"], found: 0, required: 3 }
            ]
        });

        const noProvAdvice = estimateMinFeasibleBudget([makePoi("l1", "lodging", 300000)], {
            days: 2,
            budgetVnd: 500000,
            provinceIds: []
        });
        expect(noProvAdvice.perDayVnd).toBe(0);
        expect(noProvAdvice.suggestedDays).toBe(0);
        expect(noProvAdvice.warnings).toHaveLength(2);
    });

    it("bỏ qua POI sai/âm/null price_vnd và kẹp days/budgetVnd không hợp lệ về 0", () => {
        const pois = [
            makePoi("l_bad_null", "lodging", null),
            makePoi("l_bad_neg", "lodging", -200000),
            makePoi("l_bad_str", "lodging", "100000"),
            makePoi("l_ok", "lodging", 500000),
            makePoi("r_bad", "restaurant", Number.NaN),
            makePoi("r_ok", "restaurant", 50000)
        ];

        const advice = estimateMinFeasibleBudget(pois, {
            days: -2,
            budgetVnd: Number.NaN,
            provinceIds: ["p1"]
        });

        expect(advice).toEqual({
            perDayVnd: 550000,
            minBudgetVnd: 0,
            suggestedDays: 0,
            headcount: 1,
            rooms: 1,
            nights: 0,
            lodgingNightsMode: "n_minus_1",
            warnings: [{ code: "INSUFFICIENT_RESTAURANTS", provinceIds: ["p1"], found: 1, required: 3 }]
        });
    });

    it("chuyến đi 1 ngày luôn tính 0 đêm khách sạn kể cả khi lodgingNightsMode = n_nights", () => {
        const pois = [
            makePoi("l1", "lodging", 500000),
            makePoi("r1", "restaurant", 50000),
            makePoi("r2", "restaurant", 60000),
            makePoi("r3", "restaurant", 70000)
        ];
        const advice = estimateMinFeasibleBudget(pois, {
            days: 1,
            budgetVnd: 500000,
            provinceIds: ["p1"],
            headcount: 2,
            lodgingNightsMode: "n_nights"
        });
        expect(advice).toEqual({
            perDayVnd: 360000,
            minBudgetVnd: 360000,
            suggestedDays: 1,
            headcount: 2,
            rooms: 1,
            nights: 0,
            lodgingNightsMode: "n_nights"
        });
    });

    it("phân biệt lodgingNightsMode n_minus_1 (2 đêm) và n_nights (3 đêm) cho chuyến 3 ngày 4 người", () => {
        const pois = [
            makePoi("l1", "lodging", 300000),
            makePoi("r1", "restaurant", 40000),
            makePoi("r2", "restaurant", 50000),
            makePoi("r3", "restaurant", 60000)
        ];
        const base = { days: 3, budgetVnd: 4000000, provinceIds: ["p1"], headcount: 4 };
        const nMinus1 = estimateMinFeasibleBudget(pois, { ...base, lodgingNightsMode: "n_minus_1" });
        const nNights = estimateMinFeasibleBudget(pois, { ...base, lodgingNightsMode: "n_nights" });

        expect(nMinus1.nights).toBe(2);
        expect(nMinus1.minBudgetVnd).toBe(2 * 600000 + 3 * 600000);
        expect(nNights.nights).toBe(3);
        expect(nNights.minBudgetVnd).toBe(3 * 600000 + 3 * 600000);
    });
});

function makeRelaxationProfile(overrides = {}) {
    return {
        days: 3,
        startDate: "2026-12-10",
        budgetVnd: 1000000,
        provinceIds: ["ha_noi"],
        groupTypes: ["friends"],
        headcount: 2,
        allergies: ["peanut"],
        accessibility: ["wheelchair"],
        mustAvoid: ["poi_avoid"],
        mustVisit: ["poi_must"],
        wishlist: ["poi_wish"],
        dietary: ["vegetarian"],
        pace: "packed",
        interests: ["nature", "culture", "food"],
        ...overrides
    };
}

describe("planWithRelaxation (A1b)", () => {
    it("trả kết quả ngay ở lần đầu khi planFn thành công và không sửa profile gốc", () => {
        const profile = makeRelaxationProfile();
        const snapshot = JSON.stringify(profile);
        let calls = 0;
        const planFn = (p) => {
            calls++;
            return { ok: true, usedPace: p.pace };
        };

        const res = planWithRelaxation(planFn, profile, { pois: [] });

        expect(calls).toBe(1);
        expect(res).toEqual({ ok: true, usedPace: "packed", relaxations: [], budgetAdvice: null });
        expect(JSON.stringify(profile)).toBe(snapshot);
    });

    it("nới lỏng cộng dồn đúng thứ tự dietary -> lodging_type(skipped) -> pace -> interests và dừng khi thành công", () => {
        const seen = [];
        const planFn = (p) => {
            seen.push({
                dietary: [...p.dietary],
                pace: p.pace,
                interests: [...p.interests],
                allergies: [...p.allergies]
            });
            return seen.length <= 4
                ? { ok: false, error: "NO_FEASIBLE_SET", reason: `fail-${seen.length}` }
                : { ok: true, tag: "rescued-at-5" };
        };

        const res = planWithRelaxation(planFn, makeRelaxationProfile(), { pois: [] });

        expect(res.ok).toBe(true);
        expect(res.tag).toBe("rescued-at-5");
        expect(res.budgetAdvice).toBeNull();
        expect(seen).toEqual([
            { dietary: ["vegetarian"], pace: "packed", interests: ["nature", "culture", "food"], allergies: ["peanut"] },
            { dietary: [], pace: "packed", interests: ["nature", "culture", "food"], allergies: ["peanut"] },
            { dietary: [], pace: "balanced", interests: ["nature", "culture", "food"], allergies: ["peanut"] },
            { dietary: [], pace: "relaxed", interests: ["nature", "culture", "food"], allergies: ["peanut"] },
            { dietary: [], pace: "relaxed", interests: ["nature", "culture"], allergies: ["peanut"] }
        ]);
        expect(res.relaxations).toEqual([
            { rule: "dietary", from: ["vegetarian"], to: [] },
            { rule: "lodging_type", skipped: true },
            { rule: "pace", from: "packed", to: "balanced" },
            { rule: "pace", from: "balanced", to: "relaxed" },
            { rule: "interests", dropped: "food", from: ["nature", "culture", "food"], to: ["nature", "culture"] }
        ]);
    });

    it("không bao giờ đổi 11 trường cấm và gọi planFn tối đa 6 lần dù có nhiều sở thích", () => {
        const forbidden = [
            "days", "startDate", "budgetVnd", "provinceIds", "groupTypes",
            "headcount", "allergies", "accessibility", "mustAvoid", "mustVisit", "wishlist"
        ];
        const profile = makeRelaxationProfile({ interests: ["a", "b", "c", "d", "e"] });
        const snapshots = [];
        const planFn = (p) => {
            snapshots.push(p);
            return { ok: false, error: "BUDGET_EXCEEDED", reason: "luôn lỗi" };
        };

        const res = planWithRelaxation(planFn, profile, {
            pois: [
                makePoi("l1", "lodging", 420000, "ha_noi"),
                makePoi("r1", "restaurant", 55000, "ha_noi"),
                makePoi("r2", "restaurant", 55000, "ha_noi"),
                makePoi("r3", "restaurant", 120000, "ha_noi")
            ]
        });

        expect(snapshots).toHaveLength(6);
        for (const sent of snapshots) {
            for (const key of forbidden) {
                expect(sent[key]).toEqual(profile[key]);
            }
        }
        expect(res.ok).toBe(false);
        expect(res.error).toBe("BUDGET_EXCEEDED");
        expect(res.reason).toBe("luôn lỗi");
        expect(res.budgetAdvice).toEqual({
            perDayVnd: 740000,
            minBudgetVnd: 2220000,
            suggestedDays: 1,
            headcount: 2,
            rooms: 1,
            nights: 2,
            lodgingNightsMode: "n_minus_1"
        });
    });

    it("trả lỗi của lần chạy đầu tiên và không gắn budgetAdvice nếu lỗi không phải BUDGET_EXCEEDED / NO_FEASIBLE_SET", () => {
        let count = 0;
        const planFn = () => {
            count++;
            return count === 1
                ? { ok: false, error: "CLOSED_VIOLATION", reason: "lỗi gốc lần 1" }
                : { ok: false, error: "NO_FEASIBLE_SET", reason: "lỗi sau khi nới" };
        };

        const res = planWithRelaxation(planFn, makeRelaxationProfile({ dietary: ["halal"], pace: "relaxed", interests: ["nature"] }));

        expect(count).toBe(2);
        expect(res.ok).toBe(false);
        expect(res.error).toBe("CLOSED_VIOLATION");
        expect(res.reason).toBe("lỗi gốc lần 1");
        expect(res.budgetAdvice).toBeNull();
        expect(res.relaxations).toEqual([
            { rule: "dietary", from: ["halal"], to: [] },
            { rule: "lodging_type", skipped: true }
        ]);
    });

    it("tích hợp TripPlannerFacade trên dữ liệu thật Hà Nội 3 ngày 1.000.000đ trả budgetAdvice > 1.000.000đ", () => {
        const pois = readJson("tests/fixtures/data-2026-12/pois.json");
        const questionnaire = readJson("tests/fixtures/data-2026-12/questionnaire.json");
        const facade = makeScopedFacade(["ha_noi"]);
        const profile = buildDefaultProfile(questionnaire, {
            days: 3,
            budgetVnd: 1000000,
            provinceIds: ["ha_noi"],
            pace: "packed",
            interests: ["nature", "culture", "food"]
        });

        const res = planWithRelaxation((p) => facade.plan(p), profile, { pois });

        expect(res.ok).toBe(false);
        expect(["BUDGET_EXCEEDED", "NO_FEASIBLE_SET"]).toContain(res.error);
        expect(res.budgetAdvice).toEqual({
            perDayVnd: 740000,
            minBudgetVnd: 2220000,
            suggestedDays: 1,
            headcount: 2,
            rooms: 1,
            nights: 2,
            lodgingNightsMode: "n_minus_1"
        });
        expect(res.relaxations.length).toBeGreaterThanOrEqual(4);
    });

    it("không gắn budgetAdvice khi lỗi là NO_FEASIBLE_SET / NIGHT_WITHOUT_LODGING dù ngân sách rất dư (solo + pets ở Hà Nội)", () => {
        const pois = readJson("tests/fixtures/data-2026-12/pois.json");
        const questionnaire = readJson("tests/fixtures/data-2026-12/questionnaire.json");
        const facade = makeScopedFacade(["ha_noi"]);
        const profile = buildDefaultProfile(questionnaire, {
            days: 4,
            budgetVnd: 125000000,
            provinceIds: ["ha_noi"],
            groupTypes: ["solo", "pets"],
            headcount: 1,
            pace: "balanced",
            interests: ["nature", "food", "shopping"]
        });

        const res = planWithRelaxation((p) => facade.plan(p), profile, { pois });

        expect(res.ok).toBe(false);
        expect(res.budgetAdvice).toBeNull();
    });
});
