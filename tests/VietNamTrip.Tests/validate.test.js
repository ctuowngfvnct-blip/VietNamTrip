import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { createFullPipelineSteps } from "../../src/VietNamTrip.Core/pipelineSteps.js";
import { ValidateStep, collectPlanViolations } from "../../src/VietNamTrip.Core/validate.js";
import { scheduleDays } from "../../src/VietNamTrip.Core/schedule.js";
import { buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";
import {
    JsonProvinceRepository,
    JsonPoiRepository,
    JsonContextRepository,
    JsonEdgeRepository
} from "../../src/VietNamTrip.Core/repository.js";

const DAILY = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "07:00-21:00"]));

function makeTestPoi(overrides) {
    return {
        id: "p1", name: "POI", province_id: "lam_dong", type: "attraction",
        lat: 11.94, lon: 108.44, opening_hours: DAILY, visit_minutes: { short: 60, long: 120 },
        price_vnd: 100000, tags: ["nature", "outdoor"], difficulty: "easy",
        popularity: 0.7, last_verified: "2026-11-22", ...overrides
    };
}

// Mỗi bữa phải có quán (MEAL_MISSING), nên bộ dữ liệu giả cần một quán mở cả ngày.
const eatery = makeTestPoi({
    id: "quan", type: "restaurant", price_vnd: 20000, visit_minutes: undefined, difficulty: null,
    opening_hours: Object.fromEntries(Object.keys(DAILY).map((d) => [d, "06:00-22:00"]))
});

