import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dijkstra, buildShortestPathEdges } from "../../src/VietNamTrip.Core/shortestPaths.js";
import { edgePairKey } from "../../src/VietNamTrip.Core/travelGraph.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readData = (name) => JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", name), "utf8"));

// Đồ thị tính tay (docs/algorithms.md): đi thẳng A–C mất 60 phút, đi vòng A–B–C chỉ 20.
const HAND_POIS = ["A", "B", "C", "D"].map((id) => ({ id, province_id: "p" }));
const HAND_EDGES = [
    { from: "A", to: "B", minutes: 10, km: 4, cost_vnd: 40000 },
    { from: "A", to: "C", minutes: 60, km: 30, cost_vnd: 300000 },
    { from: "B", to: "C", minutes: 10, km: 5, cost_vnd: 50000 },
    { from: "B", to: "D", minutes: 40, km: 20, cost_vnd: 200000 },
    { from: "C", to: "D", minutes: 5, km: 2, cost_vnd: 20000 }
];

function toAdjacency(edges) {
    const adj = new Map();
    for (const edge of edges) {
        for (const [a, b] of [[edge.from, edge.to], [edge.to, edge.from]]) {
            if (!adj.has(a)) adj.set(a, []);
            adj.get(a).push({ to: b, edge });
        }
    }
    return adj;
}

// Floyd–Warshall O(V³): thuật toán độc lập dùng làm đáp án đối chiếu.
function floydWarshall(ids, edges) {
    const dist = new Map(ids.map((a) => [a, new Map(ids.map((b) => [b, a === b ? 0 : Infinity]))]));
    for (const e of edges) {
        const w = Math.min(dist.get(e.from).get(e.to), e.minutes);
        dist.get(e.from).set(e.to, w);
        dist.get(e.to).set(e.from, w);
    }
    for (const k of ids) for (const i of ids) for (const j of ids) {
        const viaK = dist.get(i).get(k) + dist.get(k).get(j);
        if (viaK < dist.get(i).get(j)) dist.get(i).set(j, viaK);
    }
    return dist;
}

describe("dijkstra", () => {
    it("tính đúng dist và prev trên đồ thị 4 đỉnh tính tay", () => {
        const tree = dijkstra(toAdjacency(HAND_EDGES), "A", (e) => e.minutes);
        expect(tree.get("A")).toEqual({ dist: 0, prev: null });
        expect(tree.get("B")).toEqual({ dist: 10, prev: "A" });
        expect(tree.get("C")).toEqual({ dist: 20, prev: "B" }); // đi vòng thắng đi thẳng (60)
        expect(tree.get("D")).toEqual({ dist: 25, prev: "C" }); // A–B–C–D thắng A–B–D (50)
    });

    it("không trả về đỉnh không tới được", () => {
        const adj = toAdjacency([...HAND_EDGES, { from: "E", to: "F", minutes: 3 }]);
        const tree = dijkstra(adj, "A", (e) => e.minutes);
        expect(tree.has("E")).toBe(false);
        expect(tree.has("F")).toBe(false);
        expect(tree.size).toBe(4);
    });

    it("báo lỗi khi có trọng số âm", () => {
        const adj = toAdjacency([{ from: "A", to: "B", minutes: -5 }]);
        expect(() => dijkstra(adj, "A", (e) => e.minutes)).toThrow(RangeError);
    });
});

describe("buildShortestPathEdges", () => {
    it("thay cạnh đi thẳng chậm bằng đường vòng, cộng dồn phút/km/tiền và ghi via", () => {
        const result = buildShortestPathEdges(HAND_EDGES, HAND_POIS);
        const byPair = new Map(result.map((e) => [edgePairKey(e.from, e.to), e]));
        expect(result).toHaveLength(6); // C(4, 2) cặp
        expect(byPair.get("A|C")).toEqual({ from: "A", to: "C", minutes: 20, km: 9, cost_vnd: 90000, via: ["B"] });
        expect(byPair.get("A|D")).toMatchObject({ minutes: 25, via: ["B", "C"] });
        expect(byPair.get("A|B")).toMatchObject({ minutes: 10, via: [] });
    });

    it("không nối hai tỉnh khác nhau và bỏ qua cặp không tới được", () => {
        const pois = [...HAND_POIS, { id: "X", province_id: "q" }, { id: "Y", province_id: "p" }];
        const edges = [...HAND_EDGES, { from: "A", to: "X", minutes: 1, km: 1, cost_vnd: 0 }];
        const result = buildShortestPathEdges(edges, pois);
        expect(result.some((e) => e.from === "X" || e.to === "X")).toBe(false);
        expect(result.some((e) => e.from === "Y" || e.to === "Y")).toBe(false);
    });

    it("beta > 0 thì chọn đường rẻ tiền hơn thay vì nhanh hơn", () => {
        const edges = [
            { from: "A", to: "C", minutes: 30, km: 10, cost_vnd: 0 },
            { from: "A", to: "B", minutes: 10, km: 5, cost_vnd: 100000 },
            { from: "B", to: "C", minutes: 10, km: 5, cost_vnd: 100000 }
        ];
        const pois = ["A", "B", "C"].map((id) => ({ id, province_id: "p" }));
        const fast = buildShortestPathEdges(edges, pois).find((e) => e.from === "A" && e.to === "C");
        const cheap = buildShortestPathEdges(edges, pois, { alpha: 0, beta: 1 }).find((e) => e.from === "A" && e.to === "C");
        expect(fast).toMatchObject({ minutes: 20, via: ["B"] });
        expect(cheap).toMatchObject({ minutes: 30, via: [] });
    });

    it("khớp với Floyd–Warshall trên Lâm Đồng thật", () => {
        const pois = readData("pois.json").filter((p) => p.province_id === "lam_dong");
        const ids = pois.map((p) => p.id);
        const idSet = new Set(ids);
        const edges = readData("edges.json").filter((e) => idSet.has(e.from) && idSet.has(e.to));
        const fw = floydWarshall(ids, edges);
        const result = buildShortestPathEdges(edges, pois);

        expect(result).toHaveLength((ids.length * (ids.length - 1)) / 2);
        for (const e of result) {
            expect(e.minutes).toBe(fw.get(e.from).get(e.to));
        }
    });

    it("sau xử lý không còn bộ ba nào vi phạm bất đẳng thức tam giác (cả 34 tỉnh)", () => {
        const pois = readData("pois.json");
        const raw = readData("edges.json");
        const countViolations = (edges) => {
            const minutes = new Map(edges.map((e) => [edgePairKey(e.from, e.to), e.minutes]));
            const byProvince = new Map();
            for (const p of pois) {
                if (!byProvince.has(p.province_id)) byProvince.set(p.province_id, []);
                byProvince.get(p.province_id).push(p.id);
            }
            let count = 0;
            for (const ids of byProvince.values()) {
                for (const a of ids) for (const b of ids) for (const c of ids) {
                    if (a === b || b === c || a === c) continue;
                    const ab = minutes.get(edgePairKey(a, b));
                    const bc = minutes.get(edgePairKey(b, c));
                    const ac = minutes.get(edgePairKey(a, c));
                    if (ab !== undefined && bc !== undefined && ac !== undefined && ab + bc < ac) count++;
                }
            }
            return count;
        };

        expect(countViolations(raw)).toBeGreaterThan(0); // dữ liệu gốc có vi phạm
        expect(countViolations(buildShortestPathEdges(raw, pois))).toBe(0);
    }, 30_000);
});
