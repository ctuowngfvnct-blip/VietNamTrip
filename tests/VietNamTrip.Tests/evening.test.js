// Buổi tối có khung giờ riêng, và đổi khách sạn thì phải tốn giờ đi đường (docs/algorithms.md, mục 8).
import { describe, expect, it } from "vitest";
import { attachItinerary } from "../../src/VietNamTrip.Core/attach.js";
import { isNightOnly, isNightPlace, planEvening } from "../../src/VietNamTrip.Core/evening.js";
import { groupPois } from "../../src/VietNamTrip.Core/group.js";
import { selectPois } from "../../src/VietNamTrip.Core/knapsackSelector.js";
import { chooseLodgingForStops } from "../../src/VietNamTrip.Core/lodgingChoice.js";
import { orderDays } from "../../src/VietNamTrip.Core/order.js";
import { scheduleDays } from "../../src/VietNamTrip.Core/schedule.js";
import { buildEdgeIndex } from "../../src/VietNamTrip.Core/travelGraph.js";
import { buildTripFrame } from "../../src/VietNamTrip.Core/tripFrame.js";
import { validateAndRepairPlan } from "../../src/VietNamTrip.Core/validate.js";

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const hours = (h, off = []) => Object.fromEntries(WEEK.map((d) => [d, off.includes(d) ? "closed" : h]));
const poi = (id, extra = {}) => ({
    id, name: id, province_id: "x", type: "attraction", lat: 11.9, lon: 108.4, opening_hours: hours("07:00-18:00"),
    visit_minutes: { short: 60, long: 90 }, price_vnd: 0, tags: [id], rating: 4, difficulty: "easy", ...extra
});
const night = (id, extra = {}) => poi(id, { type: "experience", opening_hours: hours("17:00-23:00"), tags: ["nightlife", id], ...extra });
const hotel = (id, extra = {}) => poi(id, { type: "lodging", opening_hours: hours("00:00-23:59"), price_vnd: 300_000, visit_minutes: undefined, ...extra });
const food = (id) => poi(id, { type: "restaurant", opening_hours: hours("06:00-22:00"), price_vnd: 50_000, tags: ["local-food"] });
const edge = (from, to, minutes, cost_vnd = minutes * 1000) => ({ from, to, minutes, km: minutes / 2, cost_vnd });
// 2026-12-10 là thứ Năm.
const profile = (extra = {}) => ({
    startDate: "2026-12-10", days: 2, budgetVnd: 20_000_000, provinceIds: ["x"], headcount: 2, pace: "balanced", ...extra
});
const DAY_PLACES = ["a", "b", "c", "d", "e", "f"].map((id) => poi(id));
const select = (pois, p = profile(), scores = new Map(pois.map((x) => [x.id, 0.5])), edges = []) =>
    selectPois(pois, scores, p, { frame: buildTripFrame({ validPois: pois, profile: p, edges }) });
const complete = (pois, minutes = 10) => pois.flatMap((a, i) => pois.slice(i + 1).map((b) => edge(a.id, b.id, minutes)));

describe("nhận ra chỗ chơi tối", () => {
    it("mở từ chiều muộn, hoặc có tag nightlife", () => {
        expect(isNightPlace(night("cho_dem", { tags: ["market"] }))).toBe(true);
        expect(isNightPlace(poi("pho_di_bo", { tags: ["nightlife"], opening_hours: hours("07:00-23:00") }))).toBe(true);
        expect(isNightPlace(poi("chua"))).toBe(false);
        expect(isNightPlace(hotel("ks", { tags: ["nightlife"] }))).toBe(false);
    });

    it("chỗ mở cả ngày thì không phải chỉ-mở-tối, kể cả khi có ca chiều", () => {
        expect(isNightOnly(night("cho_dem"))).toBe(true);
        expect(isNightOnly(poi("cho", { opening_hours: hours("08:00-11:00,17:00-22:00") }))).toBe(false);
        expect(isNightOnly(poi("dong", { opening_hours: hours("closed") }))).toBe(false);
    });
});

