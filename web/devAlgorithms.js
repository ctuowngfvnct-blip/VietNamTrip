// Danh mục mọi thuật toán và cấu trúc dữ liệu có trong src/VietNamTrip.Core, dùng cho trang hậu trường.
// - facts(ctx): số liệu thật của chuyến vừa lập (ctx.result lấy từ /api/plan).
// - decides: cái gì quyết định đầu ra của bước này, nói chung cho mọi chuyến.
// - draft: phần "vì sao" nói về bản nháp, trước khi Validate sửa.
// - because(ctx): vì sao CHUYẾN NÀY ra đúng kết quả đó, dựng từ result.trace và selectionMeta.
// - measure(ctx): chạy CHÍNH module trong Core với cỡ dữ liệu tăng dần. "run" là hàm cần bấm giờ.
// File không đụng tới HTML nên test được bằng Vitest.
import { filterPois } from "../src/VietNamTrip.Core/filter.js";
import { solveKnapsack2D, solveKnapsackDP } from "../src/VietNamTrip.Core/knapsackDp.js";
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
    decides: "Luật cứng, không có thương lượng: tỉnh, giờ mở cửa suốt chuyến, an toàn cho người đi cùng, danh sách tránh, dị ứng. Score cao tới đâu mà phạm một luật cũng bị gạch.",
    because: ({ result: r }) => whyFilter(r),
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
    decides: "Bộ trọng số trong config/score.json và câu trả lời của người dùng. Sở thích nặng nhất (0,30), nên đổi sở thích là thứ hạng xáo trộn nhiều nhất.",
    because: ({ result: r }) => whyScore(r),
    facts: ({ result: r }) => r?.scores && scoreFacts(r),
    noMeasure: "Module này đọc file cấu hình trên máy chủ nên không chạy lại trong trình duyệt được.",
  },
  {
    id: "knapsack", part: "Tám bước lập lịch", name: "3. Select: knapsack 2 chiều", file: "knapsackSelector.js, knapsackDp.js, budgetPlan.js, tripFrame.js, stayZones.js",
    problem: "Vali có hai giới hạn cùng lúc: số phút và số tiền. Nhét những điểm nào để tổng Score lớn nhất?",
    how: "Với mỗi điểm, mỗi mức thời gian và mỗi mức tiền, so hai khả năng lấy hoặc bỏ rồi ghi lại cái tốt hơn. Mỗi điểm nặng ít nhất bằng 1/kMax của một ngày, nên luật tối đa kMax điểm mỗi ngày nằm sẵn trong chiều thời gian. Trước đó tỉnh nào có nhiều vùng cách xa nhau thì chọn ở vùng nào mấy ngày, rồi mỗi vùng giải riêng. Chỗ chơi tối được chọn trước, mỗi đêm một chỗ: chỗ nào cũng chiếm đúng một suất nên lấy Score cao xuống là đã tối ưu.",
    structure: "Bảng dp hai chiều (ô thời gian × ô tiền) trải phẳng trong một mảng, và bảng đánh dấu lấy hay bỏ để lần ngược ra danh sách.",
    time: "O(n · T · M), T là số ô thời gian, M là số ô tiền", space: "O(n · T · M) byte cho bảng đánh dấu, có trần 16 MB",
    why: "Bản một chiều chỉ nhìn đồng hồ, nên bản nháp thường tốn gấp đôi ngân sách rồi để Validate cắt nát. Tham lam nhanh hơn nhưng có thể chọn hụt. Thử hết mọi cách thì tốn 2ⁿ.",
    decides: "Chiều nào chật trước thì chiều đó quyết định. Ví mỏng hoặc đi đông: tiền chật. Ví dày, ít ngày: thời gian chật. Cả hai còn rộng: lấy hết những gì hợp lệ.",
    because: ({ result: r }) => whySelect(r),
    facts: ({ result: r }) => r?.selectionMeta && [
      `Thời gian: dùng ${r.selectionMeta.usedWeightMinutes} trên ${r.selectionMeta.capacityMinutes} phút (đã gồm đường đi).`,
      r.selectionMeta.activityEnvelopeVnd != null && `Tiền: dùng ${tien(r.selectionMeta.usedVnd)} trên phong bì ${tien(Math.max(0, r.selectionMeta.activityEnvelopeVnd))} dành cho vé và xe.`,
      `Chọn ${r.selected.length} điểm, trần là ${r.selectionMeta.maxPois}. Tổng Score ${r.selectionMeta.totalScore.toFixed(2)}.`],
    measure: (c) => {
      const items = visitable(c.pois).map((poi) => ({ poi, weight: Math.round(poi.visit_minutes.short), score: poi.popularity || 0.5 }));
      const W = computeCapacityMinutes(c.profile);
      const cells = items.map((it) => ({ poi: it.poi, score: it.score, timeCells: Math.ceil(it.weight / 9), moneyCells: Math.ceil((it.poi.price_vnd ?? 0) / 10_000) }));
      return { xLabel: "số điểm ứng viên", sizes: [10, 20, 30, 40, 50, 60], note: "Phép đo này dùng độ nổi tiếng thay cho Score. Hai chiều chậm hơn là cái giá của việc biết tính tiền; mỗi tỉnh chỉ có khoảng 7 đến 16 điểm.", series: [
        { name: "Hai chiều (đang dùng)", run: (n) => () => solveKnapsack2D(cells.slice(0, n), Math.floor(W / 9), 100) },
        { name: "Một chiều (bản cũ)", run: (n) => () => solveKnapsackDP(items.slice(0, n), W) },
      ] };
    },
  },
  {
    id: "kmeans", part: "Tám bước lập lịch", name: "4. Group: k-means", file: "group.js, groupBalance.js",
    problem: "Chia các điểm đã chọn ra từng ngày sao cho chỗ gần nhau đi cùng ngày.",
    how: "Đặt mỗi ngày một tâm, điểm nào gần tâm nào thì về ngày đó, dời tâm vào giữa nhóm rồi lặp lại. Sau đó chuyển bớt điểm nếu có ngày quá tải.",
    structure: "Mảng các nhóm, và một Map nhớ giờ đi đường của từng cụm đã tính. Tâm đầu tiên chọn theo điểm xa nhất chứ không ngẫu nhiên, nên chạy lại vẫn ra kết quả cũ.",
    time: "O(t · n · k) cho k-means (t ≤ 20 vòng), cộng phần cân bằng", space: "O(n + k)",
    why: "K-means ngẫu nhiên có thể ra lịch khác nhau mỗi lần bấm, trái yêu cầu cùng input cùng output.",
    decides: "Bản đồ quyết định trước: gần nhau thì chung ngày. Trần giờ và trần số điểm chỉ được lên tiếng khi một ngày bị quá tải. Riêng số ngày của mỗi tỉnh đã chốt từ trước Select, theo số điểm đi được ở tỉnh đó.",
    because: ({ result: r, provinces }) => whyGroup(r, provinces),
    draft: true,
    facts: ({ result: r }) => r?.days && [`Số điểm mỗi ngày sau cùng: ${r.days.map((d) => d.length).join(", ")}.`],
    measure: (c) => {
      const a = visitable(c.pois);
      return { xLabel: "số điểm cần chia", sizes: [10, 20, 30, 40, 50, 60], series: [{ name: `Chia ${c.profile.days} ngày`, run: (n) => () => groupPois(a.slice(0, n), c.profile, []) }] };
    },
  },
  {
    id: "tsp", part: "Tám bước lập lịch", name: "5. Order: người bán hàng (TSP)", file: "order.js, routeOptimizers.js, lodgingChoice.js, timeWindowRoute.js",
    problem: "Rời khách sạn, ghé hết các điểm trong ngày rồi quay về. Đi theo thứ tự nào tốn ít thời gian nhất?",
    how: "Tới 15 điểm: Held-Karp, nhớ đường ngắn nhất cho từng tập điểm đã ghé. Nếu đường ngắn nhất trúng giờ đóng cửa thì chạy lại Held-Karp, lần này nhớ giờ xong sớm nhất. Trên 15: đi tới điểm gần nhất trước, rồi 2-opt gỡ những đoạn đi vòng.",
    structure: "Bitmask: một số nguyên ghi các điểm đã ghé, mỗi bit là một điểm. Bảng dp theo (tập điểm, điểm cuối).",
    time: "Held-Karp O(n² · 2ⁿ); 2-opt O(n²) mỗi vòng vì mỗi lần đảo chỉ so 4 cạnh", space: "Held-Karp O(n · 2ⁿ); 2-opt O(n)",
    why: "Thử hết mọi thứ tự tốn n!. Mỗi ngày hiếm khi quá 15 điểm nên dùng được cách chính xác.",
    decides: "Vị trí khách sạn, rồi tới ma trận giờ đi đường. Đổi khách sạn là đổi cả vòng đi, vì mọi vòng đều bắt đầu và kết thúc ở đó. Giờ đóng cửa chỉ xen vào khi đường ngắn nhất tới nơi quá muộn.",
    because: ({ result: r }) => whyOrder(r),
    draft: true,
    facts: ({ result: r }) => r?.orderedDays && r.orderedDays.map((d) => `Ngày ${d.day}: ${d.stops.length} điểm, ${d.travelMinutes} phút đi đường, ${ALGO[d.algorithm] ?? d.algorithm}.`),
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
    how: "Đi lần lượt từng điểm với một chiếc đồng hồ: cộng giờ đi đường, chờ nếu chưa mở cửa, cộng giờ tham quan. Hôm nào đổi khách sạn thì đồng hồ chạy từ khách sạn cũ. Buổi tối là một chiếc đồng hồ khác: ăn tối từ 18 giờ, ra phố một chỗ, rồi về.",
    structure: "Mảng theo ngày; Map giờ đi đường ở trên.",
    time: "O(m), m là tổng số điểm trong lịch", space: "O(m)",
    why: "Thứ tự đã được TSP chốt, nên chỉ cần đi một lượt, không phải thử lại.",
    decides: "Ba thứ cộng dồn: giờ xuất phát, giờ đi đường, thời lượng tham quan. Giờ mở cửa chỉ có thể đẩy lịch muộn đi, không bao giờ kéo sớm lại.",
    because: ({ result: r }) => whySchedule(r),
    draft: true,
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
    decides: "Khoảng cách, sau khi đã qua hai cái rây: quán có mở đúng bữa không, và giá có vừa phong bì ăn không.",
    because: ({ result: r }) => whyAttach(r),
    draft: true,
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
    decides: "Điểm này được Score cộng nhiều nhất nhờ mặt nào thì mặt đó thành câu lý do. Không có luật nói riêng, nên lời giải thích luôn khớp với cách chấm.",
    because: ({ result: r }) => r?.plan && r.plan.activities.flatMap((d) => d.stops).slice(0, 4).map((x) => `${x.name ?? nameOf(r)(x.poiId)}: ${x.explainReason}`),
    facts: ({ result: r }) => { const s = r?.plan?.activities.flatMap((d) => d.stops); return s && [`${s.length} điểm có ${new Set(s.map((x) => x.explainReason)).size} câu lý do khác nhau.`]; },
    noMeasure: "Mỗi điểm chỉ sắp 4 phần tử nên thời gian không tăng theo dữ liệu, đo không nói lên gì.",
  },
  {
    id: "validate", part: "Tám bước lập lịch", name: "8. Validate: kiểm tra, tỉa, thêm lại", file: "validate.js, restore.js",
    problem: "Bảo đảm lịch trả ra không phạm luật nào: giờ mở cửa, giờ đi đường, ngân sách.",
    how: "Kiểm mọi luật trên lịch thật. Thừa thì sửa lần lượt: hạ mức phòng và bữa ăn, bỏ điểm (quá tiền thì bỏ điểm có Score trên mỗi đồng thấp nhất), đổi lấy điểm rẻ hơn. Thiếu thì đắp điểm vào ngày rỗng. Mỗi lần sửa đều tính lại từ bước 5. Khi lịch đã sạch, thử đưa điểm đã bỏ về ngày còn chỗ.",
    structure: "Set các điểm đã đánh sao, là những điểm không được tự ý bỏ. Danh sách điểm đã bỏ, sắp theo Score để thử lại.",
    time: "Tốt nhất O(m). Xấu nhất r lần tính lại khi tỉa, cộng tối đa r · d lần khi thêm lại (r là số điểm bị bỏ, d là số ngày, trần 400 lần)", space: "O(m) cộng phần của Order",
    why: "Tìm cách bỏ ít điểm nhất một cách chính xác phải thử tới 2ʳ tổ hợp. Chỉ tỉa thôi thì bỏ quá tay, vì điểm bỏ sớm có thể lại vừa sau khi bỏ điểm khác. Hai lượt tham lam vẫn là gần đúng, nhưng nhanh và luôn dừng.",
    decides: "Hoá đơn và đồng hồ thật. Bệnh thừa (quá tiền, quá giờ) thì hạ mức phòng và bữa ăn rồi mới bỏ điểm. Bệnh thiếu (ngày rỗng, đêm không có giường, tỉnh bị rớt) thì đắp thêm; đắp không được thì nói thẳng là không lập được.",
    because: ({ result: r }) => whyValidate(r),
    facts: ({ result: r }) => r?.validation && [
      repairText(r),
      ...count(repairs(r, "PRUNED_POI").map((a) => REASON[a.reason] ?? a.reason)).map(([k, n]) => `Bỏ ${n} điểm vì ${k}.`),
      ...repairs(r, "RESTORED_POI").map((a) => `Thêm lại ${nameOf(r)(a.poiId)} vào ngày ${a.day}.`)],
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

const ALGO = { "held-karp": "Held-Karp", "held-karp-time-windows": "Held-Karp có xét giờ mở cửa", "nearest-neighbor-2opt": "NN + 2-opt" };
const REASON = { EVENING_DOES_NOT_FIT: "không xếp vừa buổi tối", DAY_PAST_MIDNIGHT: "về sau nửa đêm", DAY_TRAVEL_EXCEEDED: "đi đường quá lâu", DAY_POI_LIMIT_EXCEEDED: "quá nhiều điểm trong ngày", DAY_ACTIVE_TIME_EXCEEDED: "quá giờ hoạt động trong ngày", CLOSED_VIOLATION: "trúng giờ đóng cửa", BUDGET_EXCEEDED: "vượt ngân sách" };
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
  const gone = repairs(r, "PRUNED_POI").length + repairs(r, "SWAPPED_POI").length;
  const back = repairs(r, "RESTORED_POI").length, left = r.validation.prunedPoiIds.length;
  return gone ? `Bỏ ${gone} điểm, thêm lại ${back}, bỏ hẳn ${left}.` : "Không phải bỏ điểm nào.";
}

