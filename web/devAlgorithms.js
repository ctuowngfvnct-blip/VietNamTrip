// Danh mục mọi thuật toán và cấu trúc dữ liệu có trong src/VietNamTrip.Core, dùng cho trang hậu trường.
// - facts(ctx): số liệu thật của chuyến vừa lập (ctx.result lấy từ /api/plan).
// - measure(ctx): chạy CHÍNH module trong Core với cỡ dữ liệu tăng dần. "run" là hàm cần bấm giờ.
// File không đụng tới HTML nên test được bằng Vitest.
import { filterPois } from "../src/VietNamTrip.Core/filter.js";
import { solveKnapsackDP } from "../src/VietNamTrip.Core/knapsackDp.js";
import { computeCapacityMinutes } from "../src/VietNamTrip.Core/knapsackSelector.js";
import { groupPois } from "../src/VietNamTrip.Core/group.js";
import { HeldKarpOptimizer, NearestNeighborTwoOptOptimizer } from "../src/VietNamTrip.Core/routeOptimizers.js";
import { scheduleDays } from "../src/VietNamTrip.Core/schedule.js";
import { buildShortestPathEdges } from "../src/VietNamTrip.Core/shortestPaths.js";
import { PrefixTrie, normalizeViText, topKNearest } from "../src/VietNamTrip.Core/spatialStructures.js";
import { buildEdgeIndex, computeRouteMinutes, edgePairKey, getTravelInfo } from "../src/VietNamTrip.Core/travelGraph.js";

export const DEFAULT_PROFILE = { startDate: "2026-12-25", days: 3, pace: "balanced", provinceIds: ["lam_dong"] };

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const visitable = (pois) => pois.filter((p) => ["attraction", "experience"].includes(p.type) && p.visit_minutes?.short > 0);
const steps = (max, count = 6) => [...new Set(Array.from({ length: count }, (_, i) => Math.round((max * (i + 1)) / count)))];
const inProvince = (ctx) => ctx.pois.filter((p) => p.province_id === ctx.profile.provinceIds[0]).sort(byId);

function greedyKnapsack(items, capacity) {
  let left = capacity;
  return [...items].sort((a, b) => b.score / b.weight - a.score / a.weight)
    .filter((it) => it.weight <= left && ((left -= it.weight), true));
}