describe("đồng hồ buổi tối", () => {
    it("ăn tối 18:00, rời khách sạn 19:00, chơi xong về", () => {
        const e = planEvening(night("n"), "thu", { legMinutes: 10, dayReturnMinutes: 16 * 60, pace: "balanced" });
        expect(e).toMatchObject({ dinnerStart: 1080, leave: 1140, arrive: 1150, wait: 0, depart: 1210, back: 1220, fits: true });
    });

    it("ban ngày về trễ thì bữa tối và buổi tối lùi theo", () => {
        const e = planEvening(night("n"), "thu", { legMinutes: 10, dayReturnMinutes: 19 * 60, pace: "balanced" });
        expect(e).toMatchObject({ dinnerStart: 1140, leave: 1200, arrive: 1210 });
    });

    it.each([
        ["EVENING_TOO_FAR", night("n"), { legMinutes: 45, dayReturnMinutes: 960, pace: "balanced" }],
        ["EVENING_CLOSED", night("n", { opening_hours: hours("17:00-23:00", ["thu"]) }), { legMinutes: 10, dayReturnMinutes: 960, pace: "balanced" }],
        ["EVENING_CLOSED", night("n", { opening_hours: hours("07:00-20:00") }), { legMinutes: 10, dayReturnMinutes: 960, pace: "balanced" }],
        ["EVENING_TOO_LATE", night("n"), { legMinutes: 10, dayReturnMinutes: 20 * 60 + 30, pace: "relaxed" }]
    ])("%s thì không xếp", (reason, place, opts) => {
        expect(planEvening(place, "thu", opts)).toMatchObject({ fits: false, reason });
    });
});

describe("Select", () => {
    it("chọn chỗ chơi tối theo số đêm, không trừ vào suất ban ngày", () => {
        const withNight = select([...DAY_PLACES, night("n1"), night("n2"), hotel("h")]);
        const without = select([...DAY_PLACES, hotel("h")]);
        expect(withNight.eveningIds).toHaveLength(1); // 2 ngày = 1 đêm
        const daytime = (r) => r.selected.filter((p) => !isNightPlace(p)).length;
        expect(daytime(withNight)).toBe(daytime(without));
        expect(withNight.selected).toHaveLength(without.selected.length + 1);
    });

    it("chuyến một ngày không ngủ lại nên không có buổi tối", () => {
        expect(select([...DAY_PLACES, night("n1"), hotel("h")], profile({ days: 1 })).eveningIds).toEqual([]);
    });

    it("tối nào cũng đóng cửa thì không chọn", () => {
        expect(select([...DAY_PLACES, night("n1", { opening_hours: hours("17:00-23:00", ["thu"]) }), hotel("h")]).eveningIds).toEqual([]);
    });

    it("chỗ được ghim đi trước chỗ Score cao hơn", () => {
        const pois = [...DAY_PLACES, night("n1"), night("n2"), hotel("h")];
        const scores = new Map(pois.map((x) => [x.id, x.id === "n1" ? 0.9 : 0.5]));
        expect(select(pois, profile({ mustVisit: ["n2"] }), scores).eveningIds).toEqual(["n2"]);
    });

    it("ghim nhiều chỗ chỉ-mở-tối hơn số đêm thì báo, không im lặng bỏ", () => {
        const r = select([...DAY_PLACES, night("n1"), night("n2"), hotel("h")], profile({ mustVisit: ["n1", "n2"] }));
        expect(r.eveningIds).toEqual(["n1"]);
        expect(r.meta.warnings).toContainEqual({ code: "PINNED_NO_EVENING", poiId: "n2" });
    });

    it("chỗ mở cả ngày ở lại ban ngày nếu tỉnh không đủ điểm cho mọi ngày", () => {
        const allDay = night("n1", { opening_hours: hours("07:00-23:00") });
        const r = select([poi("a"), allDay, hotel("h")]);
        expect(r.eveningIds).toEqual([]);
        expect(r.selected.map((p) => p.id).sort()).toEqual(["a", "n1"]);
    });

    it("vé buổi tối quá phần tiền của một điểm thì thôi", () => {
        expect(select([...DAY_PLACES, night("n1", { price_vnd: 5_000_000 }), hotel("h")]).eveningIds).toEqual([]);
    });
});

