// Test cho đợt sửa tám bước: knapsack 2 chiều, chia ví, chia ngày, khách sạn, giờ đóng cửa, và các mã lỗi mới của Validate.
import { describe, expect, it } from "vitest";
import { buildHealthcareSection } from "../../src/VietNamTrip.Core/attachSections.js";
import { computeLodgingNights } from "../../src/VietNamTrip.Core/budgetRules.js";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { frozenRepositories } from "../fixtures/frozen.js";
import { solveKnapsack2D } from "../../src/VietNamTrip.Core/knapsackDp.js";
import { chooseLodgingForStops } from "../../src/VietNamTrip.Core/lodgingChoice.js";
import { orderDays } from "../../src/VietNamTrip.Core/order.js";
import { dayCapacity, effectiveActiveMinutes } from "../../src/VietNamTrip.Core/paceConfig.js";
import { interestMatch } from "../../src/VietNamTrip.Core/score.js";
import { loadScoreConfig } from "../../src/VietNamTrip.Core/scoreConfig.js";
import { scheduleDays } from "../../src/VietNamTrip.Core/schedule.js";
import { solveWithTimeWindows } from "../../src/VietNamTrip.Core/timeWindowRoute.js";
import { collectPlanViolations, pickPruneCandidate } from "../../src/VietNamTrip.Core/validate.js";
import { createHealth, healthCases, recordRun, summarizeHealth } from "../../web/pipelineHealth.js";

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const hours = (h) => Object.fromEntries(WEEK.map((d) => [d, h]));
const poi = (id, extra = {}) => ({
    id, name: id, province_id: "x", type: "attraction", lat: 11.9, lon: 108.4, opening_hours: hours("07:00-21:00"),
    visit_minutes: { short: 60, long: 90 }, price_vnd: 0, tags: ["nature"], popularity: 0.5, ...extra
});
const trip = (extra = {}) => ({
    startDate: "2026-12-10", days: 3, budgetVnd: 15_000_000, provinceIds: ["lam_dong"], groupTypes: ["friends"],
    headcount: 2, interests: ["nature", "culture"], pace: "balanced", ...extra
});
const facade = new TripPlannerFacade(frozenRepositories());
const cutsOf = (r) => r.validation.repairActions.filter((a) => a.action === "PRUNED_POI").length;