const tien = (n) => `${Math.round(n / 1000).toLocaleString("vi-VN")}k`;
const so = (n, d = 2) => n.toLocaleString("vi-VN", { maximumFractionDigits: d, minimumFractionDigits: d });
const nameOf = (r) => { const m = new Map(r.validPois.map((p) => [p.id, p.name])); return (id) => m.get(id) ?? id; };
const PART = { I: "hợp sở thích", G: "hợp nhóm đi", S: "đúng mùa", R: "nổi tiếng", U: "được đánh sao" };

function whyFilter(r) {
  if (!r?.validPois) return null;
  const kinds = count(r.validPois.map((p) => (["attraction", "experience"].includes(p.type) ? "điểm tham quan" : p.type === "restaurant" ? "quán ăn" : p.type === "lodging" ? "chỗ ngủ" : "tiện ích khác")));
  const visit = kinds.find(([k]) => k === "điểm tham quan")?.[1] ?? 0;
  return [`Trong ${r.validPois.length} chỗ còn lại có ${kinds.map(([k, n]) => `${n} ${k}`).join(", ")}.`,
    `Chỉ ${visit} điểm tham quan được đi tiếp vào Select. Phần còn lại ngồi chờ Attach gọi tên.`,
    r.rejected.length === 0 && "Không ai bị loại, nghĩa là yêu cầu của chuyến này không đụng luật cứng nào."];
}

