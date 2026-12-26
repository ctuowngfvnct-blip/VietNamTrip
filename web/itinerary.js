// Task C2: màn hình lịch trình 11 thành phần (BR §7).
// buildItineraryViewModel chỉ sắp xếp và định dạng dữ liệu lõi đã tính, không tính lại gì,
// và không đụng tới DOM nên test được bằng Vitest. renderItinerary mới tạo HTML.

import { failureReason } from "./plannerViewFormatters.js";

export const SECTION_ORDER = [
  ["route", "Route"],
  ["activities", "Activities"],
  ["food", "Food"],
  ["lodging", "Lodging"],
  ["transport", "Transport"],
  ["healthcare", "Healthcare"],
  ["budget", "Budget"],
  ["context", "Context"],
  ["backup", "Backup"],
  ["practicalGuide", "Practical guide"],
  ["souvenirs", "Souvenirs"],
];

const ALGORITHM_LABEL = {
  "held-karp-time-windows": "Held-Karp with opening hours",
  "held-karp": "Held-Karp (bitmask dynamic programming, exact)",
  "nearest-neighbor-2opt": "Nearest neighbor + 2-opt (approximate)",
};
const MEAL_LABEL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const MODE_LABEL = { road: "road", flight: "flight" };

export function money(n) {
  return `${Number(n ?? 0).toLocaleString("en-US")} VND`;
}

function isEmpty(value) {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  return false;
}

// Tên hiển thị cho mỗi id (điểm tham quan và nơi nghỉ), lấy từ dữ liệu lõi đã trả về.
function buildNameIndex(res) {
  const names = new Map();
  for (const d of res.orderedDays ?? []) {
    if (d.lodging) names.set(d.lodging.id, d.lodging.name);
    for (const p of d.stops ?? []) names.set(p.id, p.name);
  }
  for (const d of res.plan?.activities ?? []) for (const s of d.stops) names.set(s.poiId, s.name);
  return (id) => names.get(id) ?? id;
}

function routeGroups(res, nameOf, provName) {
  return (res.plan.route ?? []).map((d, i) => {
    const algo = res.orderedDays?.[i]?.algorithm;
    const lines = [];
    const tr = d.interProvinceTransfer;
    if (tr) lines.push(`Province transfer: ${provName(tr.fromProvinceId)} → ${provName(tr.toProvinceId)} by ${MODE_LABEL[tr.mode] ?? tr.mode} (${tr.minutes} min)`);
    const move = d.hotelTransfer;
    if (move) lines.push(`Change hotel: ${nameOf(move.from)} → ${nameOf(move.to)} (${move.minutes} min)`);
    lines.push(`Stay: ${d.lodgingId ? nameOf(d.lodgingId) : "No overnight stay"}`);
    lines.push(`Order: ${d.stopIds.map(nameOf).join(" → ") || "No places"}`);
    lines.push(`Daytime travel: ${d.travelMinutes} min`);
    return { heading: `Day ${d.day} · ${ALGORITHM_LABEL[algo] ?? algo ?? "unknown algorithm"}`, lines };
  });
}

function activityGroups(plan) {
  return plan.activities.map((d) => ({
    heading: `Day ${d.day}`,
    lines: d.stops.map((s) =>
      `${s.evening ? "Evening, " : ""}${s.arrive}–${s.depart} ${s.name}` +
      (s.waitMinutes > 0 ? ` (wait for opening ${s.waitMinutes} min)` : "") +
      (s.closedViolation ? " ⚠ after closing time" : "") +
      `. ${s.explainReason}`),
  }));
}

function foodGroups(plan) {
  return plan.food.map((d) => ({
    heading: `Day ${d.day}`,
    lines: d.meals.map((m) => {
      const label = `${MEAL_LABEL[m.meal] ?? m.meal} (${m.window})`;
      if (!m.chosen) return `${label}: No data`;
      const alt = (m.alternatives ?? []).map((a) => a.name);
      return `${label}: ${m.chosen.name}, ${money(m.chosen.priceVnd)}/person, ${m.chosen.travelMinutes} min away` +
        (alt.length ? ` (backup: ${alt.join(", ")})` : "");
    }),
  }));
}

function lodgingGroups(plan) {
  return [{
    heading: "By night",
    lines: plan.lodging.map((d) => d.lodging
      ? `Day ${d.day}: ${d.lodging.name}, ${money(d.lodging.priceVnd)} × ${d.rooms} room(s) = ${money(d.totalVnd)}`
      : `Day ${d.day}: no room counted for this night`),
  }];
}

