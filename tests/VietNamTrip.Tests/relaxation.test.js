import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { estimateMinFeasibleBudget } from "../../src/VietNamTrip.Core/relaxation.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (relPath) => JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));

function makePoi(id, type, priceVnd, provinceId = "p1") {
    return { id, name: id, province_id: provinceId, type, price_vnd: priceVnd };
}

describe("estimateMinFeasibleBudget (A1a)", () => {
    it("tính đúng cận dưới với lodging rẻ nhất + 3 quán ăn rẻ nhất, không nhân headcount và không thêm warnings khi đủ POI", () => {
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
            perDayVnd: 450000,
            minBudgetVnd: 1350000,
            suggestedDays: 3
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
            perDayVnd: 510000,
            minBudgetVnd: 1020000,
            suggestedDays: 1
        });
    });

    it("dữ liệu thật Hà Nội 3 ngày với 1.000.000đ cho minBudgetVnd > 1.000.000đ", () => {
        const pois = readJson("data/pois.json");
        const advice = estimateMinFeasibleBudget(pois, {
            days: 3,
            budgetVnd: 1000000,
            provinceIds: ["ha_noi"]
        });

        expect(advice.perDayVnd).toBe(650000);
        expect(advice.minBudgetVnd).toBe(1950000);
        expect(advice.minBudgetVnd).toBeGreaterThan(1000000);
        expect(advice.suggestedDays).toBe(1);
        expect(advice.warnings).toBeUndefined();
    });

    it("luôn là cận dưới thực sự (<= tổng tiền lịch trình thật) trên cả 5 tỉnh demo", () => {
        const pois = readJson("data/pois.json");
        const provinces = readJson("data/provinces.json").filter((p) => p.is_demo);
        const questionnaire = readJson("data/questionnaire.json");
        const facade = new TripPlannerFacade();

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
            perDayVnd: 420000,
            minBudgetVnd: 840000,
            suggestedDays: 2,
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
            perDayVnd: 400000,
            minBudgetVnd: 1200000,
            suggestedDays: 2,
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
            warnings: [{ code: "INSUFFICIENT_RESTAURANTS", provinceIds: ["p1"], found: 1, required: 3 }]
        });
    });
});
