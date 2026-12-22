import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { isPureCafe } from "../../src/VietNamTrip.Core/attachSections.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { primaryThemeOf } from "../../src/VietNamTrip.Core/groupBalance.js";
import { estimateInterProvinceTransfer } from "../../src/VietNamTrip.Core/interProvinceTravel.js";
import { createFullPipelineSteps } from "../../src/VietNamTrip.Core/pipelineSteps.js";
import { planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import {
    JsonContextRepository,
    JsonEdgeRepository,
    JsonPoiRepository,
    JsonProvinceRepository,
} from "../../src/VietNamTrip.Core/repository.js";
import { buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";
import { computeRecommendedBudget, formatRelaxationItem } from "../../web/plannerViews.js";
import { QUESTIONS } from "../../web/plannerQuestions.js";

const SCOPED_PROVINCES = new Set(["ho_chi_minh_city", "lam_dong", "thai_nguyen", "bac_ninh", "quang_ninh", "ninh_binh", "ha_noi"]);

function buildScopedEnv() {
    const provinces = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/provinces.json", "utf8")).filter((p) => SCOPED_PROVINCES.has(p.id));
    const pois = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/pois.json", "utf8")).filter((p) => SCOPED_PROVINCES.has(p.province_id));
    const contexts = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/context.json", "utf8")).filter((c) => SCOPED_PROVINCES.has(c.province_id));
    const poiIds = new Set(pois.map((p) => p.id));
    const rawEdges = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
    const edges = buildShortestPathEdges(rawEdges, pois);
    const facade = new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(contexts),
        edgeRepo: new JsonEdgeRepository(edges),
        steps: createFullPipelineSteps({ edges }),
    });
    return { facade, pois, poiById: new Map(pois.map((p) => [p.id, p])) };
}

const { facade, pois, poiById } = buildScopedEnv();

describe("Regression Fix #5 — Di chuyển liên tỉnh (W5.1–W5.3)", () => {
    it("W5.1 Ninh Bình + Thái Nguyên phát sinh chặng đường bộ (road) và lùi giờ xuất phát ngày đổi tỉnh", () => {
        const res = facade.plan({
            days: 4, startDate: "2026-12-25", budgetVnd: 100000000,
            provinceIds: ["ninh_binh", "thai_nguyen"], groupTypes: ["solo"],
            headcount: 1, interests: ["nature", "culture"], pace: "balanced"
        });
        expect(res.ok).toBe(true);
        const transfers = res.plan.transport.map((t, idx) => ({ idx, tr: t.interProvinceTransfer })).filter((x) => x.tr);
        expect(transfers.length).toBeGreaterThanOrEqual(1);
        const { idx, tr } = transfers[0];
        expect(tr.mode).toBe("road");
        expect(tr.minutes).toBeGreaterThanOrEqual(60);
        expect(tr.costVnd).toBeGreaterThan(0);
        expect(res.plan.transport[idx].segments[0].isInterProvince).toBe(true);
        if (res.scheduledDays[idx].length > 0) {
            expect(res.scheduledDays[idx][0].arriveMinutes).toBeGreaterThanOrEqual(tr.arriveMinutes);
        }
    });

    it("W5.2 Bắc Ninh + Lâm Đồng (10 người) dùng chặng bay (flight) > 500 km và nhân đủ 3 xe", () => {
        const res = facade.plan({
            days: 4, startDate: "2026-12-25", budgetVnd: 400000000,
            provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"],
            headcount: 10, interests: ["nature", "culture"], pace: "balanced"
        });
        expect(res.ok).toBe(true);
        const transferDay = res.plan.transport.find((t) => t.interProvinceTransfer);
        expect(transferDay).toBeDefined();
        expect(transferDay.interProvinceTransfer.mode).toBe("flight");
        expect(transferDay.interProvinceTransfer.km).toBeGreaterThan(500);
        expect(transferDay.interProvinceTransfer.costVnd).toBeGreaterThanOrEqual(1500000);
        const dayIdx = transferDay.day - 1;
        expect(res.plan.budget.perDay[dayIdx].transportVnd).toBe(transferDay.totalCostVnd * 3);
    });

    it("W5.3 Chuỗi 3 tỉnh miền Bắc (Quảng Ninh + Ninh Bình + Bắc Ninh) phát sinh đủ 2 chặng chuyển tỉnh", () => {
        const res = facade.plan({
            days: 5, startDate: "2026-12-25", budgetVnd: 30000000,
            provinceIds: ["quang_ninh", "ninh_binh", "bac_ninh"], groupTypes: ["friends"],
            headcount: 2, interests: ["nature", "culture"], pace: "balanced"
        });
        expect(res.ok).toBe(true);
        const transfers = res.plan.transport.filter((t) => t.interProvinceTransfer);
        expect(transfers).toHaveLength(2);
        for (const t of transfers) {
            expect(t.interProvinceTransfer.fromProvinceId).not.toBe(t.interProvinceTransfer.toProvinceId);
            expect(t.totalCostVnd).toBeGreaterThanOrEqual(t.interProvinceTransfer.costVnd);
        }
        expect(estimateInterProvinceTransfer({ id: "a", province_id: "p1", lat: 20, lon: 105 }, { id: "b", province_id: "p1", lat: 21, lon: 106 })).toBeNull();
    });
});

