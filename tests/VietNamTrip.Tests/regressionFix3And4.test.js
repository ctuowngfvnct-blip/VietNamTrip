import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/VietNamTrip.Api/app.js";
import {
    computeHeadcountFactors,
    computeLodgingNights,
    isLodgingChargedDay,
    normalizeLodgingNightsMode,
} from "../../src/VietNamTrip.Core/budgetRules.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { createFullPipelineSteps } from "../../src/VietNamTrip.Core/pipelineSteps.js";
import { estimateMinFeasibleBudget, planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import {
    JsonContextRepository,
    JsonEdgeRepository,
    JsonPoiRepository,
    JsonProvinceRepository,
} from "../../src/VietNamTrip.Core/repository.js";
import { buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";

const SCOPED_PROVINCES = new Set(["lam_dong", "thai_nguyen", "bac_ninh", "quang_ninh", "ninh_binh", "ha_noi"]);
const GHOST_WARNING_CODES = new Set(["DAY_ACTIVE_TIME_EXCEEDED", "STOP_CLOSED_VIOLATION", "DAY_TRAVEL_EXCEEDED"]);

function buildScopedEnvironment() {
    const provinces = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/provinces.json", "utf8")).filter((p) => SCOPED_PROVINCES.has(p.id));
    const pois = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/pois.json", "utf8")).filter((p) => SCOPED_PROVINCES.has(p.province_id));
    const contexts = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/context.json", "utf8")).filter((c) => SCOPED_PROVINCES.has(c.province_id));
    const poiIds = new Set(pois.map((p) => p.id));
    const rawEdges = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
    const edges = buildShortestPathEdges(rawEdges, pois);
    const questionnaire = JSON.parse(fs.readFileSync("tests/fixtures/data-2026-12/questionnaire.json", "utf8"));

    const facade = new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(contexts),
        edgeRepo: new JsonEdgeRepository(edges),
        steps: createFullPipelineSteps({ edges }),
    });
    return { facade, pois, scopedStore: { provinces, pois, context: contexts, edges: rawEdges, questionnaire } };
}

function assertFix3Invariants(result) {
    const warns = result.warnings ?? [];
    const keys = warns.map((w) => [w.code, w.day ?? "", w.poiId ?? "", w.hospitalId ?? ""].join("|"));
    expect(new Set(keys).size).toBe(keys.length);
    if (!result.ok) return;

    expect(warns.filter((w) => GHOST_WARNING_CODES.has(w.code))).toEqual([]);
    for (const w of warns) {
        if (w.code === "NO_INDOOR_BACKUP") {
            const dayStops = new Set((result.plan.activities[(w.day ?? 1) - 1]?.stops ?? []).map((s) => s.poiId));
            expect(dayStops.has(w.poiId)).toBe(true);
        }
    }
}