describe("Group, Order, Schedule", () => {
    const h = hotel("h");
    const edges = complete([...DAY_PLACES, night("n"), h]);

    it("Group đặt vào tối nào chỗ đó mở cửa", () => {
        const n = night("n", { opening_hours: hours("17:00-23:00", ["thu"]) });
        const p = profile({ days: 3 });
        const { days } = groupPois([...DAY_PLACES, n], p, edges, {
            lodgings: [h], provinceDays: [{ provinceId: "x", days: 3 }], eveningIds: ["n"]
        });
        expect(days.map((d) => d.some((x) => x.id === "n"))).toEqual([false, true, false]);
    });

    it("cụm xa phải đổi khách sạn thì đi trước, không dọn đồ vào ngày cuối", () => {
        // a..f ở gần h, còn z ở tận đảo, cạnh h2. Đi z ngày cuối thì mất công dọn mà không ngủ đêm nào ở đó.
        const island = { lat: 10.2, lon: 104.0 };
        const near = ["a", "b", "c", "d"].map((id, i) => poi(id, { lat: 11.9 + i * 0.01 }));
        const z = poi("z", island), h2 = hotel("h2", island);
        const all = [...near, z, h, h2];
        const farEdges = all.flatMap((x, i) => all.slice(i + 1).map((y) => edge(x.id, y.id, (x.lat < 11) === (y.lat < 11) ? 10 : 240)));
        const { days } = groupPois([...near, z], profile({ days: 3 }), farEdges, { lodgings: [h, h2], provinceDays: [{ provinceId: "x", days: 3 }] });
        expect(days[0].map((x) => x.id)).toEqual(["z"]);
    });

    it("buổi tối xếp cuối, không làm ngày dài ra", () => {
        const p = profile();
        const { orderedDays } = orderDays([[night("n"), poi("a"), poi("b")], [poi("c")]], edges, [h], p, { eveningIds: ["n"] });
        expect(orderedDays[0].stops.map((x) => x.id).sort()).toEqual(["a", "b"]);
        expect(orderedDays[0].evening.id).toBe("n");
        const { scheduledDays, meta } = scheduleDays(orderedDays, p, edges);
        expect(scheduledDays[0].map((s) => s.poi.id).at(-1)).toBe("n");
        expect(scheduledDays[0].at(-1)).toMatchObject({ evening: true, arrive: "19:10", depart: "20:10", closedViolation: false });
        expect(meta.days[0].returnMinutes).toBeLessThan(18 * 60);
        expect(meta.days[0].totalWaitMinutes).toBe(0);
        expect(meta.days[0].evening).toMatchObject({ dinnerStart: 1080, back: 1220 });
    });
});

describe("Attach và Validate", () => {
    const h = hotel("h");
    const base = [...DAY_PLACES, h, food("r1"), food("r2"), food("r3")];
    const run = (days, extra, p = profile()) => {
        const pois = [...base, ...extra];
        const edges = complete(pois);
        const eveningIds = extra.map((x) => x.id);
        const provinceDays = [{ provinceId: "x", days: p.days }];
        const { orderedDays } = orderDays(days, edges, [h], p, { eveningIds, provinceDays });
        const { scheduledDays, meta: scheduleMeta } = scheduleDays(orderedDays, p, edges);
        const { plan } = attachItinerary({ scheduledDays, orderedDays, pois, edges, profile: p, scheduleMeta });
        const scores = new Map(pois.map((x) => [x.id, 0.5]));
        return { profile: p, pois, validPois: pois, edges, scores, days, orderedDays, scheduledDays, scheduleMeta, plan, eveningIds, provinceDays };
    };

    it("về khách sạn, ăn tối, rồi mới đi chơi và quay về", () => {
        const { plan } = run([[poi("a"), night("n")], [poi("b")]], [night("n")]);
        const legs = plan.transport[0].segments.map((s) => `${s.from}>${s.to}`);
        expect(legs).toEqual(["h>a", "a>h", "h>n", "n>h"]);
        expect(plan.food[0].meals[2].window).toBe("18:00-19:00");
        expect(plan.activities[0].stops.at(-1)).toMatchObject({ poiId: "n", evening: true });
        expect(plan.route[0].travelMinutes).toBe(20);
    });

    it("đủ 4 điểm ban ngày cộng một buổi tối vẫn hợp lệ", () => {
        const out = validateAndRepairPlan(run([[..."abcd"].map((id) => poi(id)).concat(night("n")), [poi("e")]], [night("n")]));
        expect(out.validation).toMatchObject({ ok: true, repairActions: [] });
        expect(out.scheduledDays[0]).toHaveLength(5);
    });

    it("buổi tối đóng cửa thì chỉ bỏ buổi tối, rồi thử đêm khác", () => {
        const n = night("n", { opening_hours: hours("17:00-23:00", ["thu"]) });
        const p = profile({ days: 3 });
        const out = validateAndRepairPlan(run([[poi("a"), n], [poi("b")], [poi("c")]], [n], p));
        expect(out.validation.ok).toBe(true);
        expect(out.validation.repairActions).toEqual([
            { action: "PRUNED_POI", poiId: "n", reason: "EVENING_DOES_NOT_FIT" },
            { action: "RESTORED_POI", poiId: "n", day: 2 }
        ]);
    });

    it("ngày chỉ có buổi tối vẫn là ngày trống, và được đắp ban ngày mà không mất buổi tối", () => {
        const out = validateAndRepairPlan(run([[night("n")], [poi("b")]], [night("n")]));
        expect(out.validation.ok).toBe(true);
        expect(out.validation.repairActions[0]).toMatchObject({ action: "FILLED_DAY", day: 1 });
        expect(out.days[0].map((x) => x.id)).toContain("n");
        expect(out.days[0]).toHaveLength(2);
    });

    it("quá tiền thì không bỏ điểm ban ngày duy nhất để giữ buổi tối", () => {
        const n = night("n", { price_vnd: 5_000_000 });
        const out = validateAndRepairPlan(run([[poi("a", { price_vnd: 1000 }), n], [poi("b")]], [n], profile({ budgetVnd: 3_000_000 })));
        expect(out.validation.ok).toBe(true);
        expect(out.validation.prunedPoiIds).toEqual(["n"]);
    });
});

