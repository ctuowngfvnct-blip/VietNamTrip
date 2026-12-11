// Đường ngắn nhất giữa mọi cặp POI trong cùng tỉnh bằng Dijkstra (BR §9, task D1).
// edges.json có những cặp "đi thẳng chậm hơn đi vòng" (vi phạm bất đẳng thức tam giác).
// Chạy Dijkstra từ mọi POI rồi trả lại mảng cạnh cùng định dạng edges.json,
// nên 8 bước pipeline phía sau không cần sửa gì.

import { MinHeap } from "./spatialStructures.js";
import { edgePairKey } from "./travelGraph.js";

function compareEntries(a, b) {
    if (a.dist !== b.dist) return a.dist - b.dist;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; // hoà khoảng cách thì so id để luôn tất định
}

/**
 * Dijkstra từ một đỉnh nguồn. Dùng "xoá lười": MinHeap không có thao tác giảm khoá,
 * nên khi tìm được đường ngắn hơn thì push bản ghi mới; bản ghi cũ bị bỏ qua lúc pop.
 * Thời gian O((V + E) log V) vì heap chứa tối đa E bản ghi và log E ≤ 2 log V.
 * @param {Map<string, Array<{to: string, edge: Object}>>} adjacency danh sách kề
 * @param {string} sourceId
 * @param {(edge: Object) => number} weightFn trọng số cạnh, phải ≥ 0
 * @returns {Map<string, {dist: number, prev: string|null}>} chỉ chứa các đỉnh tới được
 */
export function dijkstra(adjacency, sourceId, weightFn) {
    const settled = new Map();
    const bestDist = new Map([[sourceId, 0]]);
    const heap = new MinHeap(compareEntries);
    heap.push({ id: sourceId, dist: 0, prev: null });

    while (heap.size > 0) {
        const cur = heap.pop();
        if (settled.has(cur.id)) continue; // bản ghi cũ: đỉnh này đã chốt với khoảng cách nhỏ hơn
        settled.set(cur.id, { dist: cur.dist, prev: cur.prev });

        for (const { to, edge } of adjacency.get(cur.id) ?? []) {
            if (settled.has(to)) continue;
            const w = weightFn(edge);
            if (!Number.isFinite(w)) continue;
            if (w < 0) throw new RangeError(`Dijkstra cần trọng số không âm, cạnh ${cur.id}-${to} có ${w}`);
            const nextDist = cur.dist + w;
            if (nextDist < (bestDist.get(to) ?? Infinity)) {
                bestDist.set(to, nextDist);
                heap.push({ id: to, dist: nextDist, prev: cur.id });
            }
        }
    }
    return settled;
}

function numberOr0(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Thay thời gian đi thẳng trong edges.json bằng thời gian của đường ngắn nhất (được đi vòng qua POI khác).
 * Chỉ nối POI cùng tỉnh. Cặp không tới được thì không có cạnh, và travelGraph sẽ dùng Haversine như cũ.
 * Thời gian O(V · (V + E) log V) cho mỗi tỉnh, chỉ chạy một lần lúc nạp dữ liệu.
 * @param {Array<Object>} edges cạnh vô hướng { from, to, minutes, km, cost_vnd }
 * @param {Array<Object>} pois cần { id, province_id }
 * @param {{alpha?: number, beta?: number}} [weights] trọng số = alpha × phút + beta × chi phí
 * @returns {Array<{from: string, to: string, minutes: number, km: number, cost_vnd: number, via: string[]}>}
 */
export function buildShortestPathEdges(edges, pois, { alpha = 1, beta = 0 } = {}) {
    const weightFn = (edge) => alpha * numberOr0(edge.minutes) + beta * numberOr0(edge.cost_vnd);
    const provinceOf = new Map((pois ?? []).map((poi) => [poi.id, poi.province_id]));

    // Mỗi cặp chỉ giữ cạnh nhẹ nhất; bỏ cạnh liên tỉnh, cạnh tự vòng và cạnh thiếu số phút.
    const bestEdge = new Map();
    for (const edge of edges ?? []) {
        if (!edge || edge.from === edge.to || !Number.isFinite(edge.minutes)) continue;
        const province = provinceOf.get(edge.from);
        if (province === undefined || province !== provinceOf.get(edge.to)) continue;
        const key = edgePairKey(edge.from, edge.to);
        const prev = bestEdge.get(key);
        if (!prev || weightFn(edge) < weightFn(prev)) bestEdge.set(key, edge);
    }

    // Đồ thị vô hướng: mỗi cạnh được thêm vào danh sách kề của cả hai đầu.
    const adjacency = new Map();
    for (const edge of bestEdge.values()) {
        if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
        if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
        adjacency.get(edge.from).push({ to: edge.to, edge });
        adjacency.get(edge.to).push({ to: edge.from, edge });
    }

    const result = [];
    const sources = [...adjacency.keys()].sort();
    for (const source of sources) {
        const tree = dijkstra(adjacency, source, weightFn);
        for (const target of [...tree.keys()].sort()) {
            if (target <= source) continue; // mỗi cặp vô hướng chỉ xuất một lần
            // Truy vết ngược theo prev từ target về source, cộng dồn số liệu của từng cạnh.
            const path = [target];
            let minutes = 0, km = 0, costVnd = 0;
            for (let node = target; node !== source; node = tree.get(node).prev) {
                const prevNode = tree.get(node).prev;
                const edge = bestEdge.get(edgePairKey(prevNode, node));
                minutes += numberOr0(edge.minutes);
                km += numberOr0(edge.km);
                costVnd += numberOr0(edge.cost_vnd);
                path.push(prevNode);
            }
            path.reverse(); // source, ..., target
            result.push({
                from: source,
                to: target,
                minutes,
                km: Number(km.toFixed(2)),
                cost_vnd: costVnd,
                via: path.slice(1, -1)
            });
        }
    }
    return result;
}