function assertFix4Invariants(result, profile, pois) {
    expect(result.ok, `${result.error ?? ""} ${result.reason ?? ""}`).toBe(true);
    const eff = result.profile ?? profile;
    const { headcount, rooms, vehicles } = computeHeadcountFactors(eff);
    const mode = normalizeLodgingNightsMode(eff);
    const expectedNights = computeLodgingNights(eff.days, eff);
    const b = result.plan.budget;

    expect(b.headcount).toBe(headcount);
    expect(b.rooms).toBe(rooms);
    expect(b.vehicles).toBe(vehicles);
    expect(b.nights).toBe(expectedNights);
    expect(b.lodgingNightsMode).toBe(mode);

    let sumDays = 0;
    for (let i = 0; i < eff.days; i++) {
        const dayBudget = b.perDay[i];
        const actUnit = (result.plan.activities[i]?.stops ?? []).reduce((s, x) => s + (x.priceVnd ?? 0), 0);
        const foodUnit = (result.plan.food[i]?.meals ?? []).reduce((s, m) => s + (m.chosen?.priceVnd ?? 0), 0);
        const transUnit = result.plan.transport[i]?.totalCostVnd ?? 0;
        const charged = isLodgingChargedDay(i, eff.days, eff);
        const lodgeEntry = result.plan.lodging[i];

        expect(dayBudget.activitiesVnd).toBe(actUnit * headcount);
        expect(dayBudget.foodVnd).toBe(foodUnit * headcount);
        expect(dayBudget.transportVnd).toBe(transUnit * vehicles);
        if (!charged || !lodgeEntry.lodging) {
            expect(lodgeEntry.lodging).toBeNull();
            expect(lodgeEntry.nightsCharged).toBe(0);
            expect(lodgeEntry.totalVnd).toBe(0);
            expect(dayBudget.lodgingVnd).toBe(0);
        } else {
            expect(lodgeEntry.rooms).toBe(rooms);
            expect(lodgeEntry.nightsCharged).toBe(1);
            expect(lodgeEntry.totalVnd).toBe((lodgeEntry.lodging.priceVnd ?? 0) * rooms);
            expect(dayBudget.lodgingVnd).toBe(lodgeEntry.totalVnd);
        }
        expect(dayBudget.totalVnd).toBe(dayBudget.activitiesVnd + dayBudget.foodVnd + dayBudget.lodgingVnd + dayBudget.transportVnd);
        sumDays += dayBudget.totalVnd;
    }
    expect(b.totalVnd).toBe(sumDays);
    expect(b.remainingVnd).toBe(b.budgetVnd - b.totalVnd);
    expect(b.withinBudget).toBe(b.totalVnd <= b.budgetVnd);
    expect(estimateMinFeasibleBudget(pois, eff).minBudgetVnd).toBeLessThanOrEqual(b.totalVnd);
}

const { facade, pois, scopedStore } = buildScopedEnvironment();
const planWithRelax = (profile) => planWithRelaxation((p) => facade.plan(p), profile, { pois });

