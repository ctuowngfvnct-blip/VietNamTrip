// Held-Karp có cửa sổ thời gian: thứ tự ngắn nhất đôi khi tới bảo tàng lúc người ta đang khoá cửa.
// Bản gốc nhớ "đường ngắn nhất tới trạng thái (tập đã ghé, điểm cuối)". Bản này nhớ "giờ rời điểm cuối sớm nhất".
// Tới sớm không bao giờ thiệt (cùng lắm là chờ), nên giữ giờ sớm nhất là đủ, đúng nguyên lý tối ưu của quy hoạch động.

import { parseOpeningRanges } from "./openingHours.js";
import { getTravelInfo } from "./travelGraph.js";

const LUNCH_START = 11 * 60 + 30;
const LUNCH_MINUTES = 60;

// Giờ rời điểm nếu tới lúc `arrive`; Infinity nếu hôm đó không còn khung giờ nào ở đủ lâu.
function departureTime(ranges, visit, arrive) {
    for (const r of ranges) {
        const start = Math.max(arrive, r.start);
        if (start + visit <= r.end) return start + visit;
    }
    return Infinity;
}

/**
 * Tìm thứ tự ghé mọi điểm trong giờ mở cửa và xong việc sớm nhất. Trả null nếu không có thứ tự nào.
 * Bữa trưa 60 phút được chèn ở lần chuyển điểm đầu tiên sau 11:30 (xấp xỉ luật của Schedule), nên kết quả phải được
 * bước gọi kiểm lại bằng Schedule thật.
 * O(n^2 * 2^n) thời gian, O(n * 2^n) bộ nhớ, như Held-Karp gốc.
 *
 * @param {object[]} stops - tối đa 15 điểm
 * @param {object|null} lodging
 * @param {{ weekday: string, startMinutes: number, hadLunch?: boolean, edgeIndex: Map, options?: object }} day
 * @returns {object[]|null}
 */
export function solveWithTimeWindows(stops, lodging, { weekday, startMinutes, hadLunch = false, edgeIndex, options = {} }) {
    const nodes = [...stops].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const n = nodes.length;
    const ranges = nodes.map((p) => parseOpeningRanges(p.opening_hours?.[weekday]) ?? []);
    const visit = nodes.map((p) => p.visit_minutes?.short ?? 60);
    const minutes = (a, b) => (a && b ? getTravelInfo(a, b, edgeIndex, options).minutes : 0);
    const size = 1 << n;
    const depart = new Float64Array(size * n).fill(Infinity);
    const ate = new Uint8Array(size * n);
    const parent = new Int8Array(size * n).fill(-1);

    for (let i = 0; i < n; i++) {
        depart[(1 << i) * n + i] = departureTime(ranges[i], visit[i], startMinutes + minutes(lodging, nodes[i]));
        ate[(1 << i) * n + i] = hadLunch ? 1 : 0;
    }
    for (let mask = 1; mask < size; mask++) {
        for (let last = 0; last < n; last++) {
            const from = mask * n + last;
            if (!Number.isFinite(depart[from])) continue;
            for (let next = 0; next < n; next++) {
                if (mask & (1 << next)) continue;
                const travel = minutes(nodes[last], nodes[next]);
                const eatNow = !ate[from] && depart[from] + travel >= LUNCH_START;
                const leave = eatNow ? Math.max(depart[from], LUNCH_START) + LUNCH_MINUTES : depart[from];
                const time = departureTime(ranges[next], visit[next], leave + travel);
                const to = (mask | (1 << next)) * n + next;
                if (time < depart[to] - 1e-9) {
                    depart[to] = time;
                    ate[to] = ate[from] || eatNow ? 1 : 0;
                    parent[to] = last;
                }
            }
        }
    }

    let best = -1;
    let bestEnd = Infinity;
    for (let i = 0; i < n; i++) {
        const end = depart[(size - 1) * n + i] + minutes(nodes[i], lodging);
        if (end < bestEnd - 1e-9) {
            bestEnd = end;
            best = i;
        }
    }
    if (best === -1) return null;
    const order = [];
    for (let mask = size - 1, cur = best; cur !== -1;) {
        order.push(nodes[cur]);
        const prev = parent[mask * n + cur];
        mask ^= 1 << cur;
        cur = prev;
    }
    return order.reverse();
}
