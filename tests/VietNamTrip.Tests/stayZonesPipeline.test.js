// Cả tám bước đều tôn trọng vùng lưu trú mà Select đã chọn (docs/algorithms.md, mục 9).
import { describe, expect, it } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { groupPois } from "../../src/VietNamTrip.Core/group.js";
import { buildEdgeIndex, getTravelInfo } from "../../src/VietNamTrip.Core/travelGraph.js";
import { frozenRepositories } from "../fixtures/frozen.js";

const facade = new TripPlannerFacade(frozenRepositories());
const IN_PROVINCE = facade.poiRepo.findByProvinces(["dak_lak"]);
const dakLak = (extra = {}) => ({
    startDate: "2026-12-10", days: 2, budgetVnd: 6_000_000, provinceIds: ["dak_lak"], groupTypes: ["friends"], headcount: 2,
    interests: ["nature", "culture"], pace: "balanced", mustVisit: [], mustAvoid: [], wishlist: [], ...extra
});

describe("Đắk Lắk: Buôn Ma Thuột và Tuy Hoà cách nhau mấy tiếng", () => {
    it("2 ngày 6 triệu: bản nháp ở yên một vùng và vừa ví, Validate không phải bỏ điểm nào", () => {
        const r = facade.plan(dakLak());
        expect(r.ok).toBe(true);
        expect(r.trace.draft.days.map((d) => d.hotelTransferMinutes)).toEqual([0, 0]);
        expect(r.trace.draft.money.totalVnd).toBeLessThanOrEqual(6_000_000);
        expect(r.validation.repairActions).toEqual([]);
    });

    it("tổng số ngày các chặng luôn bằng số ngày của chuyến", () => {
        for (const days of [1, 2, 3, 5, 7]) {
            const r = facade.plan(dakLak({ days, budgetVnd: 5_000_000 * days }));
            expect(r.trace.provinceDays.reduce((sum, s) => sum + s.days, 0)).toBe(days);
        }
    });

    it("ghim điểm nào thì vùng của điểm đó được chọn", () => {
        const edgeIndex = buildEdgeIndex(facade.edgeRepo.findByPoiIds(IN_PROVINCE.map((p) => p.id)));
        const hotels = IN_PROVINCE.filter((p) => p.type === "lodging");
        for (const hotel of hotels) {
            const near = IN_PROVINCE.filter((p) => p.type === "attraction")
                .sort((a, b) => getTravelInfo(hotel, a, edgeIndex).minutes - getTravelInfo(hotel, b, edgeIndex).minutes)[0];
            const r = facade.plan(dakLak({ days: 1, mustVisit: [near.id] }));
            expect(r.ok, near.id).toBe(true);
            expect(r.orderedDays[0].stops.map((p) => p.id)).toContain(near.id);
            expect(r.orderedDays[0].travelMinutes).toBeLessThanOrEqual(180);
        }
    });

    it("đã ghim khách sạn thì chỉ có một chặng, ở đúng khách sạn đó", () => {
        for (const id of ["the_easy_dorm", "lang_mam_homestay", "nha_ngoai_o"]) {
            const r = facade.plan(dakLak({ days: 3, budgetVnd: 30_000_000, wishlist: [id] }));
            expect(r.ok, id).toBe(true);
            expect(r.trace.provinceDays, id).toHaveLength(1);
            expect(new Set(r.orderedDays.map((d) => d.lodging.id))).toEqual(new Set([id]));
        }
    });
});

it("Group không trộn điểm của hai chặng cùng tỉnh vào một ngày", () => {
    const poi = (id, lat) => ({ id, province_id: "x", type: "attraction", lat, lon: 108, visit_minutes: { short: 60 } });
    const pois = [poi("a1", 11), poi("b1", 11.01), poi("a2", 11.02), poi("b2", 11.03)];
    const provinceDays = [["a1", "a2"], ["b1", "b2"]].map((ids) => ({ provinceId: "x", days: 1, poiIds: new Set(ids) }));
    const { days } = groupPois(pois, { days: 2, startDate: "2026-12-10", pace: "balanced", provinceIds: ["x"] }, [], { provinceDays });
    expect(days.map((d) => d.map((p) => p.id).sort())).toEqual([["a1", "a2"], ["b1", "b2"]]);
});