describe("Regression Fix #6 — Phân cụm Group cân bằng & đa dạng loại hình (W6.1–W6.3)", () => {
    it("W6.1 Bắc Ninh + Lâm Đồng tách sạch ngày theo từng tỉnh, không trộn 2 tỉnh vào cùng 1 ngày", () => {
        const res = facade.plan({
            days: 4, startDate: "2026-12-25", budgetVnd: 400000000,
            provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"],
            headcount: 10, interests: ["nature", "culture"], pace: "balanced"
        });
        expect(res.ok).toBe(true);
        for (const dayPois of res.days) {
            const provs = new Set(dayPois.map((p) => p.province_id));
            expect(provs.size).toBeLessThanOrEqual(1);
            expect(dayPois.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("W6.2 Quảng Ninh 3 ngày cân đối và giảm dồn điểm cùng chủ đề vào 1 ngày", () => {
        const res = facade.plan({
            days: 3, startDate: "2026-12-25", budgetVnd: 25000000,
            provinceIds: ["quang_ninh"], groupTypes: ["friends"],
            headcount: 2, interests: ["nature", "culture"], pace: "balanced"
        });
        expect(res.ok).toBe(true);
        // Đo bản nháp, tức là đúng thứ Group chia ra; buổi tối là suất riêng nên không nằm trong `stops`.
        const counts = res.trace.draft.days.map((d) => d.stops.length);
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
        expect(primaryThemeOf({ tags: ["pagoda", "culture"] })).toBe("spiritual");
        expect(primaryThemeOf({ tags: ["museum", "history"] })).toBe("museum");
    });

    it("W6.3 Lâm Đồng 7 ngày packed phân bổ đều qua các ngày (độ lệch tối đa <= 1)", () => {
        const res = facade.plan({
            days: 7, startDate: "2026-12-25", budgetVnd: 50000000,
            provinceIds: ["lam_dong"], groupTypes: ["couple"],
            headcount: 2, interests: ["nature", "culture", "photography"], pace: "packed"
        });
        expect(res.ok).toBe(true);
        const counts = res.days.map((d) => d.length);
        expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    });
});

describe("Regression Fix #7 — Dữ liệu UI budgetAdvice, relaxations & biểu mẫu planner.js (W7.1–W7.3)", () => {
    it("W7.1 & W7.2 Format thông điệp nới lỏng và trả budgetAdvice / relaxations đúng hợp đồng UI", () => {
        expect(formatRelaxationItem({ rule: "pace", from: "packed", to: "balanced" })).toContain("packed → balanced");
        expect(formatRelaxationItem({ rule: "dietary", from: ["halal"], to: [] })).toContain("halal");

        const failRes = planWithRelaxation((p) => facade.plan(p), {
            days: 3, startDate: "2026-12-10", budgetVnd: 1000000,
            provinceIds: ["ha_noi"], groupTypes: ["friends"], headcount: 2,
            interests: ["nature", "culture", "food"], pace: "packed"
        }, { pois });
        expect(failRes.ok).toBe(false);
        expect(failRes.budgetAdvice.minBudgetVnd).toBeGreaterThan(1000000);
        expect(failRes.budgetAdvice.suggestedDays).toBe(1);

        const relaxedRes = planWithRelaxation((p) => facade.plan(p), {
            // Đổi từ Lâm Đồng 2.500.000đ: bộ đó giờ lập được ngay lần đầu, không còn gì để nới.
            // Đổi từ 4.500.000đ: lịch cũ vừa ví chỉ vì chuyến dọn sang khách sạn thứ hai được tính 0 đồng.
            days: 2, startDate: "2026-12-10", budgetVnd: 4750000,
            provinceIds: ["ho_chi_minh_city"], groupTypes: ["friends"], headcount: 4,
            interests: ["nature", "culture", "food"], pace: "packed"
        }, { pois });
        expect(relaxedRes.ok).toBe(true);
        expect(relaxedRes.relaxations.some((r) => r.rule === "pace")).toBe(true);
    });

    it("W7.3 web/planner.js (biểu mẫu duy nhất) dùng plannerViews.js và hỗ trợ Q7 lodgingNightsMode", () => {
        const form = fs.readFileSync("web/planner.js", "utf8");
        const questionsJs = fs.readFileSync("web/plannerQuestions.js", "utf8");
        expect(form).toMatch(/import \{[^}]*renderScreen, renderFailureAdvice[^}]*\} from "\.\/plannerViews\.js"/);
        expect(form).toContain("lodgingNightsMode");
        expect(form).not.toContain("Kết quả pipeline (Filter → Score → Select)");
        expect(questionsJs).toContain('profile_field: "lodgingNightsMode"');
        expect(questionsJs).toContain('type: "single_select"');
        expect(QUESTIONS.map((q) => q.step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(computeRecommendedBudget(2220000, 500000)).toBe(3400000);
        expect(computeRecommendedBudget(2220000, 3400000)).toBeGreaterThan(3400000);
    });
});

describe("Regression Fix #8 — Sạn tag dữ liệu & trùng thực thể POI (W8.1–W8.3)", () => {
    it("W8.1 Lâm Đồng With pets chọn được nhà hàng thật đa dạng cho bữa chính (không lặp 1 quán cà phê)", () => {
        const res = facade.plan({
            days: 2, startDate: "2026-12-25", budgetVnd: 15000000,
            provinceIds: ["lam_dong"], groupTypes: ["pets"], headcount: 2,
            interests: ["nature"], pace: "relaxed"
        });
        expect(res.ok).toBe(true);
        const mainMealIds = new Set();
        for (const dayFood of res.plan.food) {
            for (const meal of dayFood.meals) {
                if (meal.meal === "lunch" || meal.meal === "dinner") {
                    expect(isPureCafe(poiById.get(meal.chosen.id))).toBe(false);
                    mainMealIds.add(meal.chosen.id);
                }
            }
        }
        expect(mainMealIds.size).toBeGreaterThanOrEqual(2);
    });

    it("W8.2 Lâm Đồng With children + With seniors không đưa Langbiang hay Thác Datanla vào lịch trình", () => {
        const res = facade.plan({
            days: 2, startDate: "2026-12-25", budgetVnd: 15000000,
            provinceIds: ["lam_dong"], groupTypes: ["children", "seniors"], headcount: 4,
            interests: ["adventure", "nature"], pace: "relaxed"
        });
        expect(res.ok).toBe(true);
        const allStopIds = new Set(res.plan.activities.flatMap((d) => d.stops.map((s) => s.poiId)));
        expect(allStopIds.has("langbiang")).toBe(false);
        expect(allStopIds.has("thac_datanla")).toBe(false);
        expect(allStopIds.size).toBeGreaterThanOrEqual(2);
    });

    it("W8.3 Dữ liệu Ninh Bình & Thái Nguyên không còn bản ghi trùng thực thể lying_dragon_mountain / mo_da_nui_voi", () => {
        expect(poiById.has("hang_mua")).toBe(true);
        expect(poiById.has("lying_dragon_mountain")).toBe(false);
        expect(poiById.has("nui_voi")).toBe(true);
        expect(poiById.has("mo_da_nui_voi")).toBe(false);
    });
});