describe("đổi khách sạn trong cùng một tỉnh", () => {
    const west = hotel("h1");
    const east = hotel("h2", { lat: 10.2, lon: 104.0 });
    const edges = [edge("h1", "a", 10), edge("h2", "b", 10), edge("h1", "h2", 240, 2_000_000), edge("h1", "b", 250), edge("h2", "a", 250)];
    const ordered = [{ day: 1, lodging: west, stops: [poi("a")] }, { day: 2, lodging: east, stops: [poi("b")] }];

    it("sáng hôm sau phải đi từ khách sạn cũ sang khách sạn mới rồi mới chơi", () => {
        const { scheduledDays, meta } = scheduleDays(ordered, profile(), edges);
        expect(meta.days[0].hotelTransfer).toBeUndefined();
        expect(meta.days[1].hotelTransfer).toMatchObject({ from: "h1", to: "h2", minutes: 240, depart: "08:00", arrive: "12:00" });
        // Tới nơi lúc 12:00, ăn trưa một tiếng, rồi mới đi.
        expect(scheduledDays[1][0].arrive).toBe("13:10");
    });

    it("ở nguyên một khách sạn thì không có chặng nào thêm", () => {
        const { scheduledDays, meta } = scheduleDays([ordered[0], { ...ordered[1], lodging: west }], profile(), edges);
        expect(meta.days[1].hotelTransfer).toBeUndefined();
        expect(scheduledDays[1][0].arrive).toBe("12:10");
    });

    it("chặng chuyển được tính vào giờ và tiền đi lại", () => {
        const { scheduledDays, meta } = scheduleDays(ordered, profile(), edges);
        const { plan } = attachItinerary({ scheduledDays, orderedDays: ordered, pois: [west, east, poi("a"), poi("b")], edges, profile: profile(), scheduleMeta: meta });
        expect(plan.transport[1].segments[0]).toMatchObject({ from: "h1", to: "h2", isHotelTransfer: true });
        expect(plan.transport[1].totalMinutes).toBe(260);
        expect(plan.budget.perDay[1].transportVnd).toBe(2_020_000);
    });

    it("ví chật: phòng rẻ hơn nhưng tiền xe chuyển đồ đắt hơn thì ở lại", () => {
        const stay = hotel("h1", { price_vnd: 300_000 }), cheap = hotel("h2", { price_vnd: 200_000 });
        const index = buildEdgeIndex([edge("h1", "a", 10), edge("h2", "a", 10), edge("h1", "h2", 60, 400_000)]);
        const pick = (prev) => chooseLodgingForStops([poi("a")], prev, [stay, cheap], profile(), index, { budgetPlan: { minimizeCost: true } }).id;
        expect(pick(null)).toBe("h2");
        expect(pick(stay)).toBe("h1");
    });
});
