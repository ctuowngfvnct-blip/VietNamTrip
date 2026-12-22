import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { isPureCafe } from "../../src/VietNamTrip.Core/attachSections.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { getPaceRule } from "../../src/VietNamTrip.Core/paceConfig.js";
import { createFullPipelineSteps } from "../../src/VietNamTrip.Core/pipelineSteps.js";
import { planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import {
    JsonContextRepository,
    JsonEdgeRepository,
    JsonPoiRepository,
    JsonProvinceRepository
} from "../../src/VietNamTrip.Core/repository.js";
import { scheduleDays } from "../../src/VietNamTrip.Core/schedule.js";
import { buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";

const DEMO_PROVINCES = new Set(["ho_chi_minh_city", "lam_dong", "thai_nguyen", "bac_ninh", "quang_ninh", "ninh_binh"]);

function buildDemoEnvironment() {
    const provinces = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/provinces.json", "utf8")).filter((p) => DEMO_PROVINCES.has(p.id));
    const pois = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/pois.json", "utf8")).filter((p) => DEMO_PROVINCES.has(p.province_id));
    const contexts = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/context.json", "utf8")).filter((c) => DEMO_PROVINCES.has(c.province_id));
    const poiIds = new Set(pois.map((p) => p.id));
    const rawEdges = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
    const edges = buildShortestPathEdges(rawEdges, pois);

    const facade = new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(contexts),
        edgeRepo: new JsonEdgeRepository(edges),
        steps: createFullPipelineSteps({ edges })
    });
    return { facade, pois, edges, poiById: new Map(pois.map((p) => [p.id, p])) };
}

function overlapsRange(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && aEnd > bStart;
}

function assertFix1And2Invariants(result, profile, edges, poiById, options = {}) {
    expect(result.ok, `${result.error ?? ""} ${result.reason ?? ""}`).toBe(true);
    const effectiveProfile = result.profile ?? profile;
    const paceRule = getPaceRule(effectiveProfile.pace ?? "balanced");

    // Buổi tối (evening) là suất riêng, không tính vào trần số điểm ban ngày.
    // Lỗi #2: trần poisPerDay[1] và effectiveMaxActiveMinutes (bufferRatio)
    expect(result.plan.activities.every((d) => d.stops.filter((s) => !s.evening).length <= paceRule.poisPerDay[1])).toBe(true);
    const schMeta = scheduleDays(result.orderedDays, effectiveProfile, edges).meta;
    schMeta.days.forEach((dayMeta, dayIdx) => {
        expect(dayMeta.totalSpanMinutes).toBeLessThanOrEqual(dayMeta.effectiveMaxActiveMinutes);
        expect(dayMeta.lunchBreak.endMinutes - dayMeta.lunchBreak.startMinutes).toBe(60);
        for (const stop of result.scheduledDays[dayIdx]) {
            expect(overlapsRange(stop.arriveMinutes, stop.departMinutes, dayMeta.lunchBreak.startMinutes, dayMeta.lunchBreak.endMinutes)).toBe(false);
        }
    });

    // Lỗi #1: đủ 3 bữa/ngày, không đè giờ tham quan, bữa chính không chọn cà phê thuần, hạn chế lặp liên ngày
    const mainMealIds = new Set();
    result.plan.food.forEach((dayFood, dayIdx) => {
        expect(dayFood.meals.map((m) => m.meal)).toEqual(["breakfast", "lunch", "dinner"]);
        for (const meal of dayFood.meals) {
            expect(meal.chosen).not.toBeNull();
            for (const stop of result.scheduledDays[dayIdx]) {
                expect(overlapsRange(stop.arriveMinutes, stop.departMinutes, meal.startMinutes, meal.endMinutes)).toBe(false);
            }
            if (meal.meal === "lunch" || meal.meal === "dinner") {
                mainMealIds.add(meal.chosen.id);
                if (options.expectRealMainMeals !== false) {
                    expect(isPureCafe(poiById.get(meal.chosen.id))).toBe(false);
                }
            }
        }
    });
    if (effectiveProfile.days >= 2 && options.expectDistinctMainMeals !== false) {
        expect(mainMealIds.size).toBeGreaterThanOrEqual(2);
    }
}

const { facade, pois, edges, poiById } = buildDemoEnvironment();

