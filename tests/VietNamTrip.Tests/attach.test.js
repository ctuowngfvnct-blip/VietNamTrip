import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { MinHeap, PrefixTrie, topKNearest, normalizeViText } from "../../src/VietNamTrip.Core/spatialStructures.js";
import { attachItinerary, AttachStep, buildPoiSearchTrie } from "../../src/VietNamTrip.Core/attach.js";
import { isPureCafe } from "../../src/VietNamTrip.Core/attachSections.js";
import { scheduleDays } from "../../src/VietNamTrip.Core/schedule.js";

const DAILY = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "00:00-23:59"]));

describe("MinHeap and PrefixTrie (spatialStructures)", () => {
    it("pops items in min-heap order and topKNearest keeps K closest in O(N log K)", () => {
        const heap = new MinHeap();
        [5, 1, 9, 3].forEach((n) => heap.push(n));
        expect([heap.pop(), heap.pop(), heap.pop(), heap.pop()]).toEqual([1, 3, 5, 9]);

        const origin = { id: "o", lat: 10, lon: 10 };
        const pool = [{ id: "far" }, { id: "mid" }, { id: "near" }];
        const dists = { far: 40, mid: 15, near: 5 };
        const top2 = topKNearest(origin, pool, 2, (_, to) => ({ minutes: dists[to.id], km: dists[to.id] }));
        expect(top2.map((x) => x.poi.id)).toEqual(["near", "mid"]);
    });

    it("supports accent-insensitive Vietnamese prefix autocomplete", () => {
        expect(normalizeViText("Đà Lạt")).toBe("da lat");
        const trie = new PrefixTrie();
        trie.insert("Vườn hoa Đà Lạt", { id: "vuon_hoa_da_lat" });
        trie.insert("Vịnh Hạ Long", { id: "vinh_ha_long" });
        expect(trie.searchPrefix("vuon hoa").map((x) => x.id)).toEqual(["vuon_hoa_da_lat"]);
        expect(trie.searchPrefix("vinh ha").map((x) => x.id)).toEqual(["vinh_ha_long"]);
    });
});

