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
    id: "dijkstra", part: "Data preparation", name: "Dijkstra", file: "shortestPaths.js",
    problem: "Going directly from A to B can sometimes take longer than going through C. We need the true fastest path between every pair of places in a province.",
    how: "From a starting place, repeatedly settle the closest unvisited place. Once settled, no shorter path to it can exist.",
    structure: "Adjacency list (Map) for neighbors; min-heap to pop the closest place immediately.",
    time: "O(V · (V + E) log V) per province", space: "O(V + E)",
    why: "Floyd-Warshall O(V³) is shorter to write, but Dijkstra reuses our existing min-heap and performs better on sparse graphs.",
    facts: (c) => {
      const local = localShortest(c);
      return [`The active province has ${inProvince(c).length} places and ${local.length} connected pairs.`,
        `${local.filter((e) => e.via.length > 0).length} pairs are faster via an intermediate stop than directly.`];
    },
    measure: (c) => {
      const pois = inProvince(c);
      return { xLabel: "places in province", sizes: steps(pois.length), series: [{ name: "All-pairs Dijkstra", run: (n) => {
        const part = pois.slice(0, n), ids = new Set(part.map((p) => p.id));
        const edges = c.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
        return () => buildShortestPathEdges(edges, part);
      } }] };
    },
  },
  {
    id: "hash", part: "Data preparation", name: "Hash Map travel lookup", file: "travelGraph.js",
    problem: "Every later step asks repeatedly: how long does it take to travel from A to B?",
    how: "Combine two place IDs into one canonical key and look it up directly, like checking a table of contents instead of flipping every page.",
    structure: "Map keyed by a sorted pair of IDs so A→B and B→A share one entry.",
    time: "Build O(E), average lookup O(1)", space: "O(E)",
    why: "Linear array scan reads up to O(E) edges per query. A V × V matrix is also O(1) but wastes memory on disconnected cross-province pairs.",
    facts: (c) => [`Base data contains ${c.edges.length.toLocaleString("en-US")} edges for ${c.pois.length} places.`],
    measure: (c) => ({ xLabel: "edges (50 lookups)", sizes: steps(c.edges.length), series: [
      { name: "Map", run: (n) => { const m = buildEdgeIndex(c.edges.slice(0, n)), q = sample(c.edges, n); return () => q.map((e) => m.get(edgePairKey(e.from, e.to))); } },
      { name: "Array scan", run: (n) => { const a = c.edges.slice(0, n), q = sample(c.edges, n); return () => q.map((e) => a.find((x) => x.from === e.from && x.to === e.to)); } },
    ] }),
  },
  {
    id: "filter", part: "8 scheduling steps", name: "1. Filter: linear pass", file: "filter.js",
    problem: "Remove places that definitely cannot be visited: closed for the entire trip, unsafe for the group, or on the avoid list.",
    how: "Scan each place once; if it violates any hard rule, reject it and record the reason.",
    structure: "Sets for avoid list, selected provinces, and travel groups: O(1) membership checks.",
    time: "O(P · d), where P is places and d is trip days (up to 7 weekdays)", space: "O(P)",
    why: "Every place must be checked at least once, so nothing can beat O(P).",
    decides: "Hard, non-negotiable rules: province, opening hours across the trip, group safety, avoid list, and allergies. Even a top-scoring place is dropped if it breaks one rule.",
    because: ({ result: r }) => whyFilter(r),
    facts: ({ result: r }) => r && [`Kept ${r.validPois.length} places, rejected ${r.rejected.length}.`, topReasons(r.rejected)],
    measure: (c) => ({ xLabel: "number of places", sizes: steps(c.pois.length), series: [{ name: "Filter", run: (n) => { const a = c.pois.slice(0, n); return () => filterPois(a, c.profile); } }] }),
  },
  {
    id: "score", part: "8 scheduling steps", name: "2. Score: weighted sum", file: "score.js",
    problem: "Among the remaining places, which ones are the best match for this traveler?",
    how: "Evaluate six factors: interests, group fit, seasonality, popularity, starred wishlist, and price penalty. Multiply by weights and sum.",
    structure: "Map from place ID to score so later steps retrieve scores in O(1).",
    time: "O(P · d), where d is trip days", space: "O(P)",
    why: "Machine learning needs historical user data we do not have yet. A weighted sum is transparent and explainable.",
    decides: "Weights in config/score.json and traveler inputs. Interests carry the largest weight (0.30), so changing interests shifts rankings the most.",
    because: ({ result: r }) => whyScore(r),
    facts: ({ result: r }) => r?.scores && scoreFacts(r),
    noMeasure: "This module reads server-side configuration files and cannot run directly inside the browser.",
  },
  {
    id: "knapsack", part: "8 scheduling steps", name: "3. Select: 2D knapsack", file: "knapsackSelector.js, knapsackDp.js, budgetPlan.js, tripFrame.js, stayZones.js",
    problem: "Two limits apply at once: minutes and money. Which subset of places maximizes total Score?",
    how: "For every place, time bucket, and money bucket, compare taking vs skipping and store the better choice. Each place consumes at least 1/kMax of a day so the daily stop cap is built into the time dimension. Far-apart zones are allocated days first and solved separately. Evening spots are picked first (one per night).",
    structure: "Flattened 2D DP table (time cells × money cells) plus a choice table to backtrack the selected items.",
    time: "O(n · T · M), where T is time cells and M is money cells", space: "O(n · T · M) bytes for choice table (capped at 16 MB)",
    why: "1D knapsack only watched time, often doubling the budget and forcing Validate to cut heavily. Greedy can miss optimal combos. Brute force takes 2ⁿ.",
    decides: "Whichever limit gets tight first decides. Tight budget or large group: money decides. Generous budget, few days: time decides. Plenty of both: keep everything valid.",
    because: ({ result: r }) => whySelect(r),
    facts: ({ result: r }) => r?.selectionMeta && [
      `Time: used ${r.selectionMeta.usedWeightMinutes} of ${r.selectionMeta.capacityMinutes} min (including travel).`,
      r.selectionMeta.activityEnvelopeVnd != null && `Money: used ${tien(r.selectionMeta.usedVnd)} of ${tien(Math.max(0, r.selectionMeta.activityEnvelopeVnd))} reserved for tickets and transport.`,
      `Selected ${r.selected.length} places (cap ${r.selectionMeta.maxPois}). Total Score ${r.selectionMeta.totalScore.toFixed(2)}.`],
    measure: (c) => {
      const items = visitable(c.pois).map((poi) => ({ poi, weight: Math.round(poi.visit_minutes.short), score: poi.popularity || 0.5 }));
      const W = computeCapacityMinutes(c.profile);
      const cells = items.map((it) => ({ poi: it.poi, score: it.score, timeCells: Math.ceil(it.weight / 9), moneyCells: Math.ceil((it.poi.price_vnd ?? 0) / 10_000) }));
      return { xLabel: "candidate places", sizes: [10, 20, 30, 40, 50, 60], note: "This benchmark uses popularity instead of Score. 2D is slightly slower in exchange for tracking budget; each province has roughly 7 to 16 sights.", series: [
        { name: "2D (active)", run: (n) => () => solveKnapsack2D(cells.slice(0, n), Math.floor(W / 9), 100) },
        { name: "1D (legacy)", run: (n) => () => solveKnapsackDP(items.slice(0, n), W) },
      ] };
    },
  },
  {
    id: "kmeans", part: "8 scheduling steps", name: "4. Group: k-means", file: "group.js, groupBalance.js",
    problem: "Split selected places into days so nearby stops are visited on the same day.",
    how: "Place one centroid per day, assign each place to its nearest centroid, recompute centroids, and repeat. Then rebalance if any day is overloaded.",
    structure: "Array of day clusters and a Map caching computed cluster travel times. Initial centroids use farthest-first selection (deterministic, no randomness).",
    time: "O(t · n · k) for k-means (t ≤ 20 iterations), plus balancing", space: "O(n + k)",
    why: "Random k-means can yield different trips on every click, violating deterministic same-input/same-output behavior.",
    decides: "Geography decides first: nearby stops share a day. Time and stop caps only step in when a day overflows. Days per province are decided before Select based on available sights.",
    because: ({ result: r, provinces }) => whyGroup(r, provinces),
    draft: true,
    facts: ({ result: r }) => r?.days && [`Final stops per day: ${r.days.map((d) => d.length).join(", ")}.`],
    measure: (c) => {
      const a = visitable(c.pois);
      return { xLabel: "places to group", sizes: [10, 20, 30, 40, 50, 60], series: [{ name: `Group into ${c.profile.days} days`, run: (n) => () => groupPois(a.slice(0, n), c.profile, []) }] };
    },
  },
  {
    id: "tsp", part: "8 scheduling steps", name: "5. Order: traveling salesperson (TSP)", file: "order.js, routeOptimizers.js, lodgingChoice.js, timeWindowRoute.js",
    problem: "Leave the hotel, visit every stop of the day, and return. Which order takes the least travel time?",
    how: "Up to 15 stops: Held-Karp DP storing the shortest path for each visited subset. If it misses a closing time, rerun Held-Karp tracking earliest finish time. Over 15: Nearest Neighbor + 2-opt to uncross detours.",
    structure: "Bitmask integer recording visited stops (one bit per stop). DP table indexed by (subset, last stop).",
    time: "Held-Karp O(n² · 2ⁿ); 2-opt O(n²) per pass (each swap compares 4 edges)", space: "Held-Karp O(n · 2ⁿ); 2-opt O(n)",
    why: "Checking every permutation takes n!. Daily stop counts rarely exceed 15, so exact DP is practical.",
    decides: "Hotel location and the travel-time matrix. Changing the hotel changes the entire loop. Opening hours only intervene when the shortest loop arrives too late.",
    because: ({ result: r }) => whyOrder(r),
    draft: true,
    facts: ({ result: r }) => r?.orderedDays && r.orderedDays.map((d) => `Day ${d.day}: ${d.stops.length} stops, ${d.travelMinutes} min travel, ${ALGO[d.algorithm] ?? d.algorithm}.`),
    measure: (c) => {
      const all = inProvince(c), hotel = all.find((p) => p.type === "lodging") ?? null, stops = all.filter((p) => p !== hotel);
      const index = buildEdgeIndex(localShortest(c));
      const hk = new HeldKarpOptimizer(index), nn = new NearestNeighborTwoOptOptimizer(index);
      const sizes = [4, 6, 8, 10, 12, 14, 15].filter((n) => n <= stops.length), top = stops.slice(0, sizes.at(-1));
      const [a, b] = [hk, nn].map((o) => computeRouteMinutes(o.solve(top, hotel, hotel), hotel, hotel, index));
      return { xLabel: "stops per day", sizes, note: `At ${top.length} stops: Held-Karp found ${a} min travel, NN + 2-opt found ${b} min.`, series: [
        { name: "Held-Karp", run: (n) => () => hk.solve(stops.slice(0, n), hotel, hotel) },
        { name: "NN + 2-opt", run: (n) => () => nn.solve(stops.slice(0, n), hotel, hotel) },
      ] };
    },
  },
  {
    id: "schedule", part: "8 scheduling steps", name: "6. Schedule: greedy timeline", file: "schedule.js",
    problem: "Given the visiting order, calculate arrival time, departure time, and any waiting before opening.",
    how: "Walk through each stop with a running clock: add travel time, wait if not open yet, then add visit duration. When switching hotels, start from the previous hotel. Evening uses a separate clock starting with dinner at 18:00.",
    structure: "Array per day plus the travel-time Map.",
    time: "O(m), where m is total scheduled stops", space: "O(m)",
    why: "Order is already fixed by TSP, so a single linear pass suffices with no backtracking.",
    decides: "Three additive parts: start time, travel time, and visit duration. Opening hours can only push stops later, never earlier.",
    because: ({ result: r }) => whySchedule(r),
    draft: true,
    facts: ({ result: r }) => r?.scheduledDays && [`Total waiting time before opening: ${r.scheduledDays.flat().reduce((s, x) => s + x.waitMinutes, 0)} min.`],
    measure: (c) => {
      const a = visitable(c.pois);
      return { xLabel: "stops in one day", sizes: [10, 50, 100, 150, 200, 250], series: [{ name: "Schedule", run: (n) => { const d = [{ day: 1, lodging: null, stops: a.slice(0, n) }]; return () => scheduleDays(d, { ...c.profile, days: 1 }, []); } }] };
    },
  },
  {
    id: "heap", part: "8 scheduling steps", name: "7. Attach: top-K heap", file: "attachSections.js, spatialStructures.js",
    problem: "Find the nearest restaurants, hospitals, and pharmacies for each leg of the trip.",
    how: "Keep only the K closest candidates seen so far with the farthest on top. Whenever a closer place appears, evict the top.",
    structure: "Binary heap of size K stored in an array: children of index i are at 2i + 1 and 2i + 2.",
    time: "O(P log K)", space: "O(K)",
    why: "Full sorting takes O(P log P) just to take the first few results.",
    decides: "Distance, after filtering for open hours at that meal and fitting within the meal budget cap.",
    because: ({ result: r }) => whyAttach(r),
    draft: true,
    facts: ({ result: r }) => r?.plan && [`Attached ${r.plan.food.flatMap((d) => d.meals).filter((m) => m.chosen).length} meals across ${r.plan.food.length} days.`],
    measure: (c) => {
      const fly = (a, b) => getTravelInfo(a, b);
      return { xLabel: "candidates scanned (top 3 nearest)", sizes: steps(c.pois.length), series: [
        { name: "Heap size K", run: (n) => { const a = c.pois.slice(0, n); return () => topKNearest(a[0], a, 3, fly); } },
        { name: "Full sort", run: (n) => { const a = c.pois.slice(0, n); return () => a.slice(1).map((poi) => ({ poi, ...fly(a[0], poi) })).sort((x, y) => x.minutes - y.minutes).slice(0, 3); } },
      ] };
    },
  },
  {
    id: "explain", part: "8 scheduling steps", name: "7. Attach: explanation reason", file: "explain.js",
    problem: "Explain to the traveler why a place was chosen.",
    how: "Break Score into its components, take the top two contributors, and turn them into a short sentence.",
    structure: "4-element array sorted descending; ties break in fixed order I, G, S, R.",
    time: "O(1) per place, O(m) per trip", space: "O(1) per place",
    why: "Separate explanation rules could drift from the actual scoring logic.",
    decides: "Whichever factors contributed most to the place's Score become its explanation, keeping reasoning aligned with ranking.",
    because: ({ result: r }) => r?.plan && r.plan.activities.flatMap((d) => d.stops).slice(0, 4).map((x) => `${x.name ?? nameOf(r)(x.poiId)}: ${x.explainReason}`),
    facts: ({ result: r }) => { const s = r?.plan?.activities.flatMap((d) => d.stops); return s && [`${s.length} stops use ${new Set(s.map((x) => x.explainReason)).size} distinct explanation sentences.`]; },
    noMeasure: "Each stop only sorts 4 items, so runtime is constant and does not scale with data size.",
  },
  {
    id: "validate", part: "8 scheduling steps", name: "8. Validate: check, prune, restore", file: "validate.js, restore.js",
    problem: "Guarantee the returned itinerary breaks no rules: opening hours, travel limits, or budget.",
    how: "Validate every rule on the real schedule. For excess (over budget/time), lower lodging & meal comfort first, then prune lowest Score-per-VND stops or swap for cheaper ones. For missing parts, fill empty days. Recompute from step 5 after each repair. Once clean, try restoring pruned stops that now fit.",
    structure: "Set of starred places protected from automatic pruning. Pruned list sorted by Score for restoration attempts.",
    time: "Best O(m). Worst r replans while pruning plus up to r · d restore checks (r = pruned, d = days, capped at 400)", space: "O(m) plus Order memory",
    why: "Exact minimum removal requires up to 2ʳ combinations. Pruning alone can over-cut. Two greedy passes stay fast and always terminate.",
    decides: "Real costs and real clock. Overflows lower comfort before dropping sights; gaps are filled or rejected honestly if impossible.",
    because: ({ result: r }) => whyValidate(r),
    facts: ({ result: r }) => r?.validation && [
      repairText(r),
      ...count(repairs(r, "PRUNED_POI").map((a) => REASON[a.reason] ?? a.reason)).map(([k, n]) => `Pruned ${n} place(s) due to ${k}.`),
      ...repairs(r, "RESTORED_POI").map((a) => `Restored ${nameOf(r)(a.poiId)} onto day ${a.day}.`)],
    noMeasure: "This module calls Attach, which depends on server-side config files, so it cannot run directly inside the browser.",
  },
  {
    id: "relax", part: "Beyond the 8 steps", name: "Constraint relaxation", file: "relaxation.js",
    problem: "When no plan fits strictly, which soft preferences should be relaxed first?",
    how: "Relax step-by-step in fixed priority order: dietary, pace, then the last interest. Stop as soon as a valid plan succeeds.",
    structure: "Ordered list of relaxation actions processed sequentially.",
    time: "Up to 6 full pipeline runs", space: "O(provinces), aside from pipeline output",
    why: "Trying all 16 combinations is slower and loses the intended priority order.",
    facts: ({ result: r }) => r && [`This trip applied ${(r.relaxations ?? []).filter((x) => !x.skipped).length} relaxation step(s).`],
    noMeasure: "Runtime equals the number of relaxation attempts multiplied by one pipeline run.",
  },
  {
    id: "trie", part: "Beyond the 8 steps", name: "Prefix Trie search", file: "spatialStructures.js",
    problem: "Type a few starting letters (even without accents) to find matching place names.",
    how: "Each letter is a branch in the tree. Follow typed characters directly instead of scanning every name.",
    structure: "Prefix tree where each node maps characters to child nodes.",
    time: "Search O(L + matching subtree), where L is typed length", space: "O(total stored characters)",
    why: "Scanning every name slows down linearly as more places are added.",
    facts: () => ["Implemented and unit-tested, though no search box in the UI uses it yet."],
    measure: (c) => ({ xLabel: "places (query: “chua”)", sizes: steps(c.pois.length), series: [
      { name: "Trie", run: (n) => { const t = new PrefixTrie(); c.pois.slice(0, n).forEach((p) => t.insertWordSuffixes(p.name, p)); return () => t.searchPrefix("chua"); } },
      { name: "Linear scan", run: (n) => { const names = c.pois.slice(0, n).map((p) => ` ${normalizeViText(p.name)}`); return () => names.filter((x) => x.includes(" chua")).slice(0, 10); } },
    ] }),
  },
  {
    id: "puzzle", part: "Mini-game", name: "Shuffle & inversion parity", file: "puzzle.js",
    problem: "Shuffle the 3 × 3 sliding puzzle while guaranteeing it is always solvable.",
    how: "Shuffle with Fisher-Yates, then count inverted tile pairs. If the count is odd, swap two tiles to make it even.",
    structure: "9-element array where 0 represents the empty slot.",
    time: "O(n²) to count inversions; since n = 9 always, effectively O(1)", space: "O(n)",
    why: "A naive random shuffle produces an unsolvable board half the time.",
    facts: () => ["There are 9! = 362,880 permutations; exactly half (181,440) are solvable."],
    noMeasure: "The board always has 9 tiles, so runtime is constant.",
  },
  {
    id: "sets", part: "Mini-game", name: "Sets for unlocks & wishlist", file: "progress.js, wishlist.js",
    problem: "Is this province unlocked? Is this place already starred?",
    how: "Store IDs in a Set for membership checks and automatic deduplication.",
    structure: "In-memory Set; persisted in browser localStorage as a JSON array.",
    time: "Average O(1) lookup", space: "O(number of IDs)",
    why: "With at most 30 starred places, an array scan would also be fast. Set is chosen for clarity and built-in uniqueness.",
    facts: () => ["Wishlist holds up to 30 places."],
    noMeasure: "Data size is tiny (5 demo provinces, 30 stars), too small to show measurable scaling.",
  },
];