function transportGroups(plan, nameOf) {
  return plan.transport.map((d) => ({
    heading: `Day ${d.day}`,
    lines: [
      ...d.segments.map((s) =>
        `${nameOf(s.from)} → ${nameOf(s.to)}${s.isInterProvince ? ` (${MODE_LABEL[s.mode] ?? s.mode})` : ""}: ` +
        `${s.minutes} min, ${s.km} km, ${money(s.costVnd)}`),
      `Day total: ${d.totalMinutes} min, ${d.totalKm} km, ${money(d.totalCostVnd)}`,
    ],
  }));
}

function budgetGroups(plan, validation) {
  const b = plan.budget;
  const summary = [
    `Total cost: ${money(b.totalVnd)} / budget ${money(b.budgetVnd)}`,
    `Remaining: ${money(b.remainingVnd)} (${b.withinBudget ? "within budget" : "over budget"})`,
    `Travelers: ${b.headcount}, rooms: ${b.rooms}, vehicles: ${b.vehicles}, nights: ${b.nights}`,
    `Validation: ${validation?.ok ? "passed" : `failed (${(validation?.violations ?? []).map((v) => v.code).join(", ")})`}`,
  ];
  const perDay = (b.perDay ?? []).map((d) =>
    `Day ${d.day}: sights ${money(d.activitiesVnd)}, food ${money(d.foodVnd)}, lodging ${money(d.lodgingVnd)}, ` +
    `transport ${money(d.transportVnd)} = ${money(d.totalVnd)}`);
  return [{ heading: "Total", lines: summary }, { heading: "By day", lines: perDay }];
}

// Mỗi mục ghi rõ thuật toán đã tạo ra nó, để lúc demo chỉ vào và giải thích được.
const BUILDERS = {
  route: { note: "Days grouped by k-means (§5). Order within a day: TSP (§6).", build: (res, ctx) => routeGroups(res, ctx.nameOf, ctx.provName) },
  activities: { note: "Times from Schedule (§7), reasons from the Score breakdown (§3).", build: (res) => activityGroups(res.plan) },
  food: { note: "Nearest restaurants: top-K with a min-heap (§8).", build: (res) => foodGroups(res.plan) },
  lodging: { note: "Lodging picked for each day by the Order step.", build: (res) => lodgingGroups(res.plan) },
  transport: { note: "Travel time for each leg comes from the road graph.", build: (res, ctx) => transportGroups(res.plan, ctx.nameOf) },
  budget: { note: "Total from Attach, checked by Validate (§9).", build: (res) => budgetGroups(res.plan, res.validation) },
};

export function buildItineraryViewModel(apiResponse, { provinceNames } = {}) {
  const res = apiResponse ?? {};
  if (res.ok !== true || !res.plan) {
    return {
      kind: "error",
      reason: failureReason(res, provinceNames),
      minBudgetVnd: res.budgetAdvice?.minBudgetVnd ?? null,
    };
  }
  const ctx = { nameOf: buildNameIndex(res), provName: (id) => provinceNames?.get?.(id) ?? id };
  const sections = SECTION_ORDER.map(([key, title]) => {
    const data = res.plan[key];
    const empty = isEmpty(data);
    const builder = BUILDERS[key];
    if (empty) return { key, title, note: builder?.note ?? "", empty, groups: [] };
    if (!builder) return { key, title, note: "", empty, groups: [], raw: data }; // C2b sẽ thay bằng màn hình riêng
    return { key, title, note: builder.note, empty, groups: builder.build(res, ctx) };
  });
  return { kind: "plan", sections };
}

function node(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

export function renderItinerary(container, viewModel) {
  container.replaceChildren();
  if (viewModel.kind === "error") {
    const box = node("div", null, "failure-advice");
    box.setAttribute("role", "alert");
    box.appendChild(node("strong", `Could not create an itinerary: ${viewModel.reason}.`));
    if (viewModel.minBudgetVnd) box.appendChild(node("p", `Estimated minimum budget: ${money(viewModel.minBudgetVnd)}`));
    container.appendChild(box);
    return;
  }
  for (const s of viewModel.sections) {
    const sec = node("section", null, "itinerary-section");
    sec.dataset.key = s.key;
    sec.appendChild(node("h3", s.title));
    if (s.note) sec.appendChild(node("p", s.note, "field-hint"));
    if (s.empty) sec.appendChild(node("p", "No data"));
    for (const g of s.groups) {
      sec.appendChild(node("h4", g.heading));
      const ul = node("ul");
      for (const line of g.lines) ul.appendChild(node("li", line));
      sec.appendChild(ul);
    }
    if (s.raw !== undefined) {
      const details = node("details", null, "planner-details");
      details.append(node("summary", "Raw data"), node("pre", JSON.stringify(s.raw, null, 2)));
      sec.appendChild(details);
    }
    container.appendChild(sec);
  }
}
