import {
  el, vnd, MODE_LABELS, MEAL_LABELS, WARNING_LABELS,
  provLabel, formatRelaxationItem, computeRecommendedBudget,
  attachMaxSelectGuard, buildExplorerTable,
} from "./plannerViewFormatters.js";
import { buildItineraryViewModel, renderItinerary } from "./itinerary.js";

export { el, vnd, formatRelaxationItem, computeRecommendedBudget, attachMaxSelectGuard, buildExplorerTable };

export function renderGroup(result, { provinceNames } = {}) {
  const wrap = el("div");
  result.days.forEach((pois, i) => {
    wrap.appendChild(el("h4", `Ngày ${i + 1}`));
    if (pois.length === 0) {
      wrap.appendChild(el("p", "Chưa có điểm tham quan cho ngày này.", "field-hint"));
      return;
    }
    const ul = el("ul");
    for (const poi of pois) {
      const prov = provLabel(poi.province_id, provinceNames);
      ul.appendChild(el("li", `${poi.name} (${prov})`));
    }
    wrap.appendChild(ul);
  });
  return wrap;
}

export function renderOrder(result) {
  const wrap = el("div");
  for (const d of result.orderedDays) {
    wrap.appendChild(el("h4", `Ngày ${d.day}`));
    wrap.appendChild(el("p", `Lưu trú: ${d.lodging?.name ?? "Không nghỉ qua đêm"}`));
    const ol = el("ol");
    for (const poi of d.stops) ol.appendChild(el("li", poi.name));
    wrap.appendChild(ol);
    if (d.evening) wrap.appendChild(el("p", `Buổi tối: ${d.evening.name}`));
    wrap.appendChild(el("p", `Di chuyển nội ngày: ${d.travelMinutes} phút`));
  }
  return wrap;
}

export function renderSchedule(result, { provinceNames } = {}) {
  const wrap = el("div");
  result.scheduledDays.forEach((day, i) => {
    const date = day[0]?.date ?? "";
    wrap.appendChild(el("h4", `Ngày ${i + 1}${date ? ` (${date})` : ""}`));
    const items = day.map((s) => ({
      sortKey: s.arriveMinutes ?? 0,
      text: `${s.arrive}-${s.depart}  ${s.poi.name}` +
        (s.waitMinutes > 0 ? ` (chờ mở cửa ${s.waitMinutes} phút)` : "") +
        (s.closedViolation ? "  ⚠ quá giờ đóng cửa" : ""),
    }));
    for (const m of result.plan?.food?.[i]?.meals ?? []) {
      if (!m.chosen) continue;
      const mealName = MEAL_LABELS[m.meal] ?? m.meal;
      items.push({ sortKey: m.startMinutes ?? 0, text: `${m.window}  [${mealName}] ${m.chosen.name}` });
    }
    const move = result.plan?.transport?.[i]?.hotelTransfer;
    if (move) {
      items.push({ sortKey: move.departMinutes, text: `${move.depart}-${move.arrive}  [Đổi chỗ ở] ${move.km} km, ${move.minutes} phút` });
    }
    const tr = result.plan?.transport?.[i]?.interProvinceTransfer;
    if (tr) {
      const range = tr.depart && tr.arrive ? `${tr.depart}-${tr.arrive}` : "Chuyển tỉnh";
      const modeName = MODE_LABELS[tr.mode] ?? tr.mode;
      const fromName = provLabel(tr.fromProvinceId, provinceNames);
      const toName = provLabel(tr.toProvinceId, provinceNames);
      items.push({
        sortKey: tr.departMinutes ?? 480,
        text: `${range}  [Liên tỉnh - ${modeName}] ${fromName} → ${toName} (${tr.km} km, ${tr.minutes} phút)`,
      });
    }
    items.sort((a, b) => a.sortKey - b.sortKey);
    const ul = el("ul");
    for (const item of items) ul.appendChild(el("li", item.text));
    wrap.appendChild(ul);
  });
  return wrap;
}

// Task C2: tab "Lịch trình" vẽ đủ 11 thành phần (thay cho renderAttach cũ chỉ có 5 mục + JSON thô).
export function renderAttach(result, options = {}) {
  const wrap = el("div");
  renderItinerary(wrap, buildItineraryViewModel(result, options));
  return wrap;
}

export const SCREENS = {
  group: { label: "Phân ngày", render: renderGroup },
  order: { label: "Lộ trình", render: renderOrder },
  schedule: { label: "Lịch giờ", render: renderSchedule },
  attach: { label: "Lịch trình đầy đủ", render: renderAttach },
};

