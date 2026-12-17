import {
  el, vnd, MODE_LABELS, MEAL_LABELS, DETAIL_LABELS, WARNING_LABELS,
  provLabel, formatRelaxationItem, computeRecommendedBudget,
  attachMaxSelectGuard, buildExplorerTable,
} from "./plannerViewFormatters.js";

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

function appendBudgetAndActivities(wrap, plan) {
  const b = plan.budget;
  const meta = [`${b.headcount ?? 1} khách`, `${b.rooms ?? 1} phòng`, `${b.vehicles ?? 1} xe`, `${b.nights ?? 0} đêm`];
  wrap.appendChild(el("h4", "Ngân sách"));
  wrap.appendChild(el("p", `Tổng chi ${vnd(b.totalVnd)} / ${vnd(b.budgetVnd)}, còn lại ${vnd(b.remainingVnd)} ` + (b.withinBudget ? "(trong ngân sách)" : "(VƯỢT NGÂN SÁCH)") + ` — ${meta.join(", ")}`));
  wrap.appendChild(el("h4", "Hoạt động tham quan"));
  for (const d of plan.activities) {
    wrap.appendChild(el("strong", `Ngày ${d.day}`));
    const ul = el("ul");
    for (const s of d.stops) ul.appendChild(el("li", `${s.arrive}-${s.depart} ${s.name}: ${s.explainReason}`));
    wrap.appendChild(ul);
  }
}

function appendFoodAndLodging(wrap, plan) {
  const headcount = plan.budget?.headcount ?? 1;
  wrap.appendChild(el("h4", "Ăn uống"));
  for (const d of plan.food) {
    wrap.appendChild(el("strong", `Ngày ${d.day}`));
    const ul = el("ul");
    for (const m of d.meals) {
      let pick = "Chưa có gợi ý";
      if (m.chosen) {
        const total = (m.chosen.priceVnd ?? 0) * headcount;
        const detail = headcount > 1 ? `${vnd(m.chosen.priceVnd)} × ${headcount} = ${vnd(total)}` : vnd(total);
        pick = `${m.chosen.name} (${detail})`;
      }
      const mealName = MEAL_LABELS[m.meal] ?? m.meal;
      ul.appendChild(el("li", `${mealName} (${m.window}): ${pick}`));
    }
    wrap.appendChild(ul);
  }
  wrap.appendChild(el("h4", "Lưu trú"));
  const lodgingList = el("ul");
  for (const d of plan.lodging) {
    if (!d.lodging || d.nightsCharged === 0) {
      lodgingList.appendChild(el("li", `Ngày ${d.day}: Không nghỉ qua đêm (0 VND)`));
    } else {
      const rooms = d.rooms ?? 1;
      const total = d.totalVnd ?? ((d.lodging.priceVnd ?? 0) * rooms);
      const detail = rooms > 1 ? `${vnd(d.lodging.priceVnd ?? 0)} × ${rooms} phòng = ${vnd(total)}` : vnd(total);
      lodgingList.appendChild(el("li", `Ngày ${d.day}: ${d.lodging.name} (${detail})`));
    }
  }
  wrap.appendChild(lodgingList);
}

export function renderAttach(result, { provinceNames } = {}) {
  const plan = result.plan;
  const wrap = el("div");
  appendBudgetAndActivities(wrap, plan);
  appendFoodAndLodging(wrap, plan);
  wrap.appendChild(el("h4", "Di chuyển"));
  const vehicles = plan.budget?.vehicles ?? 1;
  const transportList = el("ul");
  for (const d of plan.transport) {
    const total = (d.totalCostVnd ?? 0) * vehicles;
    const costText = vehicles > 1 ? `${vnd(d.totalCostVnd)} × ${vehicles} xe = ${vnd(total)}` : vnd(total);
    const tr = d.interProvinceTransfer;
    const trNote = tr
      ? ` [gồm ${MODE_LABELS[tr.mode] ?? tr.mode} ${provLabel(tr.fromProvinceId, provinceNames)} → ${provLabel(tr.toProvinceId, provinceNames)}: ${tr.km} km, ${tr.minutes} phút]`
      : "";
    transportList.appendChild(el("li", `Ngày ${d.day}: ${d.totalMinutes} phút, ${d.totalKm} km, ${costText}${trNote}`));
  }
  wrap.appendChild(transportList);
  for (const [key, label] of Object.entries(DETAIL_LABELS)) {
    const details = el("details", null, "planner-details");
    details.appendChild(el("summary", label));
    details.appendChild(el("pre", JSON.stringify(plan[key], null, 2)));
    wrap.appendChild(details);
  }
  return wrap;
}

export const SCREENS = {
  group: { label: "Phân ngày", render: renderGroup },
  order: { label: "Lộ trình", render: renderOrder },
  schedule: { label: "Lịch giờ", render: renderSchedule },
  attach: { label: "Chi tiết", render: renderAttach },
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
