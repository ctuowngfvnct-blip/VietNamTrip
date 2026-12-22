import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { frozenRepositories } from "../fixtures/frozen.js";
import { createFullPipelineSteps } from "../../src/VietNamTrip.Core/pipelineSteps.js";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";
import {
    JsonProvinceRepository,
    JsonPoiRepository,
    JsonContextRepository
} from "../../src/VietNamTrip.Core/repository.js";

const DAILY_HOURS = Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "07:00-18:00"])
);

function makePoi(overrides) {
    return {
        id: "poi_default",
        name: "Default POI",
        province_id: "lam_dong",
        type: "attraction",
        lat: 11.94,
        lon: 108.44,
        opening_hours: DAILY_HOURS,
        visit_minutes: { short: 90, long: 150 },
        price_vnd: 100000,
        tags: ["nature", "outdoor"],
        difficulty: "easy",
        popularity: 0.8,
        last_verified: "2026-10-18",
        ...overrides
    };
}

// Mỗi bữa phải có quán (mã MEAL_MISSING), nên bộ dữ liệu giả nào muốn ra lịch đều cần ít nhất một quán.
const EATERY = makePoi({
    id: "quan_com", name: "Quán cơm", type: "restaurant", visit_minutes: undefined, difficulty: null, price_vnd: 30000,
    opening_hours: Object.fromEntries(Object.keys(DAILY_HOURS).map((d) => [d, "06:00-22:00"]))
});

function makeProfile(overrides = {}) {
    return {
        days: 1,
        startDate: "2026-12-07",
        budgetVnd: 2000000,
        provinceIds: ["lam_dong"],
        interests: ["nature", "culture"],
        groupTypes: ["friends"],
        headcount: 2,
        pace: "relaxed",
        mustVisit: [],
        mustAvoid: [],
        accessibility: ["none"],
        landmarks: "few",
        wishlist: [],
        ...overrides
    };
}

function makeFacade({ provinces = [], pois = [], contexts = [], steps } = {}) {
    return new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(contexts),
        ...(steps ? { steps } : {})
    });
}