export const ALGORITHMS = [
  {
    id: "dijkstra", part: "Chuẩn bị dữ liệu", name: "Dijkstra", file: "shortestPaths.js",
    problem: "Đi thẳng từ A tới B có khi lâu hơn ghé qua C. Cần biết đường nhanh nhất thật sự giữa mọi cặp điểm trong tỉnh.",
    how: "Từ một điểm, luôn đi tiếp tới điểm đang gần nhất mà chưa chốt. Điểm nào được chốt thì không thể có đường nhanh hơn nữa.",
    structure: "Danh sách kề (Map) để biết từ một điểm đi được đâu; min-heap để lấy ngay điểm gần nhất.",
    time: "O(V · (V + E) log V) cho mỗi tỉnh", space: "O(V + E)",
    why: "Floyd-Warshall O(V³) viết ngắn hơn, nhưng Dijkstra dùng lại được min-heap có sẵn và lợi hơn khi đồ thị thưa.",
    facts: (c) => {
      const local = localShortest(c);
      return [`Tỉnh đang xét có ${inProvince(c).length} điểm và ${local.length} cặp nối được với nhau.`,
        `${local.filter((e) => e.via.length > 0).length} cặp đi vòng qua điểm khác nhanh hơn đi thẳng.`];
    },
    measure: (c) => {
      const pois = inProvince(c);
      return { xLabel: "số điểm trong tỉnh", sizes: steps(pois.length), series: [{ name: "Dijkstra mọi cặp", run: (n) => {
        const part = pois.slice(0, n), ids = new Set(part.map((p) => p.id));
        const edges = c.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
        return () => buildShortestPathEdges(edges, part);
      } }] };
    },
  },
  {
    id: "hash", part: "Chuẩn bị dữ liệu", name: "Bảng băm (Map) tra đường đi", file: "travelGraph.js",
    problem: "Mọi bước phía sau đều hỏi liên tục: từ A tới B mất bao lâu?",
    how: "Ghép hai tên điểm thành một chìa khoá rồi tra thẳng, giống tra số trang ở mục lục thay vì lật từng trang.",
    structure: "Map, khoá là cặp id đã sắp thứ tự nên A→B và B→A dùng chung một ô.",
    time: "Dựng O(E), mỗi lần tra trung bình O(1)", space: "O(E)",
    why: "Dò mảng thì mỗi lần hỏi phải đọc tới O(E) cạnh. Ma trận V × V cũng tra O(1) nhưng tốn chỗ cho các cặp khác tỉnh không có cạnh.",
    facts: (c) => [`Dữ liệu gốc có ${c.edges.length.toLocaleString("vi-VN")} cạnh cho ${c.pois.length} điểm.`],
    measure: (c) => ({ xLabel: "số cạnh, đo 50 lần tra", sizes: steps(c.edges.length), series: [
      { name: "Map", run: (n) => { const m = buildEdgeIndex(c.edges.slice(0, n)), q = sample(c.edges, n); return () => q.map((e) => m.get(edgePairKey(e.from, e.to))); } },
      { name: "Dò mảng", run: (n) => { const a = c.edges.slice(0, n), q = sample(c.edges, n); return () => q.map((e) => a.find((x) => x.from === e.from && x.to === e.to)); } },
    ] }),
  },
  {
    id: "filter", part: "Tám bước lập lịch", name: "1. Filter: lọc tuyến tính", file: "filter.js",
    problem: "Gạch bỏ chỗ chắc chắn không đi được: đóng cửa cả chuyến, không hợp trẻ em, nằm trong danh sách tránh.",
    how: "Đi qua từng điểm một lần, điểm nào phạm luật thì bỏ và ghi lại lý do.",
    structure: "Set cho danh sách tránh, tỉnh đã chọn, nhóm đi cùng: hỏi có trong danh sách không là O(1).",
    time: "O(P · d), P là số điểm, d là số ngày đi (tối đa 7 thứ trong tuần)", space: "O(P)",
    why: "Phải nhìn mỗi điểm ít nhất một lần nên không thể nhanh hơn O(P).",
    facts: ({ result: r }) => r && [`Giữ ${r.validPois.length} điểm, bỏ ${r.rejected.length} điểm.`, topReasons(r.rejected)],
    measure: (c) => ({ xLabel: "số điểm", sizes: steps(c.pois.length), series: [{ name: "Filter", run: (n) => { const a = c.pois.slice(0, n); return () => filterPois(a, c.profile); } }] }),
  },
  {
    id: "score", part: "Tám bước lập lịch", name: "2. Score: tổng có trọng số", file: "score.js",
    problem: "Trong những chỗ còn lại, chỗ nào đáng đi hơn với riêng người này?",
    how: "Chấm sáu mặt: hợp sở thích, hợp nhóm, đúng mùa, nổi tiếng, được đánh sao, trừ điểm giá. Nhân với trọng số rồi cộng lại.",
    structure: "Map từ id sang điểm, nhờ đó các bước sau lấy điểm của một địa điểm trong O(1).",
    time: "O(P · d), d là số ngày đi", space: "O(P)",
    why: "Máy học cần dữ liệu người dùng mà nhóm chưa có. Tổng có trọng số thì giải thích được từng điểm.",
    facts: ({ result: r }) => r?.scores && scoreFacts(r),
    noMeasure: "Module này đọc file cấu hình trên máy chủ nên không chạy lại trong trình duyệt được.",
  },
  {
    id: "knapsack", part: "Tám bước lập lịch", name: "3. Select: knapsack 0/1", file: "knapsackDp.js",
    problem: "Vali chỉ chứa được một số phút. Nhét những điểm nào để tổng điểm Score lớn nhất?",
    how: "Với mỗi điểm và mỗi sức chứa, so hai khả năng lấy hoặc bỏ rồi ghi lại cái tốt hơn. Vali chỉ tính phút tham quan, chưa tính đi đường và ăn uống, nên bước này thường chọn dư. Phần dư thành đồ dự phòng cho Validate.",
    structure: "Mảng dp một chiều theo phút, và bảng đánh dấu lấy hay bỏ để lần ngược ra danh sách đã chọn.",
    time: "O(n · W), W là số phút", space: "O(n · W) cho bảng đánh dấu",
    why: "Tham lam nhanh hơn nhưng có thể chọn hụt. Thử hết mọi cách thì tốn 2ⁿ.",
    facts: ({ result: r }) => r?.selectionMeta && [
      `Sức chứa ${r.selectionMeta.capacityMinutes} phút, đã dùng ${r.selectionMeta.usedMinutes} phút.`,
      `Chọn ${r.selected.length} điểm, tổng Score ${r.selectionMeta.totalScore.toFixed(2)}.`],
    measure: (c) => {
      const items = visitable(c.pois).map((poi) => ({ poi, weight: Math.round(poi.visit_minutes.short), score: poi.popularity || 0.5 }));
      const W = computeCapacityMinutes(c.profile);
      return { xLabel: "số điểm ứng viên", sizes: steps(items.length), note: "Phép đo này dùng độ nổi tiếng thay cho Score.", series: [
        { name: "Quy hoạch động", run: (n) => () => solveKnapsackDP(items.slice(0, n), W) },
        { name: "Tham lam", run: (n) => () => greedyKnapsack(items.slice(0, n), W) },
      ] };
    },
  },
  {
    id: "kmeans", part: "Tám bước lập lịch", name: "4. Group: k-means", file: "group.js, groupBalance.js",
    problem: "Chia các điểm đã chọn ra từng ngày sao cho chỗ gần nhau đi cùng ngày.",
    how: "Đặt mỗi ngày một tâm, điểm nào gần tâm nào thì về ngày đó, dời tâm vào giữa nhóm rồi lặp lại. Sau đó chuyển bớt điểm nếu có ngày quá tải.",
    structure: "Mảng các nhóm. Tâm đầu tiên chọn theo điểm xa nhất chứ không ngẫu nhiên, nên chạy lại vẫn ra kết quả cũ.",
    time: "O(t · n · k) cho k-means (t ≤ 20 vòng), cộng phần cân bằng", space: "O(n + k)",
    why: "K-means ngẫu nhiên có thể ra lịch khác nhau mỗi lần bấm, trái yêu cầu cùng input cùng output.",
    facts: ({ result: r }) => r?.days && [`Số điểm mỗi ngày sau cùng: ${r.days.map((d) => d.length).join(", ")}.`],
    measure: (c) => {
      const a = visitable(c.pois);
      return { xLabel: "số điểm cần chia", sizes: [10, 20, 30, 40, 50, 60], series: [{ name: `Chia ${c.profile.days} ngày`, run: (n) => () => groupPois(a.slice(0, n), c.profile, []) }] };
    },
  },
  {
    id: "tsp", part: "Tám bước lập lịch", name: "5. Order: người bán hàng (TSP)", file: "order.js, routeOptimizers.js",
    problem: "Rời khách sạn, ghé hết các điểm trong ngày rồi quay về. Đi theo thứ tự nào tốn ít thời gian nhất?",
    how: "Tới 15 điểm: Held-Karp, nhớ đường ngắn nhất cho từng tập điểm đã ghé. Trên 15: đi tới điểm gần nhất trước, rồi 2-opt gỡ những đoạn đi vòng.",
    structure: "Bitmask: một số nguyên ghi các điểm đã ghé, mỗi bit là một điểm. Bảng dp theo (tập điểm, điểm cuối).",
    time: "Held-Karp O(n² · 2ⁿ); 2-opt O(n³) mỗi vòng theo cách viết hiện tại", space: "Held-Karp O(n · 2ⁿ); 2-opt O(n)",
    why: "Thử hết mọi thứ tự tốn n!. Mỗi ngày hiếm khi quá 15 điểm nên dùng được cách chính xác.",
    facts: ({ result: r }) => r?.orderedDays && r.orderedDays.map((d) => `Ngày ${d.day}: ${d.stops.length} điểm, ${d.travelMinutes} phút đi đường, ${d.algorithm === "held-karp" ? "Held-Karp" : "NN + 2-opt"}.`),
    measure: (c) => {
      const all = inProvince(c), hotel = all.find((p) => p.type === "lodging") ?? null, stops = all.filter((p) => p !== hotel);
      const index = buildEdgeIndex(localShortest(c));
      const hk = new HeldKarpOptimizer(index), nn = new NearestNeighborTwoOptOptimizer(index);
      const sizes = [4, 6, 8, 10, 12, 14, 15].filter((n) => n <= stops.length), top = stops.slice(0, sizes.at(-1));
      const [a, b] = [hk, nn].map((o) => computeRouteMinutes(o.solve(top, hotel, hotel), hotel, hotel, index));
      return { xLabel: "số điểm trong ngày", sizes, note: `Với ${top.length} điểm: Held-Karp ra ${a} phút đi đường, NN + 2-opt ra ${b} phút.`, series: [
        { name: "Held-Karp", run: (n) => () => hk.solve(stops.slice(0, n), hotel, hotel) },
        { name: "NN + 2-opt", run: (n) => () => nn.solve(stops.slice(0, n), hotel, hotel) },
      ] };
    },
  },
  {
    id: "schedule", part: "Tám bước lập lịch", name: "6. Schedule: xếp giờ tham lam", file: "schedule.js",
    problem: "Đã có thứ tự đi, giờ cần biết mấy giờ tới, mấy giờ rời, có phải chờ mở cửa không.",
    how: "Đi lần lượt từng điểm với một chiếc đồng hồ: cộng giờ đi đường, chờ nếu chưa mở cửa, cộng giờ tham quan.",
    structure: "Mảng theo ngày; Map giờ đi đường ở trên.",
    time: "O(m), m là tổng số điểm trong lịch", space: "O(m)",
    why: "Thứ tự đã được TSP chốt, nên chỉ cần đi một lượt, không phải thử lại.",
    facts: ({ result: r }) => r?.scheduledDays && [`Tổng thời gian chờ mở cửa: ${r.scheduledDays.flat().reduce((s, x) => s + x.waitMinutes, 0)} phút.`],
    measure: (c) => {
      const a = visitable(c.pois);
      return { xLabel: "số điểm trong một ngày", sizes: [10, 50, 100, 150, 200, 250], series: [{ name: "Schedule", run: (n) => { const d = [{ day: 1, lodging: null, stops: a.slice(0, n) }]; return () => scheduleDays(d, { ...c.profile, days: 1 }, []); } }] };
    },
  },
  {
    id: "heap", part: "Tám bước lập lịch", name: "7. Attach: top-K bằng heap", file: "attachSections.js, spatialStructures.js",
    problem: "Tìm vài quán ăn, bệnh viện, nhà thuốc gần nhất với mỗi chặng.",
    how: "Chỉ giữ K chỗ gần nhất đã thấy, chỗ xa nhất nằm trên đỉnh. Gặp chỗ gần hơn thì đá chỗ trên đỉnh ra.",
    structure: "Heap nhị phân kích thước K, lưu trong mảng: con của ô i nằm ở ô 2i + 1 và 2i + 2.",
    time: "O(P log K)", space: "O(K)",
    why: "Sắp xếp hết tốn O(P log P) chỉ để lấy vài phần tử đầu.",
    facts: ({ result: r }) => r?.plan && [`Đã gắn ${r.plan.food.flatMap((d) => d.meals).filter((m) => m.chosen).length} bữa ăn cho ${r.plan.food.length} ngày.`],
    measure: (c) => {
      const fly = (a, b) => getTravelInfo(a, b);
      return { xLabel: "số chỗ phải xét, lấy 3 chỗ gần nhất", sizes: steps(c.pois.length), series: [
        { name: "Heap cỡ K", run: (n) => { const a = c.pois.slice(0, n); return () => topKNearest(a[0], a, 3, fly); } },
        { name: "Sắp xếp hết", run: (n) => { const a = c.pois.slice(0, n); return () => a.slice(1).map((poi) => ({ poi, ...fly(a[0], poi) })).sort((x, y) => x.minutes - y.minutes).slice(0, 3); } },
      ] };
    },
  },
  {
    id: "explain", part: "Tám bước lập lịch", name: "7. Attach: câu lý do", file: "explain.js",
    problem: "Nói cho người dùng biết vì sao một điểm được chọn.",
    how: "Tách điểm Score ra từng phần, lấy hai phần đóng góp nhiều nhất rồi chuyển thành lời.",
    structure: "Mảng 4 phần tử, sắp giảm dần; bằng nhau thì theo thứ tự cố định I, G, S, R.",
    time: "O(1) mỗi điểm, O(m) cả lịch", space: "O(1) mỗi điểm",
    why: "Viết luật giải thích riêng thì sẽ có lúc lời giải thích khác với lý do thuật toán thật sự dùng.",
    facts: ({ result: r }) => { const s = r?.plan?.activities.flatMap((d) => d.stops); return s && [`${s.length} điểm có ${new Set(s.map((x) => x.explainReason)).size} câu lý do khác nhau.`]; },
    noMeasure: "Mỗi điểm chỉ sắp 4 phần tử nên thời gian không tăng theo dữ liệu, đo không nói lên gì.",
  },
  {
    id: "validate", part: "Tám bước lập lịch", name: "8. Validate: kiểm tra, tỉa, thêm lại", file: "validate.js, restore.js",
    problem: "Bảo đảm lịch trả ra không phạm luật nào: giờ mở cửa, giờ đi đường, ngân sách.",
    how: "Lượt tỉa: có lỗi thì bỏ điểm gây lỗi hoặc điểm Score thấp nhất, tính lại từ bước 5, lặp tới khi sạch. Lượt thêm lại: thử đưa từng điểm đã bỏ về ngày còn chỗ, điểm Score cao trước, chỉ nhận khi cả lịch vẫn sạch.",
    structure: "Set các điểm đã đánh sao, là những điểm không được tự ý bỏ. Danh sách điểm đã bỏ, sắp theo Score để thử lại.",
    time: "Tốt nhất O(m). Xấu nhất r lần tính lại khi tỉa, cộng tối đa r · d lần khi thêm lại (r là số điểm bị bỏ, d là số ngày, trần 400 lần)", space: "O(m) cộng phần của Order",
    why: "Tìm cách bỏ ít điểm nhất một cách chính xác phải thử tới 2ʳ tổ hợp. Chỉ tỉa thôi thì bỏ quá tay, vì điểm bỏ sớm có thể lại vừa sau khi bỏ điểm khác. Hai lượt tham lam vẫn là gần đúng, nhưng nhanh và luôn dừng.",
    facts: ({ result: r }) => r?.validation && [
      repairText(r),
      ...count(repairs(r, "PRUNED_POI").map((a) => REASON[a.reason] ?? a.reason)).map(([k, n]) => `Bỏ ${n} điểm vì ${k}.`),
      ...repairs(r, "RESTORED_POI").map((a) => `Thêm lại ${r.selected.find((p) => p.id === a.poiId)?.name ?? a.poiId} vào ngày ${a.day}.`)],
    noMeasure: "Module này gọi lại bước Attach, vốn cần file cấu hình trên máy chủ, nên không chạy lại trong trình duyệt được.",
  },
  {
    id: "relax", part: "Ngoài tám bước", name: "Nới lỏng ràng buộc", file: "relaxation.js",
    problem: "Không lập được lịch thì nên nhượng bộ điều gì trước?",
    how: "Nhượng bộ dần theo thứ tự định sẵn: chế độ ăn, nhịp độ, rồi sở thích cuối. Được là dừng ngay.",
    structure: "Danh sách các bước nới, đi từ đầu tới cuối.",
    time: "Tối đa 6 lần chạy cả tám bước", space: "O(số tỉnh), ngoài kết quả của tám bước",
    why: "Thử hết 16 tổ hợp vừa chậm vừa mất thứ tự ưu tiên mà quy định đã đặt ra.",
    facts: ({ result: r }) => r && [`Chuyến này nới ${(r.relaxations ?? []).filter((x) => !x.skipped).length} lần.`],
    noMeasure: "Thời gian bằng số lần nới nhân thời gian chạy tám bước.",
  },
  {
    id: "trie", part: "Ngoài tám bước", name: "Trie tìm tên địa điểm", file: "spatialStructures.js",
    problem: "Gõ vài chữ đầu, không dấu cũng được, là ra tên địa điểm.",
    how: "Mỗi chữ cái là một ngã rẽ. Gõ tới đâu đi tới đó, không phải đọc hết danh sách tên.",
    structure: "Cây tiền tố, mỗi nút là một Map từ chữ cái sang nút con.",
    time: "Tìm O(L + phần cây bên dưới), L là số chữ đã gõ", space: "O(tổng số chữ cái đã lưu)",
    why: "Dò từng tên thì càng nhiều địa điểm càng chậm.",
    facts: () => ["Đã viết và có test, nhưng giao diện chưa có ô tìm kiếm nào dùng tới."],
    measure: (c) => ({ xLabel: "số địa điểm, tìm chữ “chua”", sizes: steps(c.pois.length), series: [
      { name: "Trie", run: (n) => { const t = new PrefixTrie(); c.pois.slice(0, n).forEach((p) => t.insertWordSuffixes(p.name, p)); return () => t.searchPrefix("chua"); } },
      { name: "Dò từng tên", run: (n) => { const names = c.pois.slice(0, n).map((p) => ` ${normalizeViText(p.name)}`); return () => names.filter((x) => x.includes(" chua")).slice(0, 10); } },
    ] }),
  },
  {
    id: "puzzle", part: "Trò chơi", name: "Xáo hình và đếm nghịch thế", file: "puzzle.js",
    problem: "Xáo tranh ghép 3 × 3 nhưng phải bảo đảm luôn giải được.",
    how: "Xáo kiểu Fisher-Yates, rồi đếm số cặp mảnh đứng ngược thứ tự. Nếu số cặp lẻ thì đổi chỗ hai mảnh để thành chẵn.",
    structure: "Mảng 9 ô, số 0 là ô trống.",
    time: "O(n²) để đếm; n luôn là 9 nên coi như O(1)", space: "O(n)",
    why: "Xáo tuỳ ý thì một nửa số cách xếp không bao giờ giải được.",
    facts: () => ["Có 9! = 362.880 cách xếp, đúng một nửa (181.440) giải được."],
    noMeasure: "Tranh luôn có 9 ô nên thời gian không đổi.",
  },
  {
    id: "sets", part: "Trò chơi", name: "Set cho mở khoá và đánh sao", file: "progress.js, wishlist.js",
    problem: "Tỉnh này đã giải xong chưa? Điểm này đã đánh sao chưa?",
    how: "Bỏ các id vào một tập hợp rồi hỏi có hay không. Tập hợp cũng tự loại id trùng.",
    structure: "Set trong lúc tính; lưu xuống trình duyệt thành mảng JSON.",
    time: "Mỗi lần hỏi trung bình O(1)", space: "O(số id)",
    why: "Danh sách sao tối đa 30 nên dò mảng vẫn nhanh. Set được chọn vì gọn và chống trùng, không phải vì tốc độ.",
    facts: () => ["Danh sách Muốn đi tối đa 30 điểm."],
    noMeasure: "Dữ liệu quá nhỏ (5 tỉnh, 30 sao) để thấy khác biệt.",
  },
];

