export function el(tag, text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}

export function vnd(n) {
  return Number(n).toLocaleString("vi-VN") + " VND";
}

export function renderGroup(result) {
  const wrap = el("div");
  result.days.forEach((pois, i) => {
    wrap.appendChild(el("h4", `Day ${i + 1}`));
    const ul = el("ul");
    for (const poi of pois) {
      ul.appendChild(el("li", `${poi.name} (${poi.type}, ${poi.province_id})`));
    }
    wrap.appendChild(ul);
  });
  return wrap;
}

export function renderOrder(result) {
  const wrap = el("div");
  for (const d of result.orderedDays) {
    wrap.appendChild(el("h4", `Day ${d.day}`));
    wrap.appendChild(el("p", `Stay: ${d.lodging?.name ?? "-"}`));
    const ol = el("ol");
    for (const poi of d.stops) ol.appendChild(el("li", poi.name));
    wrap.appendChild(ol);
    wrap.appendChild(el("p", `Travel: ${d.travelMinutes} min (${d.algorithm})`));
  }
  return wrap;
}

export function renderSchedule(result) {
  const wrap = el("div");
  result.scheduledDays.forEach((day, i) => {
    const date = day[0]?.date ?? "";
    wrap.appendChild(el("h4", `Day ${i + 1} ${date}`));
    const items = day.map((s) => ({
      sortKey: s.arriveMinutes ?? 0,
      text: `${s.arrive}-${s.depart}  ${s.poi.name}` +
        (s.waitMinutes > 0 ? ` (wait ${s.waitMinutes} min)` : "") +
        (s.closedViolation ? "  ⚠ closed" : ""),
    }));
    for (const m of result.plan?.food?.[i]?.meals ?? []) {
      if (!m.chosen) continue;
      items.push({ sortKey: m.startMinutes ?? 0, text: `${m.window}  [${m.meal}] ${m.chosen.name}` });
    }
    const tr = result.plan?.transport?.[i]?.interProvinceTransfer;
    if (tr) {
      const timeRange = tr.depart && tr.arrive ? `${tr.depart}-${tr.arrive}` : "Transfer";
      items.push({ sortKey: tr.departMinutes ?? 480, text: `${timeRange}  [inter-province ${tr.mode}] ${tr.fromProvinceId} → ${tr.toProvinceId} (${tr.km} km, ${tr.minutes} min)` });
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
  const metaParts = [`${b.headcount ?? 1} guest(s)`, `${b.rooms ?? 1} room(s)`, `${b.vehicles ?? 1} vehicle(s)`, `${b.nights ?? 0} night(s)`];
  wrap.appendChild(el("h4", "Budget"));
  wrap.appendChild(el("p", `Total ${vnd(b.totalVnd)} of ${vnd(b.budgetVnd)}, remaining ${vnd(b.remainingVnd)} ` + (b.withinBudget ? "(within budget)" : "(OVER BUDGET)") + ` — ${metaParts.join(", ")}`));
  wrap.appendChild(el("h4", "Activities"));
  for (const d of plan.activities) {
    wrap.appendChild(el("strong", `Day ${d.day}`));
    const ul = el("ul");
    for (const s of d.stops) ul.appendChild(el("li", `${s.arrive}-${s.depart} ${s.name}: ${s.explainReason}`));
    wrap.appendChild(ul);
  }
}

function appendFoodAndLodging(wrap, plan) {
  const headcount = plan.budget?.headcount ?? 1;
  wrap.appendChild(el("h4", "Food"));
  for (const d of plan.food) {
    wrap.appendChild(el("strong", `Day ${d.day}`));
    const ul = el("ul");
    for (const m of d.meals) {
      let pick = "-";
      if (m.chosen) {
        const total = (m.chosen.priceVnd ?? 0) * headcount;
        const priceDetail = headcount > 1 ? `${vnd(m.chosen.priceVnd)} x ${headcount} = ${vnd(total)}` : vnd(total);
        pick = `${m.chosen.name} (${priceDetail})`;
      }
      ul.appendChild(el("li", `${m.meal} ${m.window}: ${pick}`));
    }
    wrap.appendChild(ul);
  }
  wrap.appendChild(el("h4", "Lodging"));
  const lodgingList = el("ul");
  for (const d of plan.lodging) {
    if (!d.lodging || d.nightsCharged === 0) {
      lodgingList.appendChild(el("li", `Day ${d.day}: No overnight stay (0 VND)`));
    } else {
      const rooms = d.rooms ?? 1;
      const total = d.totalVnd ?? ((d.lodging.priceVnd ?? 0) * rooms);
      const detail = rooms > 1 ? `${vnd(d.lodging.priceVnd ?? 0)} x ${rooms} rooms = ${vnd(total)}` : vnd(total);
      lodgingList.appendChild(el("li", `Day ${d.day}: ${d.lodging.name} (${detail})`));
    }
  }
  wrap.appendChild(lodgingList);
}

export function renderAttach(result) {
  const plan = result.plan;
  const wrap = el("div");
  appendBudgetAndActivities(wrap, plan);
  appendFoodAndLodging(wrap, plan);

  wrap.appendChild(el("h4", "Transport"));
  const vehicles = plan.budget?.vehicles ?? 1;
  const transportList = el("ul");
  for (const d of plan.transport) {
    const total = (d.totalCostVnd ?? 0) * vehicles;
    const costText = vehicles > 1 ? `${vnd(d.totalCostVnd)} x ${vehicles} vehicles = ${vnd(total)}` : vnd(total);
    const tr = d.interProvinceTransfer;
    const transferNote = tr ? ` [includes ${tr.mode} ${tr.fromProvinceId}→${tr.toProvinceId}: ${tr.km} km, ${tr.minutes} min]` : "";
    transportList.appendChild(el("li", `Day ${d.day}: ${d.totalMinutes} min, ${d.totalKm} km, ${costText}${transferNote}`));
  }
  wrap.appendChild(transportList);

  for (const key of ["route", "healthcare", "context", "backup", "practicalGuide", "souvenirs"]) {
    const details = el("details");
    details.appendChild(el("summary", key));
    details.appendChild(el("pre", JSON.stringify(plan[key], null, 2)));
    wrap.appendChild(details);
  }
  return wrap;
}

export const SCREENS = {
  group: { label: "Group", render: renderGroup },
  order: { label: "Order", render: renderOrder },
  schedule: { label: "Schedule", render: renderSchedule },
  attach: { label: "Attach", render: renderAttach },
};

export function formatRelaxationItem(item) {
  if (!item || typeof item !== "object") return "";
  if (item.rule === "dietary") return `Bỏ chế độ ăn (${(item.from ?? []).join(", ")})`;
  if (item.rule === "lodging_type" && item.skipped) return "Loại chỗ ở (bỏ qua — chưa áp dụng)";
  if (item.rule === "pace") return `Hạ nhịp độ: ${item.from} → ${item.to}`;
  if (item.rule === "interests") return `Bỏ sở thích cuối: ${item.dropped}`;
  return String(item.rule ?? "");
}

export function buildRelaxationBanner(relaxations = []) {
  const applied = (Array.isArray(relaxations) ? relaxations : []).filter((r) => r && !r.skipped);
  if (applied.length === 0) return null;
  const box = el("div");
  box.className = "relaxation-banner";
  box.style.cssText = "background:#eef6ff;border-left:4px solid #1976d2;padding:8px 10px;margin:8px 0;";
  box.appendChild(el("strong", "Hệ thống đã nới lỏng ràng buộc mềm để lập lịch khả thi:"));
  const ul = el("ul");
  for (const r of applied) ul.appendChild(el("li", formatRelaxationItem(r)));
  box.appendChild(ul);
  return box;
}

export function renderFailureAdvice(resultBox, result, callbacks = {}) {
  resultBox.replaceChildren();
  const box = el("div");
  box.className = "failure-advice";
  box.style.cssText = "background:#fff4f4;border-left:4px solid #c62828;padding:10px;margin:8px 0;";
  box.appendChild(el("strong", `Không lập được lịch trình (${result.error ?? "ERROR"}): ` + (result.reason ?? "")));
  const advice = result.budgetAdvice;
  if (advice) {
    const info = el("div");
    info.appendChild(el("p", `Chi phí tối thiểu ước tính: ${vnd(advice.minBudgetVnd)} (${advice.headcount ?? 1} khách, ${advice.rooms ?? 1} phòng, ${advice.nights ?? 0} đêm)`));
    info.appendChild(el("p", `Chi phí tối thiểu/ngày: ${vnd(advice.perDayVnd)} | Số ngày gợi ý với ngân sách hiện tại: ${advice.suggestedDays} ngày`));
    const actions = el("div");
    if (typeof callbacks.onApplyBudget === "function" && advice.minBudgetVnd > 0) {
      const btn = el("button", `Đặt ngân sách ${vnd(advice.minBudgetVnd)}`);
      btn.type = "button";
      btn.addEventListener("click", () => callbacks.onApplyBudget(advice.minBudgetVnd));
      actions.appendChild(btn);
    }
    if (typeof callbacks.onApplyDays === "function" && advice.suggestedDays >= 1) {
      const btn = el("button", `Đổi thành ${advice.suggestedDays} ngày`);
      btn.type = "button";
      btn.style.marginLeft = "6px";
      btn.addEventListener("click", () => callbacks.onApplyDays(advice.suggestedDays));
      actions.appendChild(btn);
    }
    if (actions.childNodes.length > 0) info.appendChild(actions);
    box.appendChild(info);
  }
  const tried = (result.relaxations ?? []).map(formatRelaxationItem).filter(Boolean);
  if (tried.length > 0) {
    box.appendChild(el("p", `Đã thử nới lỏng: ${tried.join(" → ")}`));
  }
  resultBox.appendChild(box);
}

export function renderScreen(resultBox, result, name) {
  resultBox.replaceChildren();
  const relaxBanner = buildRelaxationBanner(result.relaxations);
  if (relaxBanner) resultBox.appendChild(relaxBanner);
  const warnings = result.warnings ?? [];
  if (warnings.length) {
    resultBox.appendChild(el("p", `⚠ ${warnings.length} warning(s): ` + warnings.map((w) => w.code + (w.day ? ` (day ${w.day})` : "")).join(", ")));
  }
  const nav = el("div");
  for (const [key, screen] of Object.entries(SCREENS)) {
    const button = el("button", screen.label);
    button.type = "button";
    button.disabled = key === name;
    button.addEventListener("click", () => renderScreen(resultBox, result, key));
    nav.appendChild(button);
  }
  resultBox.appendChild(nav);
  resultBox.appendChild(SCREENS[name].render(result));
}

export function buildExplorerTable(provinces, completed, explored, unlocked, tripIds) {
  const table = document.createElement("table");
  table.style.borderCollapse = "collapse";
  table.style.fontSize = "13px";
  for (const p of provinces) {
    let status = "Còn khóa";
    if (completed.includes(p.id)) status = "Đã hoàn thành";
    else if (explored.includes(p.id)) status = "Đã khám phá";
    else if (unlocked.includes(p.id)) status = "Đã mở";
    const row = document.createElement("tr");
    const nameCell = el("td", (tripIds.includes(p.id) ? "★ " : "") + p.name);
    const statusCell = el("td", status);
    nameCell.style.padding = "2px 8px 2px 0";
    statusCell.style.color = status === "Còn khóa" ? "#999" : "#1a7f37";
    row.append(nameCell, statusCell);
    table.appendChild(row);
  }
  return table;
}