describe("TripPlannerFacade", () => {
    it("chạy trọn chuỗi Filter -> Score -> Select và trả kết quả hợp lệ", () => {
        const pois = [
            makePoi({ id: "thac_datanla", name: "Thác Datanla", tags: ["nature", "outdoor"], popularity: 0.9 }),
            makePoi({ id: "dinh_bao_dai", name: "Dinh Bảo Đại", tags: ["culture", "indoor"], popularity: 0.7 }),
            makePoi({ id: "other_province", province_id: "ninh_binh", name: "Tràng An" }),
            makePoi({ id: "avoid_me", name: "Điểm né", mustAvoidTest: true }),
            EATERY
        ];
        const contexts = [
            {
                province_id: "lam_dong",
                month: 12,
                avg_temp_c: 18,
                rain_mm: 20,
                season: "dry",
                storm_flood_risk: "low",
                crowd_level: "normal",
                price_level: "normal"
            }
        ];

        const facade = makeFacade({ pois, contexts });
        const result = facade.plan(makeProfile({ mustAvoid: ["avoid_me"] }));

        expect(result.ok).toBe(true);
        expect(result.validPois.map((p) => p.id)).toEqual(["thac_datanla", "dinh_bao_dai", "quan_com"]);
        expect(result.rejected.map((r) => r.poiId)).toEqual(["avoid_me"]);
        expect(result.scores.get("thac_datanla")).toBeGreaterThan(0);
        expect(result.selected.map((p) => p.id)).toEqual(["thac_datanla", "dinh_bao_dai"]);
        expect(result.selectionMeta.usedMinutes).toBe(180);
    });

    it("dừng chuỗi và trả NO_FEASIBLE_SET khi Filter loại hết POI", () => {
        let scoreCalled = false;
        const spyStep = {
            run(ctx) {
                scoreCalled = true;
                return ctx;
            }
        };

        const pois = [
            makePoi({ id: "closed_poi", opening_hours: { mon: "closed" } })
        ];
        const facade = makeFacade({ pois });
        // Chèn spy vào vị trí sau Filter bằng cách bọc steps mặc định
        const defaultSteps = facade.steps;
        facade.steps = [defaultSteps[0], spyStep, defaultSteps[1], defaultSteps[2]];

        const result = facade.plan(makeProfile({ mustVisit: ["closed_poi"] }));

        expect(result.ok).toBe(false);
        expect(result.error).toBe("NO_FEASIBLE_SET");
        expect(result.failedAt).toBe("FilterStep");
        expect(scoreCalled).toBe(false);
        expect(result.warnings.some((w) => w.code === "MUST_VISIT_DROPPED")).toBe(true);
    });

    it("dừng chuỗi và trả NO_FEASIBLE_SET khi Select không chọn được POI nào", () => {
        // Chỉ có nhà hàng (không thuộc attraction/experience) nên qua Filter nhưng Select ra rỗng
        const pois = [
            makePoi({ id: "quan_an", type: "restaurant", visit_minutes: undefined, difficulty: null })
        ];
        const facade = makeFacade({ pois });
        const result = facade.plan(makeProfile());

        expect(result.ok).toBe(false);
        expect(result.error).toBe("NO_FEASIBLE_SET");
        expect(result.failedAt).toBe("KnapsackSelector");
        expect(result.validPois).toHaveLength(1);
        expect(result.selected).toBeUndefined(); // D2 / BR 8.3.1: thất bại thì không trả selected
    });

    it("hỗ trợ addStep để nối thêm bước mới và dừng khi bước sau báo lỗi", () => {
        const pois = [makePoi({ id: "p1" }), EATERY];
        const facade = makeFacade({ pois });

        let afterValidateCalled = false;
        facade
            .addStep({
                run(ctx) {
                    return { ...ctx, error: "BUDGET_EXCEEDED", errorReason: "Vượt ngân sách" };
                }
            })
            .addStep({
                run(ctx) {
                    afterValidateCalled = true;
                    return ctx;
                }
            });

        const result = facade.plan(makeProfile());

        expect(result.ok).toBe(false);
        expect(result.error).toBe("BUDGET_EXCEEDED");
        expect(result.reason).toBe("Vượt ngân sách");
        expect(afterValidateCalled).toBe(false);
    });

    it("báo lỗi TypeError khi profile thiếu hoặc addStep nhận bước không hợp lệ", () => {
        const facade = makeFacade({});
        expect(() => facade.plan(null)).toThrow(TypeError);
        expect(() => facade.addStep({})).toThrow(TypeError);
    });

    it("chạy được trên dữ liệu thật của đủ 34 tỉnh và truyền edges vào context", () => {
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
        const questionnaire = JSON.parse(
            fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "questionnaire.json"), "utf8")
        );
        const provinces = JSON.parse(
            fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "provinces.json"), "utf8")
        );

        let receivedEdgesCount = 0;
        const facade = new TripPlannerFacade(frozenRepositories()).addStep({
            run(ctx) {
                receivedEdgesCount = Array.isArray(ctx.edges) ? ctx.edges.length : 0;
                return ctx;
            }
        });

        expect(provinces).toHaveLength(34);
        for (const province of provinces) {
            const profile = buildDefaultProfile(questionnaire, { provinceIds: [province.id] });
            const result = facade.plan(profile);
            if (province.id === "lai_chau") {
                // Dữ liệu chưa có chỗ ngủ nào ở Lai Châu: nói thẳng là không lập được, thay vì trả lịch không giường.
                expect(result.ok).toBe(false);
                expect(result.error).toBe("NO_FEASIBLE_SET");
                expect(result.validation.violations.map((v) => v.code)).toContain("NIGHT_WITHOUT_LODGING");
                continue;
            }
            expect(result.ok, `Tỉnh ${province.id} thất bại: ${result.error}`).toBe(true);
            expect(result.selected.length).toBeGreaterThan(0);
            expect(receivedEdgesCount).toBeGreaterThan(0);
        }
    });

    it("bất biến pipeline giữ vững với 20 bộ TripProfile sinh ngẫu nhiên (không dùng bộ default cố định)", () => {
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
        const provinces = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "provinces.json"), "utf8"));
        const edges = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "edges.json"), "utf8"));
        const questionnaire = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "questionnaire.json"), "utf8"));

        const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
        let state = seed;
        const rand = () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const pick = (arr) => arr[Math.floor(rand() * arr.length)];
        const pickMany = (arr, min, max) => {
            const count = min + Math.floor(rand() * (max - min + 1));
            const copy = [...arr];
            const out = [];
            while (out.length < count && copy.length > 0) {
                out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
            }
            return out;
        };

        const q4Opts = questionnaire.find((q) => q.id === "Q4").options.map((o) => o.id ?? o.value ?? o);
        const q5Opts = questionnaire.find((q) => q.id === "Q5").options.map((o) => o.id ?? o.value ?? o);
        const q6Opts = questionnaire.find((q) => q.id === "Q6").options.map((o) => o.id ?? o.value ?? o);
        const provinceIdsPool = provinces.map((p) => p.id);

        const facade = new TripPlannerFacade({ steps: createFullPipelineSteps({ edges }) });
        let okCount = 0;

        for (let i = 0; i < 20; i++) {
            const month = String(1 + Math.floor(rand() * 12)).padStart(2, "0");
            const day = String(1 + Math.floor(rand() * 28)).padStart(2, "0");
            const profile = {
                days: 1 + Math.floor(rand() * 5),
                startDate: `2026-${month}-${day}`,
                budgetVnd: (3 + Math.floor(rand() * 18)) * 1000000,
                provinceIds: pickMany(provinceIdsPool, 1, 2),
                groupTypes: [pick(q4Opts)],
                headcount: 1 + Math.floor(rand() * 4),
                interests: pickMany(q5Opts, 1, 3),
                pace: pick(q6Opts),
                mustVisit: [],
                mustAvoid: [],
                accessibility: ["none"],
                landmarks: pick(["yes", "few", "no"]),
                wishlist: []
            };

            const result = facade.plan(profile);
            if (result.ok) {
                okCount++;
                expect(result.selected.length, `seed=${seed} case=${i}`).toBeGreaterThan(0);
                expect(result.selected.every((p) => profile.provinceIds.includes(p.province_id)), `seed=${seed}`).toBe(true);
                expect(result.plan.budget.withinBudget, `seed=${seed} case=${i}`).toBe(true);
                expect(Object.keys(result.plan).sort()).toEqual([
                    "activities", "backup", "budget", "context", "food",
                    "healthcare", "lodging", "practicalGuide", "route", "souvenirs", "transport"
                ]);
            } else {
                expect(["NO_FEASIBLE_SET", "BUDGET_EXCEEDED", "VALIDATION_FAILED"], `seed=${seed} case=${i}`).toContain(result.error);
            }
        }

        expect(okCount, `seed=${seed}`).toBeGreaterThan(0);
    });
});
