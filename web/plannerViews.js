import {
  el, vnd, MODE_LABELS, MEAL_LABELS, WARNING_LABELS,
  provLabel, formatRelaxationItem, failureReason, isBudgetRelatedFailure, computeRecommendedBudget,
  attachMaxSelectGuard, buildExplorerTable,
} from "./plannerViewFormatters.js";
import { buildItineraryViewModel, renderItinerary } from "./itinerary.js";

export { el, vnd, formatRelaxationItem, computeRecommendedBudget, attachMaxSelectGuard, buildExplorerTable };

export function renderGroup(result, { provinceNames } = {}) {
  const wrap = el("div");
  result.days.forEach((pois, i) => {
    wrap.appendChild(el("h4", `Day ${i + 1}`));
    if (pois.length === 0) {
      wrap.appendChild(el("p", "No places planned for this day.", "field-hint"));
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
    wrap.appendChild(el("h4", `Day ${d.day}`));
    wrap.appendChild(el("p", `Stay: ${d.lodging?.name ?? "No overnight stay"}`));
    const ol = el("ol");
    for (const poi of d.stops) ol.appendChild(el("li", poi.name));
    wrap.appendChild(ol);
    if (d.evening) wrap.appendChild(el("p", `Evening: ${d.evening.name}`));
    wrap.appendChild(el("p", `Travel during the day: ${d.travelMinutes} min`));
  }
  return wrap;
}

export function renderSchedule(result, { provinceNames } = {}) {
  const wrap = el("div");
  result.scheduledDays.forEach((day, i) => {
    const date = day[0]?.date ?? "";
    wrap.appendChild(el("h4", `Day ${i + 1}${date ? ` (${date})` : ""}`));
    const items = day.map((s) => ({
      sortKey: s.arriveMinutes ?? 0,
      text: `${s.arrive}-${s.depart}  ${s.poi.name}` +
        (s.waitMinutes > 0 ? ` (wait for opening ${s.waitMinutes} min)` : "") +
        (s.closedViolation ? "  ⚠ after closing time" : ""),
    }));
    for (const m of result.plan?.food?.[i]?.meals ?? []) {
      if (!m.chosen) continue;
      const mealName = MEAL_LABELS[m.meal] ?? m.meal;
      items.push({ sortKey: m.startMinutes ?? 0, text: `${m.window}  [${mealName}] ${m.chosen.name}` });
    }
    const move = result.plan?.transport?.[i]?.hotelTransfer;
    if (move) {
      items.push({ sortKey: move.departMinutes, text: `${move.depart}-${move.arrive}  [Change hotel] ${move.km} km, ${move.minutes} min` });
    }
    const tr = result.plan?.transport?.[i]?.interProvinceTransfer;
    if (tr) {
      const range = tr.depart && tr.arrive ? `${tr.depart}-${tr.arrive}` : "Province transfer";
      const modeName = MODE_LABELS[tr.mode] ?? tr.mode;
      const fromName = provLabel(tr.fromProvinceId, provinceNames);
      const toName = provLabel(tr.toProvinceId, provinceNames);
      items.push({
        sortKey: tr.departMinutes ?? 480,
        text: `${range}  [Between provinces - ${modeName}] ${fromName} → ${toName} (${tr.km} km, ${tr.minutes} min)`,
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
  group: { label: "By day", render: renderGroup },
  order: { label: "Route", render: renderOrder },
  schedule: { label: "Timetable", render: renderSchedule },
  attach: { label: "Full itinerary", render: renderAttach },
};

export function buildRelaxationBanner(relaxations = []) {
  const applied = (Array.isArray(relaxations) ? relaxations : []).filter((r) => r && !r.skipped);
  if (applied.length === 0) return null;
  const box = el("div", null, "relaxation-banner");
  box.appendChild(el("strong", "We relaxed some preferences to make this trip possible:"));
  const ul = el("ul");
  for (const r of applied) ul.appendChild(el("li", formatRelaxationItem(r)));
  box.appendChild(ul);
  return box;
}

export function renderFailureAdvice(resultBox, result, callbacks = {}) {
  resultBox.replaceChildren();
  const box = el("div", null, "failure-advice");
  box.setAttribute("role", "alert");
  box.appendChild(el("strong", `Could not create an itinerary: ${failureReason(result, callbacks.provinceNames)}.`));
  const advice = result.budgetAdvice;
  if (isBudgetRelatedFailure(result, advice, callbacks.currentBudgetVnd)) {
    box.appendChild(el("p", `Minimum for food and lodging (tickets and transport not included): ${vnd(advice.minBudgetVnd)} (travelers: ${advice.headcount ?? 1}, rooms: ${advice.rooms ?? 1}, nights: ${advice.nights ?? 0})`));
    box.appendChild(el("p", `Minimum food and lodging per day: ${vnd(advice.perDayVnd)} | Days your current budget can cover: ${advice.suggestedDays}`));
    const actions = el("div", null, "advice-actions");
    const recBudget = computeRecommendedBudget(advice.minBudgetVnd, callbacks.currentBudgetVnd);
    if (typeof callbacks.onApplyBudget === "function" && recBudget > 0) {
      const btn = el("button", `Raise budget to ${vnd(recBudget)}`, "advice-btn");
      btn.type = "button";
      btn.addEventListener("click", () => callbacks.onApplyBudget(recBudget));
      actions.appendChild(btn);
    }
    const curDays = Number(callbacks.currentDays) || 0;
    const recDays = advice.suggestedDays >= 1 && (!curDays || advice.suggestedDays < curDays)
      ? advice.suggestedDays : (curDays > 1 ? curDays - 1 : 0);
    if (typeof callbacks.onApplyDays === "function" && recDays >= 1) {
      const btn = el("button", `Shorten to ${recDays} ${recDays === 1 ? "day" : "days"}`, "advice-btn");
      btn.type = "button";
      btn.addEventListener("click", () => callbacks.onApplyDays(recDays));
      actions.appendChild(btn);
    }
    if (actions.childNodes.length > 0) box.appendChild(actions);
  }
  const tried = (result.relaxations ?? []).filter((r) => r && !r.skipped).map(formatRelaxationItem).filter(Boolean);
  if (tried.length > 0) box.appendChild(el("p", `Already tried relaxing: ${tried.join(" → ")}`));
  resultBox.appendChild(box);
}

export function renderScreen(resultBox, result, name, options = {}) {
  resultBox.replaceChildren();
  const relaxBanner = buildRelaxationBanner(result.relaxations);
  if (relaxBanner) resultBox.appendChild(relaxBanner);
  const warnings = result.warnings ?? [];
  if (warnings.length) {
    const text = warnings.map((w) => (WARNING_LABELS[w.code] ?? w.code) + (w.day ? ` (Day ${w.day})` : "")).join("; ");
    resultBox.appendChild(el("p", `⚠ Notes (${warnings.length}): ${text}`, "warning-banner"));
  }
  const keys = Object.keys(SCREENS);
  const nav = el("div", null, "planner-tabs");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "Itinerary view");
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