describe("knapsack 2 chiều", () => {
    // Ví dụ tính tay trong docs/algorithms.md
    const items = [["A", 2, 3, 0.9], ["B", 2, 1, 0.6], ["C", 1, 1, 0.5], ["D", 3, 0, 0.7]]
        .map(([id, timeCells, moneyCells, score]) => ({ poi: { id }, timeCells, moneyCells, score }));

    it.each([[4, 3], [5, 2], [5, 4], [8, 5], [3, 0], [2, 1]])("T=%i, M=%i: bằng đúng cách thử hết 2⁴ tập con", (T, M) => {
        let best = 0;
        for (let mask = 0; mask < 16; mask++) {
            const set = items.filter((_, i) => mask & (1 << i)), sum = (k) => set.reduce((s, it) => s + it[k], 0);
            if (sum("timeCells") <= T && sum("moneyCells") <= M) best = Math.max(best, sum("score"));
        }
        const ids = solveKnapsack2D(items, T, M).map((p) => p.id), set = items.filter((it) => ids.includes(it.poi.id));
        const sum = (k) => set.reduce((s, it) => s + it[k], 0);
        expect(sum("score")).toBeCloseTo(best, 9);
        expect(sum("timeCells")).toBeLessThanOrEqual(T);
        expect(sum("moneyCells")).toBeLessThanOrEqual(M);
    });

    it.each(["relaxed", "balanced", "packed"])("nhịp %s: không chọn quá số ngày x kMax", (pace) => {
        for (const days of [1, 2, 4]) {
            const r = facade.plan(trip({ pace, days, budgetVnd: 60_000_000 }));
            expect(r.ok).toBe(true);
            expect(r.selectionMeta.byProvince[0].chosen).toBeLessThanOrEqual(days * dayCapacity(pace).kMax);
        }
    });

    it("từ 2 lên 8 người, tiền vé và xe của các điểm được chọn vẫn nằm trong phong bì", () => {
        for (const headcount of [2, 4, 6, 8]) {
            const { selectionMeta: m } = facade.plan(trip({ headcount, budgetVnd: 25_000_000 }));
            expect(m.usedVnd, `${headcount} người`).toBeLessThanOrEqual(m.activityEnvelopeVnd);
        }
    });

    // Spec ghi 15tr, nhưng 6 người thì riêng phòng rẻ nhất, bữa rẻ nhất và chuyến chuyển tỉnh đã quá 15tr,
    // nên mức đó giờ bị từ chối thẳng. So sánh ở 18tr, mức cả hai cách đều ra lịch.
    it("Lâm Đồng + Ninh Bình, 4 ngày, 6 người: biết tính tiền thì Validate phải cắt ít hơn", () => {
        const profile = trip({ days: 4, headcount: 6, provinceIds: ["lam_dong", "ninh_binh"], budgetVnd: 18_000_000 });
        expect(facade.plan({ ...profile, budgetVnd: 15_000_000 }).error).toBe("BUDGET_EXCEEDED");
        const oneDimension = new TripPlannerFacade(frozenRepositories());
        oneDimension.steps = [...oneDimension.steps];
        oneDimension.steps.splice(2, 0, { // bỏ chiều tiền: phong bì vô hạn
            run: (ctx) => ({ ...ctx, tripFrame: { ...ctx.tripFrame, budgetPlan: { ...ctx.tripFrame.budgetPlan, activityEnvelopeVnd: Infinity } } })
        });
        const two = facade.plan(profile);
        const one = oneDimension.plan(profile);
        expect([two.ok, one.ok]).toEqual([true, true]);
        expect(cutsOf(two)).toBeLessThan(cutsOf(one));
    });
});

describe("một quỹ giờ cho cả bốn bước", () => {
    it.each([["relaxed", 315], ["balanced", 432], ["packed", 561]])("%s: %i phút", (pace, minutes) => {
        expect(effectiveActiveMinutes(pace)).toBe(minutes);
        const r = facade.plan(trip({ pace, budgetVnd: 40_000_000 }));
        for (const d of r.scheduleMeta?.days ?? r.trace.draft.days) expect(d.effectiveMaxActiveMinutes ?? d.limitMinutes).toBe(minutes);
        // Luật ở hai lớp: kMax điểm nhẹ nhất cộng chặng về vừa khít quỹ giờ
        const c = dayCapacity(pace);
        expect(c.kMax * c.floorMinutes + c.legMinutes).toBeCloseTo(minutes, 6);
    });
});

describe("chia ngày cho tỉnh và gom ngày", () => {
    const five = ["lam_dong", "thai_nguyen", "bac_ninh", "quang_ninh", "ninh_binh"];
    it("5 tỉnh 1 ngày: thất bại có lý do", () => {
        const r = facade.plan(trip({ days: 1, provinceIds: five, budgetVnd: 50_000_000 }));
        expect(r).toMatchObject({ ok: false, error: "NO_FEASIBLE_SET", failedAt: "KnapsackSelector" });
        expect(r.validation.violations[0].code).toBe("PROVINCES_EXCEED_DAYS");
        expect(r.reason).toContain("5 tỉnh");
    });
    it("5 tỉnh 5 ngày: tỉnh nào cũng có ít nhất một ngày", () => {
        const r = facade.plan(trip({ days: 5, provinceIds: five, budgetVnd: 50_000_000 }));
        expect(r.ok).toBe(true);
        expect(new Set(r.days.flat().map((p) => p.province_id))).toEqual(new Set(five));
    });
    it("giờ đi đường Group đoán lệch Order không quá 25%", () => {
        for (const provinceIds of [["lam_dong"], ["ninh_binh"], ["quang_ninh"], ["lam_dong", "ninh_binh"]]) {
            const r = facade.plan(trip({ days: 4, provinceIds, budgetVnd: 30_000_000 }));
            for (const d of r.trace.draft.days) {
                expect(Math.abs(d.estimatedMinutes - d.travelMinutes), `${provinceIds} ngày ${d.day}`).toBeLessThanOrEqual(0.25 * d.travelMinutes + 1);
            }
        }
    });
});