describe("attachItinerary & AttachStep (Step 7: Attach)", () => {
    it("assembles all 11 itinerary sections on real Ninh Binh data", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const contextRecords = JSON.parse(fs.readFileSync("data/context.json", "utf8"));
        const hangMua = pois.find((p) => p.id === "hang_mua");
        const lodging = pois.find((p) => p.id === "the_reed_hotel");
        const ctx = {
            profile: { days: 1, startDate: "2026-12-07", budgetVnd: 5000000, provinceIds: ["ninh_binh"], headcount: 2 },
            pois,
            validPois: pois.filter((p) => p.province_id === "ninh_binh" && p.id !== "bv_da_khoa_tinh_ninh_binh"),
            edges,
            contextRecords,
            orderedDays: [{ day: 1, lodging, stops: [hangMua], travelMinutes: 30 }],
            scheduledDays: [[{ poi: hangMua, arrive: "08:15", depart: "09:45", arriveMinutes: 495, departMinutes: 585, waitMinutes: 0, date: "2026-12-07", weekday: "mon", closedViolation: false }]],
            warnings: []
        };
        const next = new AttachStep().run(ctx);
        expect(Object.keys(next.plan).sort()).toEqual([
            "activities", "backup", "budget", "context", "food",
            "healthcare", "lodging", "practicalGuide", "route", "souvenirs", "transport"
        ]);
        expect(next.plan.backup.items[0].alternatives.length).toBeGreaterThan(0);
        expect(next.plan.healthcare.emergencyNumbers).toEqual({ police: "113", fire: "114", ambulance: "115" });
        expect(buildPoiSearchTrie(pois).searchPrefix("trang an")[0].id).toBe("trang_an");
    });

    it("warns when nearest hospital is over 30 minutes away", () => {
        const anchor = { id: "a", province_id: "p1", type: "attraction", tags: ["outdoor"], lat: 10, lon: 10 };
        const hosp = { id: "h", name: "H", province_id: "p1", type: "hospital", opening_hours: DAILY, lat: 11, lon: 11 };
        const { warnings } = attachItinerary({
            scheduledDays: [[{ poi: anchor, arrive: "08:00", depart: "09:00", arriveMinutes: 480, departMinutes: 540, waitMinutes: 0, date: "2026-12-07", weekday: "mon" }]],
            orderedDays: [{ day: 1, lodging: null, stops: [anchor], travelMinutes: 0 }],
            pois: [anchor, hosp],
            edges: [{ from: "a", to: "h", minutes: 45, km: 30 }],
            profile: { days: 1, budgetVnd: 1000000, provinceIds: ["p1"] }
        });
        expect(warnings.some((w) => w.code === "HOSPITAL_OVER_30_MIN")).toBe(true);
    });

    it("excludes pure cafes from main meals, avoids repeating across days, and keeps meal windows non-overlapping", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));

        for (const provinceId of ["lam_dong", "thai_nguyen", "ninh_binh"]) {
            const provStops = pois.filter((p) => p.province_id === provinceId && p.type === "attraction").slice(0, 6);
            const lodging = pois.find((p) => p.province_id === provinceId && p.type === "lodging");
            const day1Stops = provStops.slice(0, 3);
            const day2Stops = provStops.slice(3, 6);
            const profile = { days: 2, startDate: "2026-12-25", budgetVnd: 20000000, provinceIds: [provinceId], headcount: 1, pace: "balanced" };
            const orderedDays = [
                { day: 1, lodging, stops: day1Stops, travelMinutes: 30 },
                { day: 2, lodging, stops: day2Stops, travelMinutes: 30 }
            ];
            const sch = scheduleDays(orderedDays, profile, edges);
            const { plan } = attachItinerary({
                scheduledDays: sch.scheduledDays,
                orderedDays,
                pois: pois.filter((p) => p.province_id === provinceId),
                edges,
                profile,
                scheduleMeta: sch.meta
            });

            const poiById = new Map(pois.map((p) => [p.id, p]));
            const mainMealIds = new Set();
            plan.food.forEach((dayFood, dayIdx) => {
                for (const m of dayFood.meals) {
                    expect(m.chosen).not.toBeNull();
                    if (m.meal === "lunch" || m.meal === "dinner") {
                        expect(isPureCafe(poiById.get(m.chosen.id))).toBe(false);
                        mainMealIds.add(m.chosen.id);
                    }
                    for (const stop of sch.scheduledDays[dayIdx]) {
                        const overlaps = stop.arriveMinutes < m.endMinutes && stop.departMinutes > m.startMinutes;
                        expect(overlaps).toBe(false);
                    }
                }
            });
            expect(mainMealIds.size).toBeGreaterThanOrEqual(2);
        }
    });

    it("tính đúng headcount = 10 (10x vé & ăn, 5 phòng, 3 xe) và 0đ phòng ngày cuối theo n_minus_1", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const provPois = pois.filter((p) => p.province_id === "lam_dong");
        const lodging = provPois.find((p) => p.type === "lodging");
        const stops = provPois.filter((p) => p.type === "attraction").slice(0, 8);
        const orderedDays = [0, 1, 2, 3].map((i) => ({
            day: i + 1,
            lodging,
            stops: stops.slice(i * 2, i * 2 + 2),
            travelMinutes: 30
        }));
        const profile = {
            days: 4,
            startDate: "2026-12-25",
            budgetVnd: 400000000,
            provinceIds: ["lam_dong"],
            headcount: 10,
            pace: "balanced"
        };
        const sch = scheduleDays(orderedDays, profile, edges);
        const { plan } = attachItinerary({
            scheduledDays: sch.scheduledDays,
            orderedDays,
            pois: provPois,
            edges,
            profile,
            scheduleMeta: sch.meta
        });

        expect(plan.budget.headcount).toBe(10);
        expect(plan.budget.rooms).toBe(5);
        expect(plan.budget.vehicles).toBe(3);
        expect(plan.budget.nights).toBe(3);
        expect(plan.budget.lodgingNightsMode).toBe("n_minus_1");

        for (let i = 0; i < 4; i++) {
            const ticketUnit = sch.scheduledDays[i].reduce((s, x) => s + (x.poi.price_vnd ?? 0), 0);
            const mealUnit = (plan.food[i]?.meals ?? []).reduce((s, m) => s + (m.chosen?.priceVnd ?? 0), 0);
            const vehicleUnit = plan.transport[i]?.totalCostVnd ?? 0;

            expect(plan.budget.perDay[i].activitiesVnd).toBe(ticketUnit * 10);
            expect(plan.budget.perDay[i].foodVnd).toBe(mealUnit * 10);
            expect(plan.budget.perDay[i].transportVnd).toBe(vehicleUnit * 3);
            if (i < 3) {
                expect(plan.lodging[i].rooms).toBe(5);
                expect(plan.lodging[i].nightsCharged).toBe(1);
                expect(plan.budget.perDay[i].lodgingVnd).toBe((lodging.price_vnd ?? 0) * 5);
            } else {
                expect(plan.lodging[i].lodging).toBeNull();
                expect(plan.lodging[i].nightsCharged).toBe(0);
                expect(plan.lodging[i].totalVnd).toBe(0);
                expect(plan.budget.perDay[i].lodgingVnd).toBe(0);
            }
        }
    });

    it("chuyến đi 1 ngày luôn tính 0 đêm khách sạn kể cả khi lodgingNightsMode = n_nights", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const provPois = pois.filter((p) => p.province_id === "lam_dong");
        const lodging = provPois.find((p) => p.type === "lodging");
        const orderedDays = [{
            day: 1,
            lodging,
            stops: provPois.filter((p) => p.type === "attraction").slice(0, 2),
            travelMinutes: 20
        }];
        const profile = {
            days: 1,
            startDate: "2026-12-25",
            budgetVnd: 10000000,
            provinceIds: ["lam_dong"],
            headcount: 2,
            pace: "balanced",
            lodgingNightsMode: "n_nights"
        };
        const sch = scheduleDays(orderedDays, profile, edges);
        const { plan } = attachItinerary({
            scheduledDays: sch.scheduledDays,
            orderedDays,
            pois: provPois,
            edges,
            profile,
            scheduleMeta: sch.meta
        });

        expect(plan.budget.nights).toBe(0);
        expect(plan.lodging[0].lodging).toBeNull();
        expect(plan.lodging[0].nightsCharged).toBe(0);
        expect(plan.lodging[0].totalVnd).toBe(0);
        expect(plan.budget.perDay[0].lodgingVnd).toBe(0);
    });

    it("chuyến 4 ngày chọn lodgingNightsMode = n_nights tính đủ 4 đêm khách sạn", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const provPois = pois.filter((p) => p.province_id === "lam_dong");
        const lodging = provPois.find((p) => p.type === "lodging");
        const stops = provPois.filter((p) => p.type === "attraction").slice(0, 8);
        const orderedDays = [0, 1, 2, 3].map((i) => ({
            day: i + 1,
            lodging,
            stops: stops.slice(i * 2, i * 2 + 2),
            travelMinutes: 30
        }));
        const profile = {
            days: 4,
            startDate: "2026-12-25",
            budgetVnd: 400000000,
            provinceIds: ["lam_dong"],
            headcount: 3,
            pace: "balanced",
            lodgingNightsMode: "n_nights"
        };
        const sch = scheduleDays(orderedDays, profile, edges);
        const { plan } = attachItinerary({
            scheduledDays: sch.scheduledDays,
            orderedDays,
            pois: provPois,
            edges,
            profile,
            scheduleMeta: sch.meta
        });

        expect(plan.budget.rooms).toBe(2);
        expect(plan.budget.nights).toBe(4);
        expect(plan.budget.lodgingNightsMode).toBe("n_nights");
        for (let i = 0; i < 4; i++) {
            expect(plan.lodging[i].nightsCharged).toBe(1);
            expect(plan.lodging[i].rooms).toBe(2);
            expect(plan.budget.perDay[i].lodgingVnd).toBe((lodging.price_vnd ?? 0) * 2);
        }
    });
});
