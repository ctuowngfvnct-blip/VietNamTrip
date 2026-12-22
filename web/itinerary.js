// Task C2: màn hình lịch trình 11 thành phần (BR §7).
// buildItineraryViewModel chỉ sắp xếp và định dạng dữ liệu lõi đã tính, không tính lại gì,
// và không đụng tới DOM nên test được bằng Vitest. renderItinerary mới tạo HTML.

export const SECTION_ORDER = [
  ["route", "Lộ trình"],
  ["activities", "Hoạt động"],
  ["food", "Ăn uống"],
  ["lodging", "Lưu trú"],
  ["transport", "Di chuyển"],
  ["healthcare", "Y tế"],
  ["budget", "Ngân sách"],
  ["context", "Bối cảnh"],
  ["backup", "Dự phòng"],
  ["practicalGuide", "Cẩm nang"],
  ["souvenirs", "Quà đặc sản"],
];

const ALGORITHM_LABEL = {
  "held-karp-time-windows": "Held-Karp có xét giờ mở cửa",
  "held-karp": "Held-Karp (quy hoạch động bitmask, chính xác)",
  "nearest-neighbor-2opt": "Láng giềng gần nhất + 2-opt (gần đúng)",
};
const MEAL_LABEL = { breakfast: "Bữa sáng", lunch: "Bữa trưa", dinner: "Bữa tối" };
const MODE_LABEL = { road: "đường bộ", flight: "máy bay" };

export function money(n) {
  return `${Number(n ?? 0).toLocaleString("vi-VN")} đ`;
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
    if (tr) lines.push(`Chuyển tỉnh: ${provName(tr.fromProvinceId)} → ${provName(tr.toProvinceId)} bằng ${MODE_LABEL[tr.mode] ?? tr.mode} (${tr.minutes} phút)`);
    const move = d.hotelTransfer;
    if (move) lines.push(`Chuyển chỗ ở: ${nameOf(move.from)} → ${nameOf(move.to)} (${move.minutes} phút)`);
    lines.push(`Nơi nghỉ: ${d.lodgingId ? nameOf(d.lodgingId) : "Không nghỉ qua đêm"}`);
    lines.push(`Thứ tự: ${d.stopIds.map(nameOf).join(" → ") || "Không có điểm"}`);
    lines.push(`Di chuyển ban ngày: ${d.travelMinutes} phút`);
    return { heading: `Ngày ${d.day} · ${ALGORITHM_LABEL[algo] ?? algo ?? "không rõ thuật toán"}`, lines };
  });
}

function activityGroups(plan) {
  return plan.activities.map((d) => ({
    heading: `Ngày ${d.day}`,
    lines: d.stops.map((s) =>
      `${s.evening ? "Buổi tối, " : ""}${s.arrive}–${s.depart} ${s.name}` +
      (s.waitMinutes > 0 ? ` (chờ mở cửa ${s.waitMinutes} phút)` : "") +
      (s.closedViolation ? " ⚠ quá giờ đóng cửa" : "") +
      `. ${s.explainReason}`),
  }));
}

function foodGroups(plan) {
  return plan.food.map((d) => ({
    heading: `Ngày ${d.day}`,
    lines: d.meals.map((m) => {
      const label = `${MEAL_LABEL[m.meal] ?? m.meal} (${m.window})`;
      if (!m.chosen) return `${label}: Không có dữ liệu`;
      const alt = (m.alternatives ?? []).map((a) => a.name);
      return `${label}: ${m.chosen.name}, ${money(m.chosen.priceVnd)}/người, cách ${m.chosen.travelMinutes} phút` +
        (alt.length ? ` (dự phòng: ${alt.join(", ")})` : "");
    }),
  }));
}

function lodgingGroups(plan) {
  return [{
    heading: "Theo đêm",
    lines: plan.lodging.map((d) => d.lodging
      ? `Ngày ${d.day}: ${d.lodging.name}, ${money(d.lodging.priceVnd)} × ${d.rooms} phòng = ${money(d.totalVnd)}`
      : `Ngày ${d.day}: không tính phòng đêm này`),
  }];
}