describe("khách sạn", () => {
    const north = { lat: 21.0, lon: 107.0 }, south = { lat: 21.0, lon: 108.2 }; // cách nhau khoảng 125 km
    const inn = (id, at) => poi(id, { ...at, type: "lodging", price_vnd: 400_000 });
    it("hai cụm cách nhau hơn 100 km trong một tỉnh thì ngủ hai nơi", () => {
        const days = [[poi("a", north), poi("b", north)], [poi("c", south), poi("d", south)]];
        const { orderedDays } = orderDays(days, [], [inn("h1", north), inn("h2", south)], trip({ days: 2, provinceIds: ["x"] }));
        expect(orderedDays.map((d) => d.lodging.id)).toEqual(["h1", "h2"]);
    });
    it("cụm gần thì giữ khách sạn hôm trước, và khách sạn được đánh sao luôn thắng", () => {
        const inns = [inn("h1", north), inn("h2", { lat: 21.02, lon: 107.0 })], stops = [poi("a", { lat: 21.02, lon: 107.0 })];
        expect(chooseLodgingForStops(stops, inns[0], inns, trip({ provinceIds: ["x"] }), new Map()).id).toBe("h1");
        expect(chooseLodgingForStops(stops, inns[0], inns, trip({ provinceIds: ["x"], wishlist: ["h2"] }), new Map()).id).toBe("h2");
    });
    it("ví chật: khách sạn cũ đắt hơn chưa tới 10% thì ở lại, đắt hơn nhiều thì dọn", () => {
        const stops = [poi("a", north)], tight = { budgetPlan: { minimizeCost: true } };
        const stay = (oldPrice) => {
            const old = { ...inn("h1", north), price_vnd: oldPrice };
            return chooseLodgingForStops(stops, old, [old, inn("h2", north)], trip({ provinceIds: ["x"] }), new Map(), tight).id;
        };
        expect([stay(430_000), stay(600_000)]).toEqual(["h1", "h2"]);
    });
    it("số đêm có giường đúng bằng computeLodgingNights", () => {
        for (const lodgingNightsMode of ["n_minus_1", "n_nights"]) {
            const profile = trip({ days: 4, lodgingNightsMode, budgetVnd: 30_000_000 }), r = facade.plan(profile);
            expect(r.plan.budget.perDay.filter((d) => d.lodgingVnd > 0)).toHaveLength(computeLodgingNights(4, profile));
        }
    });
});

describe("giờ đóng cửa", () => {
    const hotel = poi("h", { type: "lodging" });
    // Trên đường ngắn nhất, "sang" nằm xa nhất nên dễ bị ghé sau cùng.
    const stops = [poi("gan", { lat: 11.91 }), poi("giua", { lat: 11.93 }), poi("sang", { lat: 11.96, opening_hours: hours("07:00-11:00") })];
    it("điểm đóng cửa lúc 11:00 được ghé trước", () => {
        const order = solveWithTimeWindows(stops, hotel, { weekday: "thu", startMinutes: 8 * 60, edgeIndex: new Map() });
        expect(order).toHaveLength(3);
        const { scheduledDays } = scheduleDays([{ day: 1, stops: order, lodging: hotel }], trip({ days: 1, provinceIds: ["x"] }));
        expect(scheduledDays[0].some((s) => s.closedViolation)).toBe(false);
    });
    it("cả ba mở từ sáng nhưng mỗi nơi ở lại 80 phút: chỉ có thứ tự đặt điểm 11:00 lên đầu là kịp", () => {
        const long = stops.map((s) => ({ ...s, visit_minutes: { short: 80, long: 90 }, opening_hours: s.id === "sang" ? hours("07:00-10:00") : s.opening_hours }));
        expect(solveWithTimeWindows(long, hotel, { weekday: "thu", startMinutes: 8 * 60, edgeIndex: new Map() })[0].id).toBe("sang");
    });
    it("không thứ tự nào kịp thì trả null", () => {
        const shut = [poi("a", { opening_hours: hours("07:00-08:30") })];
        expect(solveWithTimeWindows(shut, hotel, { weekday: "thu", startMinutes: 8 * 60, edgeIndex: new Map() })).toBeNull();
    });
});