function whyScore(r) {
  if (!r?.scoreDetails) return null;
  const list = r.validPois.filter((p) => ["attraction", "experience"].includes(p.type) && r.scoreDetails[p.id])
    .sort((a, b) => r.scores[b.id] - r.scores[a.id]);
  if (list.length < 2) return null;
  const [top, last] = [list[0], list.at(-1)], a = r.scoreDetails[top.id], b = r.scoreDetails[last.id];
  const gaps = Object.keys(PART).map((k) => [PART[k], a[k] - b[k]]).sort((x, y) => y[1] - x[1]).filter(([, d]) => d > 0.05).slice(0, 2);
  return [`Đứng đầu là ${top.name} (${so(r.scores[top.id])}), đứng chót là ${last.name} (${so(r.scores[last.id])}).`,
    gaps.length > 0 && `Khoảng cách đó đến từ: ${gaps.map(([k, d]) => `${k} (hơn ${so(d)})`).join(", ")}.`,
    `Thang mỗi mặt là 0 tới 1. Riêng giá thì trừ điểm: ${top.name} bị trừ vì tốn ${Math.round(a.C * 100)}% phần tiền của một điểm.`];
}

function whySelect(r) {
  const m = r?.selectionMeta, plan = r?.trace?.budgetPlan;
  if (!m || !plan) return null;
  const name = nameOf(r), t = m.usedWeightMinutes / m.capacityMinutes, v = m.activityEnvelopeVnd > 0 ? m.usedVnd / m.activityEnvelopeVnd : 1;
  const left = m.droppedByKnapsack.length;
  const tight = left === 0 ? "Không chiều nào chật: mọi ứng viên đều được lấy." : v > t ? "Chiều tiền chật hơn, nên tiền quyết định ai ở lại." : "Chiều thời gian chật hơn, nên số ngày quyết định ai ở lại.";
  return [`Thời gian đầy ${Math.round(t * 100)}%, tiền đầy ${Math.round(v * 100)}%. ${tight}`,
    `Phong bì đó từ đâu ra: ngân sách ${tien(r.profile.budgetVnd)}, trừ phòng ${tien(plan.lodgingReserveVnd)}, ăn ${tien(plan.foodReserveVnd)}, xe về khách sạn ${tien(plan.localTransportReserveVnd)}${plan.interProvinceReserveVnd ? `, chuyển tỉnh ${tien(plan.interProvinceReserveVnd)}` : ""}.`,
    left > 0 && `Suýt được chọn: ${m.droppedByKnapsack.slice(0, 2).map((id) => `${name(id)} (${so(r.scores[id])})`).join(", ")}. Lấy vào thì phải bỏ những điểm cộng lại đáng hơn.`,
    m.droppedByReach.length > 0 && `Quá xa, đi rồi về đã hết trần đi đường: ${m.droppedByReach.slice(0, 3).map(name).join(", ")}${m.droppedByReach.length > 3 ? ` và ${m.droppedByReach.length - 3} chỗ nữa` : ""}.`,
    m.droppedByZone?.length > 0 && `Nằm ở vùng khác, qua đó tốn hơn được: ${m.droppedByZone.slice(0, 3).map(name).join(", ")}${m.droppedByZone.length > 3 ? ` và ${m.droppedByZone.length - 3} chỗ nữa` : ""}.`,
    m.droppedBySimilarity.length > 0 && `Bỏ ${m.droppedBySimilarity.length} điểm na ná điểm đã có.`];
}