describe("Regression Fix #3 — Clean warnings & zero duplicates", () => {
    it("3.1 Ninh Bình 3 ngày relaxed + mustVisit thiếu giữ 1 MUST_VISIT_NOT_FOUND, không ghost/trùng", () => {
        const res = facade.plan({ days: 3, startDate: "2027-02-12", budgetVnd: 15000000, provinceIds: ["ninh_binh"], groupTypes: ["solo"], headcount: 1, interests: ["nature", "culture"], pace: "relaxed", mustVisit: ["non_existent_poi_xyz"] });
        expect(res.ok).toBe(true);
        assertFix3Invariants(res);
        expect(res.warnings.filter((w) => w.code === "MUST_VISIT_NOT_FOUND")).toEqual([{ code: "MUST_VISIT_NOT_FOUND", poiId: "non_existent_poi_xyz" }]);
    });

    it("3.2 & 3.3 Đa tỉnh Ninh Bình+Thái Nguyên và Bắc Ninh+Lâm Đồng 10 người sạch warning", () => {
        for (const p of [
            { days: 4, startDate: "2026-12-25", budgetVnd: 100000000, provinceIds: ["ninh_binh", "thai_nguyen"], groupTypes: ["solo"], headcount: 1, interests: ["nature", "culture"], pace: "balanced" },
            { days: 4, startDate: "2026-12-25", budgetVnd: 400000000, provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"], headcount: 10, interests: ["nature", "culture"], pace: "balanced" },
        ]) {
            const res = facade.plan(p);
            expect(res.ok).toBe(true);
            assertFix3Invariants(res);
            // Chợ Chu (Định Hoá) cách bệnh viện gần nhất 96 phút: cảnh báo này đúng với địa hình, không phải cảnh báo ma.
            const remote = res.warnings.filter((w) => w.code === "HOSPITAL_OVER_30_MIN");
            for (const w of remote) expect(w.minutes).toBeGreaterThan(30);
            expect(res.warnings.filter((w) => !remote.includes(w))).toEqual([]);
        }
    });

    it("3.4 Lâm Đồng 2 ngày relaxed (pets) chỉ giữ NO_INDOOR_BACKUP của POI còn trong lịch", () => {
        const res = facade.plan({ days: 2, startDate: "2026-12-25", budgetVnd: 15000000, provinceIds: ["lam_dong"], groupTypes: ["pets"], headcount: 2, interests: ["nature"], pace: "relaxed" });
        expect(res.ok).toBe(true);
        assertFix3Invariants(res);
        expect(res.warnings.length).toBeGreaterThan(0);
    });

    it("3.5 planWithRelaxation Lâm Đồng 2.5M + mustVisit thiếu không rò/trùng warning từ lượt fail", () => {
        const res = planWithRelax({ days: 3, startDate: "2026-12-10", budgetVnd: 2500000, provinceIds: ["lam_dong"], groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture", "food"], pace: "packed", mustVisit: ["non_existent_poi_abc"] });
        expect(res.ok).toBe(true);
        assertFix3Invariants(res);
        expect(res.warnings.filter((w) => w.code === "MUST_VISIT_NOT_FOUND")).toHaveLength(1);
    });

    it("3.6 Quét 6 tỉnh × 3 nhịp đạt chuẩn không warning ma và không trùng lặp", () => {
        for (const provId of SCOPED_PROVINCES) {
            for (const pace of ["relaxed", "balanced", "packed"]) {
                const res = facade.plan({ days: 3, startDate: "2026-12-25", budgetVnd: 50000000, provinceIds: [provId], groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture"], pace });
                assertFix3Invariants(res);
            }
        }
    });
});

describe("Regression Fix #4 — Headcount, rooms/vehicles, lodging nights & floor", () => {
    it("4.1 & 4.2 Chuyến 1 ngày (dù ngân sách thấp hay lodgingNightsMode=n_nights) luôn tính 0 đêm phòng", () => {
        for (const profile of [
            { days: 1, startDate: "2026-12-25", budgetVnd: 500000, provinceIds: ["lam_dong"], groupTypes: ["solo"], headcount: 1, interests: ["nature", "culture"], pace: "relaxed" },
            { days: 1, startDate: "2026-12-25", budgetVnd: 5000000, provinceIds: ["ninh_binh"], groupTypes: ["couple"], headcount: 2, interests: ["nature"], pace: "balanced", lodgingNightsMode: "n_nights" },
        ]) {
            assertFix4Invariants(facade.plan(profile), profile, pois);
        }
    });

    it("4.3 Quy đổi lẻ headcount=3 (2 phòng, 1 xe) và headcount=5 (3 phòng, 2 xe) khớp từng ngày", () => {
        assertFix4Invariants(facade.plan({ days: 2, startDate: "2026-12-25", budgetVnd: 20000000, provinceIds: ["thai_nguyen"], groupTypes: ["friends"], headcount: 3, interests: ["culture"], pace: "relaxed" }), { days: 2, startDate: "2026-12-25", budgetVnd: 20000000, provinceIds: ["thai_nguyen"], headcount: 3 }, pois);
        assertFix4Invariants(facade.plan({ days: 3, startDate: "2026-12-25", budgetVnd: 50000000, provinceIds: ["quang_ninh"], groupTypes: ["friends"], headcount: 5, interests: ["nature", "culture"], pace: "balanced" }), { days: 3, startDate: "2026-12-25", budgetVnd: 50000000, provinceIds: ["quang_ninh"], headcount: 5 }, pois);
    });

    it("4.4 Nhóm 10 người 4 ngày so sánh n_minus_1 (3 đêm) vs n_nights (4 đêm)", () => {
        const base = { days: 4, startDate: "2026-12-25", budgetVnd: 400000000, provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"], headcount: 10, interests: ["nature", "culture"], pace: "balanced" };
        const resMinus1 = facade.plan({ ...base, lodgingNightsMode: "n_minus_1" });
        const resFull = facade.plan({ ...base, lodgingNightsMode: "n_nights" });
        assertFix4Invariants(resMinus1, { ...base, lodgingNightsMode: "n_minus_1" }, pois);
        assertFix4Invariants(resFull, { ...base, lodgingNightsMode: "n_nights" }, pois);
        expect(resFull.plan.budget.totalVnd - resMinus1.plan.budget.totalVnd).toBe(resFull.plan.lodging[3].lodging.priceVnd * 5);
    });

    it("4.5 & 4.6 Thiếu ngân sách cho 10 người (10M) và biên 2.5M n_nights trả budgetAdvice đồng bộ", () => {
        const res10 = planWithRelax({ days: 4, startDate: "2026-12-25", budgetVnd: 10000000, provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"], headcount: 10, interests: ["nature", "culture"], pace: "balanced" });
        expect(res10.ok).toBe(false);
        expect(res10.budgetAdvice).toMatchObject({ rooms: 5, nights: 3, headcount: 10 });
        expect(res10.budgetAdvice.minBudgetVnd).toBeGreaterThan(10000000);

        const base = { days: 3, startDate: "2026-12-10", budgetVnd: 2500000, provinceIds: ["lam_dong"], groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture", "food"], pace: "packed" };
        expect(planWithRelax({ ...base, lodgingNightsMode: "n_minus_1" }).ok).toBe(true);
        const failFull = planWithRelax({ ...base, lodgingNightsMode: "n_nights" });
        expect(failFull.ok).toBe(false);
        expect(failFull.budgetAdvice).toMatchObject({ rooms: 1, nights: 3 });
        expect(failFull.budgetAdvice.minBudgetVnd).toBeGreaterThan(2500000);
    });

    it("4.7 & 4.8 Chuẩn hóa giá trị biên và bất biến floor <= total trên 6 tỉnh × (1, 3 ngày) × (2 chế độ)", () => {
        const dirty = facade.plan({ days: 2, startDate: "2026-12-25", budgetVnd: 15000000, provinceIds: ["lam_dong"], groupTypes: ["solo"], headcount: 0, interests: ["nature"], pace: "balanced", lodgingNightsMode: "invalid" });
        expect(dirty.plan.budget).toMatchObject({ headcount: 1, rooms: 1, vehicles: 1, nights: 1, lodgingNightsMode: "n_minus_1" });

        const hn1 = facade.plan({ days: 1, startDate: "2026-12-25", budgetVnd: 80000000, provinceIds: ["ha_noi"], groupTypes: ["friends"], headcount: 3, interests: ["nature", "culture"], pace: "balanced" });
        assertFix4Invariants(hn1, { days: 1, startDate: "2026-12-25", budgetVnd: 80000000, provinceIds: ["ha_noi"], headcount: 3 }, pois);
        expect(hn1.plan.activities[0].stops.some((s) => s.poiId === "cho_dem")).toBe(false);
        expect(hn1.plan.activities[0].stops.length).toBeGreaterThanOrEqual(2);

        for (const provId of SCOPED_PROVINCES) {
            for (const mode of ["n_minus_1", "n_nights"]) {
                for (const days of [1, 3]) {
                    const p = { days, startDate: "2026-12-25", budgetVnd: 80000000, provinceIds: [provId], groupTypes: ["friends"], headcount: days === 1 ? 3 : 5, interests: ["nature", "culture"], pace: "balanced", lodgingNightsMode: mode };
                    assertFix4Invariants(facade.plan(p), p, pois);
                }
            }
        }
    });
});

describe("API POST /api/plan — Regression Lỗi #3 & #4", () => {
    let server;
    let base;
    beforeAll(() => new Promise((resolve) => {
        server = createApp(scopedStore).listen(0, () => {
            base = `http://127.0.0.1:${server.address().port}`;
            resolve();
        });
    }));
    afterAll(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));

    const postPlan = async (profile) => {
        const res = await fetch(`${base}/api/plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
        expect(res.status).toBe(200);
        return res.json();
    };

    it("API 1 & API 2: Kiểm tra đủ đêm n_nights 10 người thành công và thiếu ngân sách 10M trả budgetAdvice", async () => {
        const pOk = { days: 4, startDate: "2026-12-25", budgetVnd: 400000000, provinceIds: ["bac_ninh", "lam_dong"], groupTypes: ["friends"], headcount: 10, interests: ["nature", "culture"], pace: "balanced", lodgingNightsMode: "n_nights" };
        const okBody = await postPlan(pOk);
        assertFix3Invariants(okBody);
        assertFix4Invariants(okBody, pOk, pois);

        const failBody = await postPlan({ ...pOk, budgetVnd: 10000000, lodgingNightsMode: "n_minus_1" });
        expect(failBody.ok).toBe(false);
        expect(failBody.plan).toBeUndefined();
        expect(failBody.budgetAdvice).toMatchObject({ rooms: 5, nights: 3, headcount: 10 });
        expect(failBody.budgetAdvice.minBudgetVnd).toBeGreaterThan(10000000);
    });
});