describe("Validate gọi tên từng thứ bị thiếu", () => {
    const stop = (p) => ({ poi: p, arrive: "08:00", depart: "09:00" });
    const meals = ["breakfast", "lunch", "dinner"].map((meal) => ({ meal, chosen: { id: "q" } }));
    const plan = (o = {}) => ({
        activities: [], route: [], transport: {}, healthcare: {}, context: {}, backup: {}, practicalGuide: {}, souvenirs: [],
        budget: { totalVnd: 0 }, food: [{ meals }, { meals }], lodging: [{ lodging: { id: "h" } }, { lodging: null }], ...o
    });
    const codes = (p, days = [[stop(poi("a"))], [stop(poi("b"))]], profile = trip({ days: 2, provinceIds: ["x"] })) =>
        collectPlanViolations(p, days, { days: [] }, profile).map((v) => v.code);

    it("lịch đủ thì không có lỗi nào", () => expect(codes(plan())).toEqual([]));
    it("EMPTY_DAY", () => expect(codes(plan(), [[stop(poi("a"))], []])).toEqual(["EMPTY_DAY"]));
    it("NIGHT_WITHOUT_LODGING, và đêm cuối ở nhà thì không tính", () =>
        expect(codes(plan({ lodging: [{ lodging: null }, { lodging: null }] }))).toEqual(["NIGHT_WITHOUT_LODGING"]));
    it("PROVINCE_DROPPED", () => expect(codes(plan(), undefined, trip({ days: 2, provinceIds: ["x", "y"] }))).toEqual(["PROVINCE_DROPPED"]));
    it("MEAL_MISSING", () => expect(codes(plan({ food: [{ meals }, { meals: [{ meal: "lunch", chosen: null }] }] }))).toEqual(["MEAL_MISSING"]));
    it("về sau nửa đêm là DAY_PAST_MIDNIGHT", () => {
        const v = collectPlanViolations(plan(), [[stop(poi("a"))], [stop(poi("b"))]], { days: [{ returnMinutes: 1500 }, {}] }, trip({ days: 2, provinceIds: ["x"] }));
        expect(v.map((x) => x.code)).toEqual(["DAY_PAST_MIDNIGHT"]);
    });

    it("quá tiền thì bỏ điểm có Score trên mỗi đồng thấp nhất, không phải điểm Score thấp nhất", () => {
        // Ví dụ 3 điểm trong docs/algorithms.md: Score/tiền = 0,9/300k; 0,5/50k; 0,4/20k
        const three = [poi("dat", { price_vnd: 300_000 }), poi("vua", { price_vnd: 50_000 }), poi("re", { price_vnd: 20_000 })];
        const pick = (pinned = []) => pickPruneCandidate([{ code: "BUDGET_EXCEEDED" }], [three.map(stop)], [{ lodging: null }],
            new Map([["dat", 0.9], ["vua", 0.5], ["re", 0.4]]), new Set(pinned), { headcount: 1, vehicles: 0, rooms: 1 }, new Map(), {})?.poi.id;
        expect(pick()).toBe("dat");
        expect(pick(["dat"])).toBe("vua");
    });
});