function whyGroup(r, provinces) {
  const tr = r?.trace;
  if (!tr) return null;
  const segs = tr.provinceDays ?? [], tinh = (id) => provinces?.find((p) => p.id === id)?.name ?? id;
  return [segs.length > 1 && `Số ngày mỗi chặng: ${segs.map((s) => `${tinh(s.provinceId)}${segs.filter((x) => x.provinceId === s.provinceId).length > 1 ? ` (quanh ${s.hotels[0]})` : ""} ${s.days}`).join(", ")}. Tỉnh nhiều điểm đi được hơn thì được nhiều ngày hơn, nhưng tỉnh nào cũng có ít nhất một.`,
    ...tr.draft.days.map((d) => `Ngày ${d.day}: ${d.stops.join(", ") || "trống"}. Đoán đi đường ${d.estimatedMinutes} phút, Order đo ra ${d.travelMinutes}.`)];
}

function whyOrder(r) {
  if (!r?.trace) return null;
  const cheapest = r.trace.budgetPlan?.minimizeCost, stars = new Set([...(r.profile.mustVisit ?? []), ...(r.profile.wishlist ?? [])]);
  const starred = new Set(r.validPois.filter((p) => stars.has(p.id)).map((p) => p.name));
  let prev = null;
  return r.trace.draft.days.filter((d) => d.stops.length > 0).map((d) => {
    const same = prev && d.lodging?.name === prev;
    prev = d.lodging?.name ?? prev;
    const saved = d.unorderedMinutes - d.travelMinutes;
    const hotel = !d.lodging ? "Không có khách sạn" : starred.has(d.lodging.name) ? `Ở ${d.lodging.name} vì bạn đã đánh sao chỗ này`
      : cheapest ? (same ? `Giữ ${d.lodging.name}, có chỗ rẻ hơn thì cũng không quá 10%, không đáng dọn đồ` : `Ví chật nên ở ${d.lodging.name}: tiền phòng cộng tiền xe từ đó rẻ nhất`) : same ? `Giữ ${d.lodging.name} vì đi vòng từ đó vẫn trong trần` : `Ở ${d.lodging.name} vì gần các điểm của ngày này nhất trong tầm giá`;
    return `Ngày ${d.day}: ${hotel}. ${saved > 0 ? `Xếp lại thứ tự đỡ được ${saved} phút so với đi theo bảng chữ cái.` : "Thứ tự nào cũng tốn chừng đó đường."}${d.algorithm === "held-karp-time-windows" ? " Đã đổi thứ tự để kịp giờ đóng cửa." : ""}`;
  });
}

