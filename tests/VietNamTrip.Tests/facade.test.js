import { describe, it, expect, afterEach } from "vitest";
import { setLogLevel, setLogSink } from "../../src/VietNamTrip.Core/logger.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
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
            makePoi({ id: "avoid_me", name: "Điểm né", mustAvoidTest: true })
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
        expect(result.validPois.map((p) => p.id)).toEqual(["thac_datanla", "dinh_bao_dai"]);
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
        expect(result.selected).toEqual([]);
    });

    it("hỗ trợ addStep để nối thêm bước mới và dừng khi bước sau báo lỗi", () => {
        const pois = [makePoi({ id: "p1" })];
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

    it("chạy được trên dữ liệu thật của đủ 7 tỉnh demo và truyền edges vào context", () => {
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
        const questionnaire = JSON.parse(
            fs.readFileSync(path.join(root, "data", "questionnaire.json"), "utf8")
        );

        let receivedEdgesCount = 0;
        const facade = new TripPlannerFacade().addStep({
            run(ctx) {
                receivedEdgesCount = Array.isArray(ctx.edges) ? ctx.edges.length : 0;
                return ctx;
            }
        });

        const demoProvinces = [
            "lam_dong",
            "thai_nguyen",
            "bac_ninh",
            "quang_ninh",
            "ninh_binh",
            "ho_chi_minh_city",
            "can_tho"
        ];

        for (const provinceId of demoProvinces) {
            const profile = buildDefaultProfile(questionnaire, { provinceIds: [provinceId] });
            const result = facade.plan(profile);
            expect(result.ok).toBe(true);
            expect(result.selected.length).toBeGreaterThan(0);
            expect(receivedEdgesCount).toBeGreaterThan(0);
        }
    });
});

describe("TripPlannerFacade – log thời gian từng bước", () => {
    afterEach(() => {
        setLogSink();
        setLogLevel("silent");
    });

    function captureFacadeLogs() {
        const records = [];
        setLogLevel("info");
        setLogSink((r) => records.push(r));
        return records.filter.bind(records);
    }

    it("phát đúng 8 pipeline.step_done + 1 pipeline.done cho profile hợp lệ", () => {
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
        const questionnaire = JSON.parse(
            fs.readFileSync(path.join(root, "data", "questionnaire.json"), "utf8")
        );
        const logsWhere = captureFacadeLogs();
        const result = new TripPlannerFacade().plan(
            buildDefaultProfile(questionnaire, { provinceIds: ["lam_dong"] })
        );
        expect(result.ok).toBe(true);

        const steps = logsWhere((r) => r.event === "pipeline.step_done");
        expect(steps.map((r) => r.data.step)).toEqual([
            "FilterStep", "ScoreStep", "KnapsackSelector", "GroupStep",
            "OrderStep", "ScheduleStep", "AttachStep", "ValidateStep"
        ]);
        for (const r of steps) {
            expect(r.scope).toBe("facade");
            expect(typeof r.data.ms).toBe("number");
        }
        expect(steps[0].data.counts).toEqual({ validPois: result.validPois.length, rejected: result.rejected.length });
        expect(steps[7].data.counts.stops).toBeGreaterThan(0);

        const done = logsWhere((r) => r.event === "pipeline.done");
        expect(done).toHaveLength(1);
        expect(done[0].data).toMatchObject({ ok: true });
        expect(typeof done[0].data.totalMs).toBe("number");
        expect(logsWhere((r) => r.event === "pipeline.stopped")).toEqual([]);
    });

    it("log warn pipeline.stopped và pipeline.done có failedAt khi dừng sớm", () => {
        const logsWhere = captureFacadeLogs();
        const facade = makeFacade({ pois: [makePoi({ id: "closed_poi", opening_hours: { mon: "closed" } })] });
        const result = facade.plan(makeProfile());
        expect(result.ok).toBe(false);

        const stopped = logsWhere((r) => r.event === "pipeline.stopped");
        expect(stopped).toHaveLength(1);
        expect(stopped[0]).toMatchObject({ level: "warn", data: { step: "FilterStep", error: "NO_FEASIBLE_SET" } });
        const done = logsWhere((r) => r.event === "pipeline.done");
        expect(done).toHaveLength(1);
        expect(done[0].data).toMatchObject({ ok: false, failedAt: "FilterStep" });
    });
});