describe("các lỗi mức thấp", () => {
    it("ghim một quán ăn: có cảnh báo, và quán được dùng cho bữa ăn", () => {
        const quan = facade.plan(trip()).plan.food.flatMap((d) => d.meals).at(-1).chosen.id;
        const r = facade.plan(trip({ wishlist: [quan] }));
        expect(r.warnings).toContainEqual(expect.objectContaining({ code: "PINNED_NOT_SELECTABLE", poiId: quan }));
        expect(r.plan.food.flatMap((d) => d.meals.map((m) => m.chosen.id))).toContain(quan);
    });
    it("tham quan kéo qua trưa thì ăn trưa ngay sau đó, không đợi về tới nơi", () => {
        const long = poi("dai", { visit_minutes: { short: 300, long: 320 } });
        const { meta } = scheduleDays([{ day: 1, stops: [long], lodging: poi("h", { type: "lodging", lat: 11.95 }) }], trip({ days: 1, provinceIds: ["x"] }));
        const lunch = meta.days[0].lunchBreak;
        expect(lunch.start < "13:30").toBe(true);
    });
    it("tỉnh không có bệnh viện thì nói ra", () => {
        const { warnings } = buildHealthcareSection([{ day: 1, stops: [], lodging: poi("h", { type: "lodging" }) }], [[]], [], new Map(), {});
        expect(warnings).toEqual([{ code: "NO_HOSPITAL_IN_PROVINCE", day: 1, provinceId: "x" }]);
    });
    it("quà lưu niệm: tối đa 5 tiệm, chỉ ở tỉnh thật sự có trong lịch", () => {
        const { plan } = facade.plan(trip({ provinceIds: ["ninh_binh"] }));
        const pois = new Map(facade.poiRepo.findAll().map((p) => [p.id, p]));
        const shops = JSON.stringify(plan.souvenirs).match(/"(?:id|poiId)":"([^"]+)"/g) ?? [];
        expect(shops.length).toBeLessThanOrEqual(5);
        for (const s of shops) expect(pois.get(s.split('"')[3]).province_id).toBe("ninh_binh");
    });
    it("chọn thêm sở thích ăn uống không làm điểm ngắm cảnh mất điểm", () => {
        const c = loadScoreConfig();
        expect(interestMatch(poi("a"), ["nature", "food"], c)).toBe(interestMatch(poi("a"), ["nature"], c));
    });
});

describe("sức khoẻ cả đường ống", () => {
    const cases = healthCases(["lam_dong", "ninh_binh", "cao_bang", "tuyen_quang", "lai_chau"]);
    it("không lịch nào báo ok mà thiếu ngày, thiếu giường hay rớt tỉnh; Validate cắt không quá 15%", () => {
        const h = createHealth();
        for (const c of cases) recordRun(h, c, facade.plan(trip(c)), 0);
        const s = summarizeHealth(h);
        expect(h.examples).toEqual([]);
        expect(s.badOk).toBe(0);
        expect(s.missingMeal).toBe(0);
        expect(s.prunedRate).toBeLessThanOrEqual(0.15);
        expect(s.budgetCutRate).toBeLessThanOrEqual(0.05);
    });
    it("cùng đề bài ra cùng lịch", () => {
        for (const c of cases.slice(0, 16)) expect(JSON.stringify(facade.plan(trip(c)))).toBe(JSON.stringify(facade.plan(trip(c))));
    });
    it("bảng khám chấm đúng một lịch hỏng", () => {
        const h = createHealth();
        recordRun(h, { provinceIds: ["x", "y"], days: 2, headcount: 2, budgetVnd: 1e6 }, {
            ok: true, selected: [poi("a")], days: [[poi("a")], []], scores: {}, validation: { repairActions: [{ action: "PRUNED_POI", reason: "BUDGET_EXCEEDED" }] },
            plan: { lodging: [{ lodging: null }, { lodging: null }], food: [] }
        }, 5);
        expect(summarizeHealth(h)).toMatchObject({ ok: 1, badOk: 1, healthy: 0, emptyDay: 1, nightNoLodging: 1, droppedProvince: 1, prunedRate: 1 });
    });
    it("trace kể bản nháp trước khi Validate sửa, và lượt thất bại thì không mang theo lịch nháp", () => {
        const r = facade.plan(trip());
        expect(r.trace.draft.days).toHaveLength(3);
        expect(r.trace.budgetPlan.activityEnvelopeVnd).toBeGreaterThan(0);
        expect(facade.plan(trip({ budgetVnd: 100_000 }))).not.toHaveProperty("trace");
    });
});