describe("ValidateStep (Step 8: Validate)", () => {
    it("prunes lowest-scoring paid POI when total cost exceeds budget", () => {
        const cheap = makeTestPoi({ id: "cheap", price_vnd: 100000 });
        const pricey = makeTestPoi({ id: "pricey", price_vnd: 800000, tags: ["shopping"] });
        const hotel = makeTestPoi({ id: "h", type: "lodging", price_vnd: 500000, visit_minutes: undefined, difficulty: null });
        const pois = [cheap, pricey, hotel, eatery];
        const facade = new TripPlannerFacade({
            provinceRepo: new JsonProvinceRepository([]),
            poiRepo: new JsonPoiRepository(pois),
            contextRepo: new JsonContextRepository([]),
            steps: createFullPipelineSteps()
        });

        const res = facade.plan({
            days: 1, startDate: "2026-12-07", budgetVnd: 700000,
            provinceIds: ["lam_dong"], interests: ["nature"], groupTypes: ["friends"], headcount: 1, pace: "balanced"
        });

        expect(res.ok).toBe(true);
        expect(res.plan.budget.withinBudget).toBe(true);
        expect(res.plan.activities[0].stops.map((s) => s.poiId)).toEqual(["cheap"]);
    });

    it("fails and blocks invalid plan when lodging + pinned exceed budget", () => {
        const priceyPinned = makeTestPoi({ id: "pin", price_vnd: 2000000 });
        const hotel = makeTestPoi({ id: "h", type: "lodging", price_vnd: 1500000, visit_minutes: undefined, difficulty: null });
        const facade = new TripPlannerFacade({
            provinceRepo: new JsonProvinceRepository([]),
            poiRepo: new JsonPoiRepository([priceyPinned, hotel, eatery]),
            contextRepo: new JsonContextRepository([]),
            steps: createFullPipelineSteps()
        });

        const res = facade.plan({
            days: 1, startDate: "2026-12-07", budgetVnd: 1000000,
            provinceIds: ["lam_dong"], interests: ["nature"], groupTypes: ["friends"], headcount: 1, mustVisit: ["pin"]
        });

        expect(res.ok).toBe(false);
        expect(res.error).toBe("BUDGET_EXCEEDED");
        expect(res.failedAt).toBe("ValidateStep");
    });

    it("detects missing plan sections in collectPlanViolations", () => {
        const violations = collectPlanViolations({ route: [] }, [], { days: [] }, { pace: "balanced", budgetVnd: 1000 });
        expect(violations.some((v) => v.code === "MISSING_PLAN_SECTION")).toBe(true);
        expect(() => new ValidateStep()).not.toThrow();
    });

    it("executes all 8 steps end-to-end on real Lam Dong & Ninh Binh data", () => {
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const facade = new TripPlannerFacade({ steps: createFullPipelineSteps({ edges }) });

        const lamDong = facade.plan({
            days: 2, startDate: "2026-12-10", budgetVnd: 5000000,
            provinceIds: ["lam_dong"], interests: ["nature", "photography"],
            groupTypes: ["friends"], headcount: 2, pace: "balanced"
        });
        expect(lamDong.ok).toBe(true);
        expect(lamDong.plan.route).toHaveLength(2);
        expect(lamDong.plan.budget.withinBudget).toBe(true);

        const ninhBinh = facade.plan({
            days: 2, startDate: "2026-12-10", budgetVnd: 8000000,
            provinceIds: ["ninh_binh"], interests: ["nature", "culture"],
            groupTypes: ["family"], headcount: 2, pace: "balanced"
        });
        expect(ninhBinh.ok).toBe(true);
        expect(ninhBinh.plan.backup.items.length).toBeGreaterThan(0);

        const multi = facade.plan({
            days: 3, startDate: "2026-12-10", budgetVnd: 12000000,
            provinceIds: ["quang_ninh", "ninh_binh"], interests: ["nature", "culture"],
            groupTypes: ["friends"], headcount: 2, pace: "balanced"
        });
        expect(multi.ok).toBe(true);
        expect(multi.plan.route.every((r) => r.stopIds.length > 0)).toBe(true);
        expect(multi.plan.budget.withinBudget).toBe(true);
    });

    it("enforces poisPerDay[1] and effectiveMaxActiveMinutes (bufferRatio) on real data", () => {
        const target = new Set(["ninh_binh", "lam_dong"]);
        const provinces = JSON.parse(fs.readFileSync("data/provinces.json", "utf8")).filter((p) => target.has(p.id));
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8")).filter((p) => target.has(p.province_id));
        const contexts = JSON.parse(fs.readFileSync("data/context.json", "utf8")).filter((c) => target.has(c.province_id));
        const poiIds = new Set(pois.map((p) => p.id));
        const rawEdges = JSON.parse(fs.readFileSync("data/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
        const edges = buildShortestPathEdges(rawEdges, pois);
        const facade = new TripPlannerFacade({
            provinceRepo: new JsonProvinceRepository(provinces),
            poiRepo: new JsonPoiRepository(pois),
            contextRepo: new JsonContextRepository(contexts),
            edgeRepo: new JsonEdgeRepository(edges),
            steps: createFullPipelineSteps({ edges })
        });

        const nbProfile = {
            days: 3, startDate: "2027-02-12", budgetVnd: 15000000,
            provinceIds: ["ninh_binh"], interests: ["nature", "culture"],
            groupTypes: ["solo"], headcount: 1, pace: "relaxed"
        };
        const ninhBinhRelaxed = facade.plan(nbProfile);
        expect(ninhBinhRelaxed.ok).toBe(true);
        expect(ninhBinhRelaxed.plan.activities.every((d) => d.stops.filter((s) => !s.evening).length <= 3)).toBe(true);
        const nbMeta = scheduleDays(ninhBinhRelaxed.orderedDays, nbProfile, edges).meta;
        expect(nbMeta.days.every((d) => d.totalSpanMinutes <= d.effectiveMaxActiveMinutes)).toBe(true);

        const ldProfile = {
            days: 2, startDate: "2026-12-25", budgetVnd: 15000000,
            provinceIds: ["lam_dong"], interests: ["nature", "culture"],
            groupTypes: ["solo"], headcount: 1, pace: "balanced"
        };
        const lamDongBalanced = facade.plan(ldProfile);
        expect(lamDongBalanced.ok).toBe(true);
        expect(lamDongBalanced.plan.activities.every((d) => d.stops.filter((s) => !s.evening).length <= 4)).toBe(true);
        const ldMeta = scheduleDays(lamDongBalanced.orderedDays, ldProfile, edges).meta;
        expect(ldMeta.days.every((d) => d.totalSpanMinutes <= d.effectiveMaxActiveMinutes)).toBe(true);
    });

    it("clears stale draft schedule/travel warnings after repair while keeping Filter warnings", () => {
        const target = new Set(["ninh_binh", "lam_dong"]);
        const provinces = JSON.parse(fs.readFileSync("data/provinces.json", "utf8")).filter((p) => target.has(p.id));
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8")).filter((p) => target.has(p.province_id));
        const contexts = JSON.parse(fs.readFileSync("data/context.json", "utf8")).filter((c) => target.has(c.province_id));
        const poiIds = new Set(pois.map((p) => p.id));
        const rawEdges = JSON.parse(fs.readFileSync("data/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
        const edges = buildShortestPathEdges(rawEdges, pois);
        const facade = new TripPlannerFacade({
            provinceRepo: new JsonProvinceRepository(provinces),
            poiRepo: new JsonPoiRepository(pois),
            contextRepo: new JsonContextRepository(contexts),
            edgeRepo: new JsonEdgeRepository(edges),
            steps: createFullPipelineSteps({ edges })
        });

        const nb = facade.plan({
            days: 3, startDate: "2027-02-12", budgetVnd: 15000000,
            provinceIds: ["ninh_binh"], interests: ["nature", "culture"],
            groupTypes: ["solo"], headcount: 1, pace: "relaxed", mustVisit: ["missing_poi_id"]
        });
        expect(nb.ok).toBe(true);
        const phantomCodes = new Set(["DAY_ACTIVE_TIME_EXCEEDED", "STOP_CLOSED_VIOLATION", "DAY_TRAVEL_EXCEEDED"]);
        expect(nb.warnings.some((w) => phantomCodes.has(w.code))).toBe(false);
        expect(nb.warnings.some((w) => w.code === "MUST_VISIT_NOT_FOUND")).toBe(true);

        const ld = facade.plan({
            days: 2, startDate: "2026-12-25", budgetVnd: 15000000,
            provinceIds: ["lam_dong"], interests: ["nature", "culture"],
            groupTypes: ["solo"], headcount: 1, pace: "balanced"
        });
        expect(ld.ok).toBe(true);
        expect(ld.warnings.some((w) => phantomCodes.has(w.code))).toBe(false);
    });

    it("emits non-duplicated NO_INDOOR_BACKUP warnings matching final stops in Case 7a pets", () => {
        const target = new Set(["lam_dong"]);
        const provinces = JSON.parse(fs.readFileSync("data/provinces.json", "utf8")).filter((p) => target.has(p.id));
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8")).filter((p) => target.has(p.province_id));
        const contexts = JSON.parse(fs.readFileSync("data/context.json", "utf8")).filter((c) => target.has(c.province_id));
        const poiIds = new Set(pois.map((p) => p.id));
        const rawEdges = JSON.parse(fs.readFileSync("data/edges.json", "utf8")).filter((e) => poiIds.has(e.from) && poiIds.has(e.to));
        const edges = buildShortestPathEdges(rawEdges, pois);
        const facade = new TripPlannerFacade({
            provinceRepo: new JsonProvinceRepository(provinces),
            poiRepo: new JsonPoiRepository(pois),
            contextRepo: new JsonContextRepository(contexts),
            edgeRepo: new JsonEdgeRepository(edges),
            steps: createFullPipelineSteps({ edges })
        });

        const res = facade.plan({
            days: 2, startDate: "2026-12-25", budgetVnd: 15000000,
            provinceIds: ["lam_dong"], groupTypes: ["pets"], headcount: 2, interests: ["nature"], pace: "relaxed"
        });
        expect(res.ok).toBe(true);
        expect(res.warnings.some((w) => w.code === "DAY_ACTIVE_TIME_EXCEEDED")).toBe(false);
        const finalIds = new Set(res.days.flat().map((p) => p.id));
        const backupWarnings = res.warnings.filter((w) => w.code === "NO_INDOOR_BACKUP");
        expect(backupWarnings.every((w) => finalIds.has(w.poiId))).toBe(true);
        expect(new Set(backupWarnings.map((w) => `${w.day}|${w.poiId}`)).size).toBe(backupWarnings.length);
    });
});