const CASES = [
    {
        name: "Case 1: Ninh Bình 3 ngày relaxed (Solo)",
        profile: { days: 3, startDate: "2027-02-12", budgetVnd: 15000000, provinceIds: ["ninh_binh"], groupTypes: ["solo"], headcount: 1, interests: ["nature", "culture"], pace: "relaxed" }
    },
    {
        name: "Case 2: Ninh Bình + Thái Nguyên 4 ngày balanced (Solo)",
        profile: { days: 4, startDate: "2026-12-25", budgetVnd: 100000000, provinceIds: ["ninh_binh", "thai_nguyen"], groupTypes: ["solo"], headcount: 1, interests: ["nature", "culture"], pace: "balanced" }
    },
    {
        name: "Case 3: Bắc Ninh + Lâm Đồng 4 ngày balanced (10 người)",
        profile: { days: 4, startDate: "2026-12-25", budgetVnd: 400000000, provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["solo"], headcount: 10, interests: ["nature", "culture"], pace: "balanced" }
    },
    {
        name: "Case 4: Quảng Ninh 3 ngày packed (Friends)",
        profile: { days: 3, startDate: "2026-12-25", budgetVnd: 25000000, provinceIds: ["quang_ninh"], groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture", "food"], pace: "packed" }
    },
    {
        name: "Case 5: Lâm Đồng 7 ngày packed (Couple)",
        profile: { days: 7, startDate: "2026-12-25", budgetVnd: 50000000, provinceIds: ["lam_dong"], groupTypes: ["couple"], headcount: 2, interests: ["nature", "culture", "photography"], pace: "packed" }
    },
    {
        name: "Case 6: Thái Nguyên 2 ngày relaxed bắt đầu Thứ 2",
        profile: { days: 2, startDate: "2026-12-28", budgetVnd: 10000000, provinceIds: ["thai_nguyen"], groupTypes: ["solo"], headcount: 1, interests: ["culture", "nature"], pace: "relaxed" }
    },
    {
        name: "Case 7: Bắc Ninh 2 ngày balanced bắt đầu Thứ 2 (Culture)",
        profile: { days: 2, startDate: "2026-12-28", budgetVnd: 10000000, provinceIds: ["bac_ninh"], groupTypes: ["solo"], headcount: 1, interests: ["culture"], pace: "balanced" }
    },
    {
        name: "Case 8: Lâm Đồng 2 ngày relaxed (children + seniors, 4 người)",
        profile: { days: 2, startDate: "2026-12-25", budgetVnd: 15000000, provinceIds: ["lam_dong"], groupTypes: ["children", "seniors"], headcount: 4, interests: ["adventure", "nature"], pace: "relaxed" }
    },
    {
        name: "Case 9: Lâm Đồng 1 ngày relaxed (sở thích lệch beach + nightlife)",
        profile: { days: 1, startDate: "2026-12-25", budgetVnd: 5000000, provinceIds: ["lam_dong"], groupTypes: ["solo"], headcount: 1, interests: ["beach", "nightlife"], pace: "relaxed" }
    },
    {
        name: "Case 10: Lâm Đồng 2 ngày relaxed (pets — chỉ có 1 quán pet-friendly)",
        profile: { days: 2, startDate: "2026-12-25", budgetVnd: 15000000, provinceIds: ["lam_dong"], groupTypes: ["pets"], headcount: 2, interests: ["nature"], pace: "relaxed" },
        options: { expectRealMainMeals: false, expectDistinctMainMeals: false }
    },
    {
        name: "Case 11: Quảng Ninh + Ninh Bình + Bắc Ninh 5 ngày balanced",
        profile: { days: 5, startDate: "2026-12-25", budgetVnd: 30000000, provinceIds: ["quang_ninh", "ninh_binh", "bac_ninh"], groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture"], pace: "balanced" }
    }
];

describe("Regression Fix #1 & #2 across 12 multi-province scenarios", () => {
    for (const tc of CASES) {
        it(tc.name, () => {
            const res = facade.plan(tc.profile);
            assertFix1And2Invariants(res, tc.profile, edges, poiById, tc.options);
        });
    }

    it("Case 12: TP.HCM 2 ngày packed ngân sách 5.000.000đ qua planWithRelaxation", () => {
        // Đổi từ Lâm Đồng 2.500.000đ: Select giờ biết tính tiền nên bộ cũ không còn cần nới lỏng.
        const profile = {
            days: 2, startDate: "2026-12-10", budgetVnd: 5000000, // Đổi từ 4.500.000đ: lịch cũ vừa ví chỉ vì chuyến dọn sang khách sạn thứ hai được tính 0 đồng.
            provinceIds: ["ho_chi_minh_city"], groupTypes: ["friends"], headcount: 4,
            interests: ["nature", "culture", "food"], pace: "packed"
        };
        const res = planWithRelaxation((p) => facade.plan(p), profile, { pois });
        expect(res.ok).toBe(true);
        expect(res.relaxations.length).toBeGreaterThan(0);
        assertFix1And2Invariants(res, profile, edges, poiById, { expectRealMainMeals: false, expectDistinctMainMeals: false });
        for (const dayFood of res.plan.food) {
            expect(new Set(dayFood.meals.map((m) => m.chosen?.id)).size).toBeGreaterThanOrEqual(2);
        }
    });
});