function transportGroups(plan, nameOf) {
  return plan.transport.map((d) => ({
    heading: `Ngày ${d.day}`,
    lines: [
      ...d.segments.map((s) =>
        `${nameOf(s.from)} → ${nameOf(s.to)}${s.isInterProvince ? ` (${MODE_LABEL[s.mode] ?? s.mode})` : ""}: ` +
        `${s.minutes} phút, ${s.km} km, ${money(s.costVnd)}`),
      `Tổng ngày: ${d.totalMinutes} phút, ${d.totalKm} km, ${money(d.totalCostVnd)}`,
    ],
  }));
}

function budgetGroups(plan, validation) {
  const b = plan.budget;
  const summary = [
    `Tổng chi: ${money(b.totalVnd)} / ngân sách ${money(b.budgetVnd)}`,
    `Còn lại: ${money(b.remainingVnd)} (${b.withinBudget ? "trong ngân sách" : "vượt ngân sách"})`,
    `${b.headcount} khách, ${b.rooms} phòng, ${b.vehicles} xe, ${b.nights} đêm`,
    `Validate: ${validation?.ok ? "đạt" : `chưa đạt (${(validation?.violations ?? []).map((v) => v.code).join(", ")})`}`,
  ];
  const perDay = (b.perDay ?? []).map((d) =>
    `Ngày ${d.day}: tham quan ${money(d.activitiesVnd)}, ăn ${money(d.foodVnd)}, ở ${money(d.lodgingVnd)}, ` +
    `đi lại ${money(d.transportVnd)} = ${money(d.totalVnd)}`);
  return [{ heading: "Tổng", lines: summary }, { heading: "Theo ngày", lines: perDay }];
}

// Mỗi mục ghi rõ thuật toán đã tạo ra nó, để lúc demo chỉ vào và giải thích được.
const BUILDERS = {
  route: { note: "Chia ngày: k-means (§5). Thứ tự trong ngày: TSP (§6).", build: (res, ctx) => routeGroups(res, ctx.nameOf, ctx.provName) },
  activities: { note: "Giờ từ Schedule (§7), lý do từ phân rã điểm Score (§3).", build: (res) => activityGroups(res.plan) },
  food: { note: "Quán gần nhất: top-K bằng min-heap (§8).", build: (res) => foodGroups(res.plan) },
  lodging: { note: "Nơi nghỉ do bước Order chọn cho mỗi ngày.", build: (res) => lodgingGroups(res.plan) },
  transport: { note: "Thời gian từng đoạn lấy từ đồ thị đường đi.", build: (res, ctx) => transportGroups(res.plan, ctx.nameOf) },
  budget: { note: "Tổng từ Attach, đã qua kiểm tra của Validate (§9).", build: (res) => budgetGroups(res.plan, res.validation) },
};

export function buildItineraryViewModel(apiResponse, { provinceNames } = {}) {
  const res = apiResponse ?? {};
  if (res.ok !== true || !res.plan) {
    return {
      kind: "error",
      reason: res.reason ?? res.error ?? "Không lập được lịch trình.",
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
    box.appendChild(node("strong", `Không lập được lịch trình: ${viewModel.reason}`));
    if (viewModel.minBudgetVnd) box.appendChild(node("p", `Ngân sách tối thiểu ước tính: ${money(viewModel.minBudgetVnd)}`));
    container.appendChild(box);
    return;
  }
  for (const s of viewModel.sections) {
    const sec = node("section", null, "itinerary-section");
    sec.dataset.key = s.key;
    sec.appendChild(node("h3", s.title));
    if (s.note) sec.appendChild(node("p", s.note, "field-hint"));
    if (s.empty) sec.appendChild(node("p", "Không có dữ liệu"));
    for (const g of s.groups) {
      sec.appendChild(node("h4", g.heading));
      const ul = node("ul");
      for (const line of g.lines) ul.appendChild(node("li", line));
      sec.appendChild(ul);
    }
    if (s.raw !== undefined) {
      const details = node("details", null, "planner-details");
      details.append(node("summary", "Dữ liệu thô"), node("pre", JSON.stringify(s.raw, null, 2)));
      sec.appendChild(details);
    }
    container.appendChild(sec);
  }
}