const REASON = { DAY_TRAVEL_EXCEEDED: "đi đường quá lâu", DAY_POI_LIMIT_EXCEEDED: "quá nhiều điểm trong ngày", DAY_ACTIVE_TIME_EXCEEDED: "quá giờ hoạt động trong ngày", CLOSED_VIOLATION: "trúng giờ đóng cửa", BUDGET_EXCEEDED: "vượt ngân sách" };
const REJECT = { CLOSED_ALL_TRIP: "đóng cửa cả chuyến", MISSING_FIELD: "thiếu thông tin", CHILD_SAFETY: "không hợp trẻ nhỏ", SENIOR_SAFETY: "không hợp người lớn tuổi", PET_UNFRIENDLY: "không nhận thú cưng", INVALID_OPENING_HOURS: "giờ mở cửa ghi sai", ACCESSIBILITY: "khó đi lại", MUST_AVOID: "nằm trong danh sách tránh" };

function count(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

function topReasons(rejected) {
  const top = count(rejected.flatMap((r) => r.reasons.map((x) => REJECT[x.code] ?? x.code))).slice(0, 3);
  return top.length ? `Lý do bỏ: ${top.map(([k, n]) => `${k} (${n})`).join(", ")}.` : "Không điểm nào phạm luật cứng.";
}

function scoreFacts(r) {
  const list = r.validPois.map((p) => [p.name, r.scores[p.id] ?? 0]).sort((a, b) => b[1] - a[1]);
  return list.length ? [`Cao nhất: ${list[0][0]} (${list[0][1].toFixed(2)}).`, `Thấp nhất: ${list.at(-1)[0]} (${list.at(-1)[1].toFixed(2)}).`] : [];
}

function sample(edges, n) {
  return Array.from({ length: 50 }, (_, i) => edges[Math.floor((i * n) / 50)]);
}

function localShortest(c) {
  const pois = inProvince(c), ids = new Set(pois.map((p) => p.id));
  return buildShortestPathEdges(c.edges.filter((e) => ids.has(e.from) && ids.has(e.to)), pois);
}

const repairs = (r, action) => (r.validation?.repairActions ?? []).filter((a) => a.action === action);

function repairText(r) {
  const cut = repairs(r, "PRUNED_POI").length, back = repairs(r, "RESTORED_POI").length;
  return cut ? `Bỏ ${cut} điểm, thêm lại ${back}, bỏ hẳn ${cut - back}.` : "Không phải bỏ điểm nào.";
}

// Tám bước theo đúng thứ tự chạy: mỗi bước đang giữ bao nhiêu địa điểm và vừa làm gì với chuyến này.
export function buildPipeline(result) {
  if (!result?.ok) return [];
  const { plan } = result;
  const chosen = result.selected.length;
  const last = plan.activities.reduce((n, d) => n + d.stops.length, 0);
  const travel = plan.route.reduce((n, d) => n + d.travelMinutes, 0);
  const meals = plan.food.flatMap((d) => d.meals).filter((m) => m.chosen).length;
  return [
    { id: "filter", label: "1. Filter", value: result.validPois.length, text: `Bỏ ${result.rejected.length} chỗ phạm luật cứng, giữ ${result.validPois.length}.` },
    { id: "score", label: "2. Score", value: result.validPois.length, text: `Chấm điểm ${result.validPois.length} chỗ.` },
    { id: "knapsack", label: "3. Select", value: chosen, text: `Chọn ${chosen} điểm tham quan vừa vali thời gian.` },
    { id: "kmeans", label: "4. Group", value: chosen, text: `Chia ${chosen} điểm ra ${plan.activities.length} ngày.` },
    { id: "tsp", label: "5. Order", value: chosen, text: "Sắp thứ tự đi trong từng ngày." },
    { id: "schedule", label: "6. Schedule", value: chosen, text: "Gán giờ đến, giờ đi." },
    { id: "heap", label: "7. Attach", value: chosen, text: "Thêm bữa ăn, chỗ ngủ, bệnh viện, câu lý do." },
    { id: "validate", label: "8. Validate", value: last, text: `${repairText(result)} Còn ${last} điểm, ${travel} phút đi đường, ${meals} bữa ăn.` },
  ];
}

// Đồng hồ của trình duyệt chỉ chính xác cỡ 0,1 ms, nên lặp tới khi đủ lâu rồi chia trung bình; lấy trung vị 3 lượt.
export function timeMs(fn, now = () => performance.now(), minMs = 6) {
  fn(); // chạy nháp một lần cho máy "nóng"
  const runs = [];
  for (let r = 0; r < 3; r++) {
    let times = 0;
    const start = now();
    do { fn(); times++; } while (now() - start < minMs);
    runs.push((now() - start) / times);
  }
  return runs.sort((a, b) => a - b)[1];
}

export function runMeasure(algo, ctx, timer = timeMs) {
  const m = algo.measure(ctx);
  return { xLabel: m.xLabel, note: m.note ?? "", sizes: m.sizes, series: m.series.map((s) => ({ name: s.name, ms: m.sizes.map((n) => timer(s.run(n))) })) };
}