export function buildRelaxationBanner(relaxations = []) {
  const applied = (Array.isArray(relaxations) ? relaxations : []).filter((r) => r && !r.skipped);
  if (applied.length === 0) return null;
  const box = el("div", null, "relaxation-banner");
  box.appendChild(el("strong", "Hệ thống đã nới lỏng ràng buộc mềm để lập lịch khả thi:"));
  const ul = el("ul");
  for (const r of applied) ul.appendChild(el("li", formatRelaxationItem(r)));
  box.appendChild(ul);
  return box;
}

export function renderFailureAdvice(resultBox, result, callbacks = {}) {
  resultBox.replaceChildren();
  const box = el("div", null, "failure-advice");
  box.setAttribute("role", "alert");
  box.appendChild(el("strong", `Không lập được lịch trình: ${result.reason ?? result.error ?? "Chưa tìm được phương án phù hợp."}`));
  const advice = result.budgetAdvice;
  if (advice) {
    box.appendChild(el("p", `Cận dưới ăn + ở tối thiểu (chưa gồm vé tham quan & đi lại): ${vnd(advice.minBudgetVnd)} (${advice.headcount ?? 1} khách, ${advice.rooms ?? 1} phòng, ${advice.nights ?? 0} đêm)`));
    box.appendChild(el("p", `Bình quân ăn + ở tối thiểu/ngày: ${vnd(advice.perDayVnd)} | Số ngày phù hợp ngân sách hiện tại: ${advice.suggestedDays} ngày`));
    const actions = el("div", null, "advice-actions");
    const recBudget = computeRecommendedBudget(advice.minBudgetVnd, callbacks.currentBudgetVnd);
    if (typeof callbacks.onApplyBudget === "function" && recBudget > 0) {
      const btn = el("button", `Tăng ngân sách lên ${vnd(recBudget)}`, "advice-btn");
      btn.type = "button";
      btn.addEventListener("click", () => callbacks.onApplyBudget(recBudget));
      actions.appendChild(btn);
    }
    const curDays = Number(callbacks.currentDays) || 0;
    const recDays = advice.suggestedDays >= 1 && (!curDays || advice.suggestedDays < curDays)
      ? advice.suggestedDays : (curDays > 1 ? curDays - 1 : 0);
    if (typeof callbacks.onApplyDays === "function" && recDays >= 1) {
      const btn = el("button", `Giảm xuống ${recDays} ngày`, "advice-btn");
      btn.type = "button";
      btn.addEventListener("click", () => callbacks.onApplyDays(recDays));
      actions.appendChild(btn);
    }
    if (actions.childNodes.length > 0) box.appendChild(actions);
  }
  const tried = (result.relaxations ?? []).filter((r) => r && !r.skipped).map(formatRelaxationItem).filter(Boolean);
  if (tried.length > 0) box.appendChild(el("p", `Đã thử nới lỏng: ${tried.join(" → ")}`));
  resultBox.appendChild(box);
}

export function renderScreen(resultBox, result, name, options = {}) {
  resultBox.replaceChildren();
  const relaxBanner = buildRelaxationBanner(result.relaxations);
  if (relaxBanner) resultBox.appendChild(relaxBanner);
  const warnings = result.warnings ?? [];
  if (warnings.length) {
    const text = warnings.map((w) => (WARNING_LABELS[w.code] ?? w.code) + (w.day ? ` (Ngày ${w.day})` : "")).join("; ");
    resultBox.appendChild(el("p", `⚠ Lưu ý (${warnings.length}): ${text}`, "warning-banner"));
  }
  const keys = Object.keys(SCREENS);
  const nav = el("div", null, "planner-tabs");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "Chế độ xem lịch trình");
  keys.forEach((key, idx) => {
    const btn = el("button", SCREENS[key].label, "planner-tab");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(key === name));
    btn.tabIndex = key === name ? 0 : -1;
    btn.addEventListener("click", () => renderScreen(resultBox, result, key, options));
    btn.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const next = keys[(idx + (e.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length];
      renderScreen(resultBox, result, next, options);
      resultBox.querySelector('.planner-tab[aria-selected="true"]')?.focus();
    });
    nav.appendChild(btn);
  });
  resultBox.appendChild(nav);
  const panel = el("div", null, "planner-tabpanel");
  panel.setAttribute("role", "tabpanel");
  panel.appendChild(SCREENS[name].render(result, options));
  resultBox.appendChild(panel);
}
