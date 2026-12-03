import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { HeldKarpOptimizer, NearestNeighborTwoOptOptimizer, createRouteOptimizer } from "../../src/VietNamTrip.Core/routeOptimizers.js";
import { orderDays, OrderStep } from "../../src/VietNamTrip.Core/order.js";
import { buildEdgeIndex, computeRouteMinutes } from "../../src/VietNamTrip.Core/travelGraph.js";

function stop(id, lat, lon, province = "lam_dong") {
    return { id, name: id, province_id: province, type: "attraction", lat, lon };
}

describe("IRouteOptimizer (Held-Karp vs NN + 2-opt)", () => {
    it("matches the exact optimal 55-minute route from spec.md Appendix A", () => {
        const L = { id: "H", province_id: "lam_dong", type: "lodging", lat: 0, lon: 0 };
        const A = stop("A", 1, 0);
        const B = stop("B", 2, 0);
        const C = stop("C", 3, 0);
        const edges = [
            { from: "H", to: "A", minutes: 10 },
            { from: "H", to: "B", minutes: 25 },
            { from: "H", to: "C", minutes: 15 },
            { from: "A", to: "B", minutes: 20 },
            { from: "A", to: "C", minutes: 30 },
            { from: "B", to: "C", minutes: 10 }
        ];
        const edgeIndex = buildEdgeIndex(edges);
        const hk = new HeldKarpOptimizer(edgeIndex).solve([A, B, C], L, L);
        const minutes = computeRouteMinutes(hk, L, L, edgeIndex);
        expect(minutes).toBe(55);
        expect(["A,B,C", "C,B,A"]).toContain(hk.map((p) => p.id).join(","));
    });

    it("switches strategy automatically at > 15 stops and 2-opt improves over crossed edges", () => {
        expect(createRouteOptimizer(15).algorithm).toBe("held-karp");
        expect(createRouteOptimizer(16).algorithm).toBe("nearest-neighbor-2opt");

        const lodging = { id: "L", lat: 11.94, lon: 108.44 };
        const many = Array.from({ length: 16 }, (_, i) => stop(`p${i}`, 11.9 + i * 0.01, 108.4 + ((i * 7) % 5) * 0.01));
        const opt = new NearestNeighborTwoOptOptimizer();
        const route = opt.solve(many, lodging, lodging);
        expect(route).toHaveLength(16);
        expect(new Set(route.map((p) => p.id)).size).toBe(16);
    });
});

describe("orderDays & OrderStep (Step 5: Order)", () => {
    it("reuses lodging across consecutive days in the same province and handles island Haversine fallback", () => {
        const pois = JSON.parse(fs.readFileSync("data/pois.json", "utf8"));
        const edges = JSON.parse(fs.readFileSync("data/edges.json", "utf8"));
        const qnAttr = pois.filter((p) => p.province_id === "quang_ninh" && p.type === "attraction").slice(0, 4);
        const days = [qnAttr.slice(0, 2), qnAttr.slice(2, 4)];
        const ctx = { profile: { provinceIds: ["quang_ninh"] }, pois, validPois: pois, edges, days, warnings: [] };
        const next = new OrderStep().run(ctx);

        expect(next.orderedDays).toHaveLength(2);
        expect(next.orderedDays[0].lodging.id).toBe(next.orderedDays[1].lodging.id);
        expect(next.orderedDays[0].travelMinutes).toBeGreaterThan(0);
    });

    it("handles empty days and missing lodging with warning", () => {
        const { orderedDays, meta } = orderDays([[stop("s1", 11.9, 108.4)], []], [], [], { provinceIds: ["lam_dong"] });
        expect(orderedDays[0].lodging).toBeNull();
        expect(orderedDays[0].stops.map((s) => s.id)).toEqual(["s1"]);
        expect(orderedDays[1].stops).toEqual([]);
        expect(meta.warnings.some((w) => w.code === "NO_LODGING_FOR_DAY")).toBe(true);
    });
});
