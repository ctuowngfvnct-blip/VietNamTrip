import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { scheduleDays, ScheduleStep, formatMinutesAsHHMM } from "../../src/VietNamTrip.Core/schedule.js";

const DAILY = Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "08:00-17:00"])
);

function poi(id, open = DAILY, shortMin = 60, lat = 11.94, lon = 108.44) {
    return { id, name: id, province_id: "lam_dong", type: "attraction", lat, lon, opening_hours: open, visit_minutes: { short: shortMin, long: shortMin * 2 } };
}

describe("scheduleDays (Step 6: Schedule)", () => {
    it("formats HH:MM and computes arrive, wait, and depart matching spec Appendix A", () => {
        expect(formatMinutesAsHHMM(490)).toBe("08:10");
        const lodging = { id: "H", lat: 11.94, lon: 108.44 };
        const park = poi("park", { ...DAILY, mon: "08:30-17:00" }, 90);
        const museum = poi("museum", DAILY, 60);
        const edges = [
            { from: "H", to: "park", minutes: 10 },
            { from: "park", to: "museum", minutes: 20 },
            { from: "museum", to: "H", minutes: 15 }
        ];
        const { scheduledDays, meta } = scheduleDays(
            [{ day: 1, lodging, stops: [park, museum] }],
            { days: 1, startDate: "2026-11-02", pace: "balanced" },
            edges
        );
        expect(scheduledDays[0][0]).toMatchObject({ arrive: "08:10", waitMinutes: 20, depart: "10:00", closedViolation: false });
        expect(scheduledDays[0][1]).toMatchObject({ arrive: "10:20", waitMinutes: 0, depart: "11:20", closedViolation: false });
        expect(meta.days[0].bufferMinutes).toBe(108);
    });

    it("shifts day start forward when first stop opens much later to avoid idle wait", () => {
        const lodging = { id: "H", lat: 11.94, lon: 108.44 };
        const afternoonOnly = poi("D", { ...DAILY, mon: "13:00-17:00" }, 90);
        const edges = [{ from: "H", to: "D", minutes: 15 }];
        const { scheduledDays, meta } = scheduleDays(
            [{ day: 1, lodging, stops: [afternoonOnly] }],
            { days: 1, startDate: "2026-11-02", pace: "balanced" },
            edges
        );
        expect(meta.days[0].startTime).toBe("11:00");
        expect(scheduledDays[0][0].waitMinutes).toBeLessThan(180);
    });

    it("flags closedViolation when a stop closes before departure", () => {
        const closedPoi = poi("early_close", { ...DAILY, mon: "07:00-08:30" }, 120);
        const { scheduledDays, meta } = scheduleDays(
            [{ day: 1, lodging: null, stops: [closedPoi] }],
            { days: 1, startDate: "2026-11-02", pace: "balanced" }
        );
        expect(scheduledDays[0][0].closedViolation).toBe(true);
        expect(meta.warnings.some((w) => w.code === "STOP_CLOSED_VIOLATION")).toBe(true);
    });

    it("runs ScheduleStep cleanly on real Ninh Binh POIs", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const nbStops = pois.filter((p) => p.province_id === "ninh_binh" && p.type === "attraction").slice(0, 2);
        const lodging = pois.find((p) => p.province_id === "ninh_binh" && p.type === "lodging");
        const next = new ScheduleStep().run({
            profile: { days: 1, startDate: "2026-12-07", pace: "balanced" },
            orderedDays: [{ day: 1, lodging, stops: nbStops }],
            edges,
            warnings: []
        });
        expect(next.scheduledDays[0]).toHaveLength(2);
        expect(next.scheduledDays[0].every((s) => !s.closedViolation)).toBe(true);
    });
});