function whySchedule(r) {
  if (!r?.trace) return null;
  return r.trace.draft.days.filter((d) => d.stops.length > 0).map((d) =>
    `Ngày ${d.day}: ${d.startTime} tới ${d.returnTime}${d.transferMinutes ? ` (sáng chuyển tỉnh ${d.transferMinutes} phút)` : ""}${d.hotelTransferMinutes ? ` (sáng đổi khách sạn, ${d.hotelTransferMinutes} phút)` : ""}. Tham quan ${d.visitMinutes} + đi đường ${d.travelMinutes} + chờ ${d.waitMinutes} = ${d.spanMinutes} phút, trần ${d.limitMinutes}.${d.closed ? ` ${d.closed} điểm trúng giờ đóng cửa, để Validate xử.` : ""}${d.evening ? ` Tối ăn xong ra ${d.evening.name} lúc ${d.evening.arrive}, về ${d.evening.returnTime}; không tính vào trần ban ngày.` : ""}`);
}

function whyAttach(r) {
  const tr = r?.trace;
  if (!tr?.budgetPlan) return null;
  const { money } = tr.draft, p = tr.budgetPlan;
  const over = money.totalVnd > r.profile.budgetVnd;
  return [p.minimizeCost ? "Ví rất chật: phòng và bữa ăn chỉ còn nhìn vào giá." : `Mỗi suất ăn được tới ${tien(p.mealCapVnd)}. Trong tầm giá đó thì quán gần hơn thắng, và tránh lặp quán.`,
    `Hoá đơn bản nháp: vé ${tien(money.activitiesVnd)}, ăn ${tien(money.foodVnd)}, phòng ${tien(money.lodgingVnd)}, xe ${tien(money.transportVnd)}. Tổng ${tien(money.totalVnd)} trên ${tien(r.profile.budgetVnd)}${over ? ", vượt, nên Validate phải ra tay" : ", vừa ví"}.`];
}