const ALGO = { "held-karp": "Held-Karp", "held-karp-time-windows": "Held-Karp with time windows", "nearest-neighbor-2opt": "NN + 2-opt" };
const REASON = { EVENING_DOES_NOT_FIT: "does not fit the evening slot", DAY_PAST_MIDNIGHT: "ends past midnight", DAY_TRAVEL_EXCEEDED: "excess travel time", DAY_POI_LIMIT_EXCEEDED: "too many stops on that day", DAY_ACTIVE_TIME_EXCEEDED: "exceeds daily active hours", CLOSED_VIOLATION: "hits closing hours", BUDGET_EXCEEDED: "over budget" };
const REJECT = { CLOSED_ALL_TRIP: "closed all trip", MISSING_FIELD: "missing data", CHILD_SAFETY: "not suitable for children", SENIOR_SAFETY: "not suitable for seniors", PET_UNFRIENDLY: "not pet-friendly", INVALID_OPENING_HOURS: "invalid opening hours", ACCESSIBILITY: "limited accessibility", MUST_AVOID: "on avoid list" };

function count(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

function topReasons(rejected) {
  const top = count(rejected.flatMap((r) => r.reasons.map((x) => REJECT[x.code] ?? x.code))).slice(0, 3);
  return top.length ? `Top rejection reasons: ${top.map(([k, n]) => `${k} (${n})`).join(", ")}.` : "No places broke any hard rules.";
}

function scoreFacts(r) {
  const list = r.validPois.map((p) => [p.name, r.scores[p.id] ?? 0]).sort((a, b) => b[1] - a[1]);
  return list.length ? [`Highest: ${list[0][0]} (${list[0][1].toFixed(2)}).`, `Lowest: ${list.at(-1)[0]} (${list.at(-1)[1].toFixed(2)}).`] : [];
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
  return gone ? `Pruned ${gone}, restored ${back} (dropped ${left}).` : "No places needed to be removed.";
}

const tien = (n) => `${Math.round(n / 1000).toLocaleString("en-US")}k`;
const so = (n, d = 2) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const nameOf = (r) => { const m = new Map(r.validPois.map((p) => [p.id, p.name])); return (id) => m.get(id) ?? id; };
const PART = { I: "interests", G: "group fit", S: "seasonality", R: "popularity", U: "wishlist star" };

function whyFilter(r) {
  if (!r?.validPois) return null;
  const kinds = count(r.validPois.map((p) => (["attraction", "experience"].includes(p.type) ? "sights" : p.type === "restaurant" ? "restaurants" : p.type === "lodging" ? "lodgings" : "utilities")));
  const visit = kinds.find(([k]) => k === "sights")?.[1] ?? 0;
  return [`Of the ${r.validPois.length} remaining places: ${kinds.map(([k, n]) => `${n} ${k}`).join(", ")}.`,
    `Only ${visit} sights advance to Select. The rest wait for Attach.`,
    r.rejected.length === 0 && "Nothing was rejected—no hard rules were triggered for this trip."];
}

function whyScore(r) {
  if (!r?.scoreDetails) return null;
  const list = r.validPois.filter((p) => ["attraction", "experience"].includes(p.type) && r.scoreDetails[p.id])
    .sort((a, b) => r.scores[b.id] - r.scores[a.id]);
  if (list.length < 2) return null;
  const [top, last] = [list[0], list.at(-1)], a = r.scoreDetails[top.id], b = r.scoreDetails[last.id];
  const gaps = Object.keys(PART).map((k) => [PART[k], a[k] - b[k]]).sort((x, y) => y[1] - x[1]).filter(([, d]) => d > 0.05).slice(0, 2);
  return [`Top place: ${top.name} (${so(r.scores[top.id])}); lowest: ${last.name} (${so(r.scores[last.id])}).`,
    gaps.length > 0 && `Main gap came from: ${gaps.map(([k, d]) => `${k} (+${so(d)})`).join(", ")}.`,
    `Each factor is scaled 0–1. Price applies a penalty: ${top.name} used ${Math.round(a.C * 100)}% of a per-stop cost allowance.`];
}

function whySelect(r) {
  const m = r?.selectionMeta, plan = r?.trace?.budgetPlan;
  if (!m || !plan) return null;
  const name = nameOf(r), t = m.usedWeightMinutes / m.capacityMinutes, v = m.activityEnvelopeVnd > 0 ? m.usedVnd / m.activityEnvelopeVnd : 1;
  const left = m.droppedByKnapsack.length;
  const tight = left === 0 ? "Neither limit was tight: every candidate fit." : v > t ? "Budget was tighter, so money decided what stayed." : "Time was tighter, so trip length decided what stayed.";
  return [`Time used ${Math.round(t * 100)}%, budget used ${Math.round(v * 100)}%. ${tight}`,
    `Activity envelope came from ${tien(r.profile.budgetVnd)} budget minus lodging ${tien(plan.lodgingReserveVnd)}, food ${tien(plan.foodReserveVnd)}, local transport ${tien(plan.localTransportReserveVnd)}${plan.interProvinceReserveVnd ? `, inter-province transfer ${tien(plan.interProvinceReserveVnd)}` : ""}.`,
    left > 0 && `Nearly selected: ${m.droppedByKnapsack.slice(0, 2).map((id) => `${name(id)} (${so(r.scores[id])})`).join(", ")}. Adding them would displace higher-value combinations.`,
    m.droppedByReach.length > 0 && `Too far for the daily travel cap: ${m.droppedByReach.slice(0, 3).map(name).join(", ")}${m.droppedByReach.length > 3 ? ` and ${m.droppedByReach.length - 3} more` : ""}.`,
    m.droppedByZone?.length > 0 && `In another zone where transfer cost outweighed value: ${m.droppedByZone.slice(0, 3).map(name).join(", ")}${m.droppedByZone.length > 3 ? ` and ${m.droppedByZone.length - 3} more` : ""}.`,
    m.droppedBySimilarity.length > 0 && `Skipped ${m.droppedBySimilarity.length} place(s) too similar to already chosen stops.`];
}

function whyGroup(r, provinces) {
  const tr = r?.trace;
  if (!tr) return null;
  const segs = tr.provinceDays ?? [], tinh = (id) => provinces?.find((p) => p.id === id)?.name ?? id;
  return [segs.length > 1 && `Days per segment: ${segs.map((s) => `${tinh(s.provinceId)}${segs.filter((x) => x.provinceId === s.provinceId).length > 1 ? ` (near ${s.hotels[0]})` : ""} ${s.days}`).join(", ")}. Provinces with more sights get more days, with at least 1 each.`,
    ...tr.draft.days.map((d) => `Day ${d.day}: ${d.stops.join(", ") || "empty"}. Estimated travel ${d.estimatedMinutes} min, Order measured ${d.travelMinutes} min.`)];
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
    const hotel = !d.lodging ? "No lodging" : starred.has(d.lodging.name) ? `Stayed at ${d.lodging.name} because you starred it`
      : cheapest ? (same ? `Kept ${d.lodging.name} (cheaper options save under 10%, not worth moving)` : `Tight budget: chose ${d.lodging.name} for lowest combined room + ride cost`) : same ? `Kept ${d.lodging.name} since travel stays within limit` : `Chose ${d.lodging.name} as closest to the day's stops within budget`;
    return `Day ${d.day}: ${hotel}. ${saved > 0 ? `Reordering saved ${saved} min vs alphabetical order.` : "All orders took the same travel time."}${d.algorithm === "held-karp-time-windows" ? " Reordered to meet closing hours." : ""}`;
  });
}

