import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { groupPois, GroupStep } from "../../src/VietNamTrip.Core/group.js";
import { filterPois } from "../../src/VietNamTrip.Core/filter.js";
import { scorePois } from "../../src/VietNamTrip.Core/score.js";
import { selectPois } from "../../src/VietNamTrip.Core/knapsackSelector.js";

function makePoi(id, lat, lon, shortMin = 90) {
    return { id, name: id, province_id: "lam_dong", type: "attraction", lat, lon, visit_minutes: { short: shortMin, long: shortMin * 2 } };
}

describe("groupPois (Step 4: Group)", () => {
    it("separates geographically distant clusters deterministically", () => {
        const pois = [
            makePoi("near_1", 11.94, 108.44),
            makePoi("near_2", 11.95, 108.45),
            makePoi("far_1", 20.95, 107.03),
            makePoi("far_2", 20.96, 107.04)
        ];
        const first = groupPois(pois, { days: 2, pace: "balanced" });
        const second = groupPois([...pois].reverse(), { days: 2, pace: "balanced" });

        expect(first.days).toHaveLength(2);
        const ids1 = first.days.map((d) => d.map((p) => p.id).sort());
        const ids2 = second.days.map((d) => d.map((p) => p.id).sort());
        expect(ids2).toEqual(ids1);
        expect([...ids1].sort()).toEqual([["far_1", "far_2"], ["near_1", "near_2"]]);
    });

    it("rebalances when a cluster exceeds maxTravelMinutes using edges.json", () => {
        const pois = [
            makePoi("a", 11.94, 108.44),
            makePoi("b", 11.95, 108.45),
            makePoi("c", 12.10, 108.60),
            makePoi("d", 12.30, 108.80)
        ];
        const edges = [
            { from: "a", to: "b", minutes: 10 },
            { from: "b", to: "c", minutes: 130 },
            { from: "a", to: "c", minutes: 135 },
            { from: "c", to: "d", minutes: 20 }
        ];
        const { days, meta } = groupPois(pois, { days: 2, pace: "relaxed" }, edges);
        expect(meta.clusterTravelMinutes.every((m) => m <= 120)).toBe(true);
        expect(days.flat().map((p) => p.id).sort()).toEqual(["a", "b", "c", "d"]);
    });

    it("pads empty days and emits FEWER_POIS_THAN_DAYS warning", () => {
        const { days, meta } = groupPois([makePoi("only_one", 11.94, 108.44)], { days: 3, pace: "balanced" });
        expect(days).toHaveLength(3);
        expect(days.filter((d) => d.length === 0)).toHaveLength(2);
        expect(meta.warnings.some((w) => w.code === "FEWER_POIS_THAN_DAYS")).toBe(true);
    });

    it("runs cleanly on real Quang Ninh + Ninh Binh data via GroupStep", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const contextRecords = JSON.parse(fs.readFileSync("data/context.json", "utf8"));
        const profile = {
            days: 3, startDate: "2026-12-10", budgetVnd: 8000000,
            provinceIds: ["quang_ninh", "ninh_binh"], interests: ["nature", "culture"],
            groupTypes: ["friends"], headcount: 2, pace: "balanced", mustVisit: ["dao_co_to"]
        };
        const { validPois } = filterPois(pois, profile);
        const { scores } = scorePois(validPois, profile, contextRecords);
        const { selected } = selectPois(validPois, scores, profile);
        const next = new GroupStep().run({ profile, selected, edges, warnings: [] });

        expect(next.days).toHaveLength(3);
        expect(next.days.flat().length).toBe(selected.length);
    });

    it("rebalances clusters exceeding poisPerDay[1] when other days have room", () => {
        const pois = [
            makePoi("n1", 11.940, 108.440, 60),
            makePoi("n2", 11.941, 108.441, 60),
            makePoi("n3", 11.942, 108.442, 60),
            makePoi("n4", 11.943, 108.443, 60),
            makePoi("f1", 11.960, 108.460, 60)
        ];
        const { days } = groupPois(pois, { days: 2, pace: "relaxed" });
        expect(days.every((d) => d.length <= 3)).toBe(true);
    });
});