function whyValidate(r) {
  if (!r?.validation?.repairActions) return null;
  const name = nameOf(r), acts = r.validation.repairActions;
  if (acts.length === 0) return ["Bản nháp đã sạch ngay lần đầu. Các bước trước biết đúng giới hạn thì bước này không còn việc để làm."];
  return [...acts.slice(0, 6).map((a, i) => `${i + 1}. ${{
    PRUNED_POI: () => `Bỏ ${name(a.poiId)} vì ${REASON[a.reason] ?? a.reason}.`,
    RESTORED_POI: () => `Thêm lại ${name(a.poiId)} vào ngày ${a.day}, vì giờ đã vừa.`,
    SWAPPED_POI: () => `Ngày ${a.day}: đổi ${name(a.poiId)} lấy ${name(a.toPoiId)} cho rẻ hơn.`,
    FILLED_DAY: () => `Đắp ${name(a.poiId)} vào ngày ${a.day} đang trống.`,
    LOWERED_COMFORT: () => "Quá tiền: chuyển sang phòng và bữa ăn rẻ nhất trước khi đụng tới điểm chơi.",
  }[a.action]?.() ?? a.action}`), acts.length > 6 && `Và ${acts.length - 6} lần sửa nữa.`];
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
    { id: "knapsack", label: "3. Select", value: chosen, text: `Chọn ${chosen} điểm vừa cả thời gian lẫn tiền.` },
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