function whySchedule(r) {
  if (!r?.trace) return null;
  return r.trace.draft.days.filter((d) => d.stops.length > 0).map((d) =>
    `Day ${d.day}: ${d.startTime} to ${d.returnTime}${d.transferMinutes ? ` (morning province transfer ${d.transferMinutes} min)` : ""}${d.hotelTransferMinutes ? ` (morning hotel change ${d.hotelTransferMinutes} min)` : ""}. Visit ${d.visitMinutes} + travel ${d.travelMinutes} + wait ${d.waitMinutes} = ${d.spanMinutes} min (cap ${d.limitMinutes}).${d.closed ? ` ${d.closed} stop(s) hit closing hours for Validate to handle.` : ""}${d.evening ? ` Evening: ${d.evening.name} from ${d.evening.arrive} to ${d.evening.returnTime} (outside daytime cap).` : ""}`);
}

function whyAttach(r) {
  const tr = r?.trace;
  if (!tr?.budgetPlan) return null;
  const { money } = tr.draft, p = tr.budgetPlan;
  const over = money.totalVnd > r.profile.budgetVnd;
  return [p.minimizeCost ? "Very tight budget: rooms and meals pick purely by lowest price." : `Meal cap up to ${tien(p.mealCapVnd)} per meal. Closer restaurants win within cap while avoiding repeats.`,
    `Draft cost: tickets ${tien(money.activitiesVnd)}, food ${tien(money.foodVnd)}, lodging ${tien(money.lodgingVnd)}, transport ${tien(money.transportVnd)}. Total ${tien(money.totalVnd)} of ${tien(r.profile.budgetVnd)}${over ? " (over budget, Validate will adjust)" : " (within budget)"}.`];
}

function whyValidate(r) {
  if (!r?.validation?.repairActions) return null;
  const name = nameOf(r), acts = r.validation.repairActions;
  if (acts.length === 0) return ["Draft passed every check on the first try. When earlier steps honor the limits, Validate has nothing to fix."];
  return [...acts.slice(0, 6).map((a, i) => `${i + 1}. ${{
    PRUNED_POI: () => `Pruned ${name(a.poiId)} due to ${REASON[a.reason] ?? a.reason}.`,
    RESTORED_POI: () => `Restored ${name(a.poiId)} onto day ${a.day} since it now fits.`,
    SWAPPED_POI: () => `Day ${a.day}: swapped ${name(a.poiId)} for cheaper ${name(a.toPoiId)}.`,
    FILLED_DAY: () => `Filled empty day ${a.day} with ${name(a.poiId)}.`,
    LOWERED_COMFORT: () => "Over budget: switched to cheapest rooms and meals before removing sights.",
  }[a.action]?.() ?? a.action}`), acts.length > 6 && `And ${acts.length - 6} more repair step(s).`];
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
    { id: "filter", label: "1. Filter", value: result.validPois.length, text: `Rejected ${result.rejected.length} hard-rule conflicts, kept ${result.validPois.length}.` },
    { id: "score", label: "2. Score", value: result.validPois.length, text: `Scored ${result.validPois.length} places.` },
    { id: "knapsack", label: "3. Select", value: chosen, text: `Selected ${chosen} places fitting time and budget.` },
    { id: "kmeans", label: "4. Group", value: chosen, text: `Grouped ${chosen} places into ${plan.activities.length} day(s).` },
    { id: "tsp", label: "5. Order", value: chosen, text: "Optimized daily visiting order." },
    { id: "schedule", label: "6. Schedule", value: chosen, text: "Assigned arrival and departure times." },
    { id: "heap", label: "7. Attach", value: chosen, text: "Attached meals, lodging, healthcare, and reasons." },
    { id: "validate", label: "8. Validate", value: last, text: `${repairText(result)} Final: ${last} stops, ${travel} min travel, ${meals} meals.` },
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
