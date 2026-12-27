export function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

export function vnd(n) {
  return Number(n).toLocaleString("en-US") + " VND";
}

export const MODE_LABELS = { road: "Road", flight: "Flight" };
export const MEAL_LABELS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
export const DETAIL_LABELS = {
  route: "Detailed route",
  healthcare: "Nearest healthcare",
  context: "Weather & context",
  backup: "Backup plans",
  practicalGuide: "Practical tips",
  souvenirs: "Local specialties & gifts",
};
export const WARNING_LABELS = {
  FEWER_POIS_THAN_DAYS: "Fewer matching places than days",
  MAX_TRAVEL_EXCEEDED: "Travel time for the day is over the limit",
  NO_LODGING_AVAILABLE: "No lodging data yet",
  NO_RESTAURANT_AVAILABLE: "No restaurant data yet",
  PINNED_OVER_CAPACITY: "Some pinned places do not fit in the number of days",
  PINNED_NO_EVENING: "A pinned evening place has no suitable evening: no nights left, closed that day, or too far from the hotel",
  PINNED_OVER_BUDGET: "Some pinned places exceed the sightseeing budget",
  PINNED_NOT_SELECTABLE: "Some pinned places are not sights; pinned restaurants and hotels are preferred when choosing meals and rooms",
  NO_HOSPITAL_IN_PROVINCE: "No hospital data for this province yet",
  INSUFFICIENT_RESTAURANTS: "Not enough restaurants for 3 meals a day",
};

export function provLabel(id, provinceNames) {
  return provinceNames?.get?.(id) ?? id;
}

export function formatRelaxationItem(item) {
  if (!item || typeof item !== "object") return "";
  if (item.rule === "dietary") return `Dropped dietary preference (${(item.from ?? []).join(", ")})`;
  if (item.rule === "lodging_type" && item.skipped) return "Lodging type (skipped, not applied yet)";
  if (item.rule === "pace") return `Slower pace: ${item.from} → ${item.to}`;
  if (item.rule === "interests") return `Dropped last interest: ${item.dropped}`;
  return String(item.rule ?? "");
}

// Lõi trả câu lý do bằng tiếng Việt kèm mã lỗi. Giao diện dựng câu tiếng Anh từ mã, nên không phải sửa lõi.
const FAILURE_TEXT = {
  BUDGET_EXCEEDED: (v) => v.totalVnd ? `this plan would cost ${vnd(v.totalVnd)}, over your budget of ${vnd(v.budgetVnd)}` : "the trip costs more than your budget",
  CLOSED_VIOLATION: (v, name) => `${name(v.poiId)} is closed at the planned time on day ${v.day}`,
  DAY_TRAVEL_EXCEEDED: (v) => `day ${v.day} has too much travel (${v.travelMinutes} min, limit ${v.limitMinutes})`,
  DAY_POI_LIMIT_EXCEEDED: (v) => `day ${v.day} has too many places (${v.count}, limit ${v.limit})`,
  DAY_ACTIVE_TIME_EXCEEDED: (v) => `day ${v.day} is too long (${v.spanMinutes} min, limit ${v.limitMinutes})`,
  DAY_PAST_MIDNIGHT: (v) => `day ${v.day} would end after midnight`,
  EVENING_DOES_NOT_FIT: (v, name) => `${name(v.poiId)} does not fit in the evening of day ${v.day}`,
  EMPTY_DAY: (v) => `no place fits on day ${v.day}`,
  NIGHT_WITHOUT_LODGING: (v) => `there is no suitable place to stay on night ${v.day}`,
  PROVINCE_DROPPED: (v, name, province) => `no place could be scheduled in ${province(v.provinceId)}`,
  PROVINCES_EXCEED_DAYS: (v) => `${v.provinces} provinces need at least ${v.provinces} days, but this trip has ${v.days}`,
  MEAL_MISSING: (v) => `no restaurant is open for ${v.meal} on day ${v.day}`,
};

export function isBudgetRelatedFailure(result, advice, currentBudgetVnd = 0) {
  if (!advice) return false;
  const violations = result?.validation?.violations ?? [];
  if (result?.error === "BUDGET_EXCEEDED" || violations.some((v) => v?.code === "BUDGET_EXCEEDED")) {
    return true;
  }
  const cur = Number(currentBudgetVnd);
  return Number.isFinite(cur) && advice.minBudgetVnd > 0 && cur < advice.minBudgetVnd;
}

export function failureReason(result, provinceNames) {
  const violations = result?.validation?.violations ?? [];
  const first = violations.find((v) => v.code === "BUDGET_EXCEEDED") ?? violations[0] ?? { code: result?.error };
  const hasPetReject = (result?.rejected ?? []).some((r) => r?.reasons?.some((x) => x?.code === "PET_UNFRIENDLY"));
  if (hasPetReject && first.code === "NIGHT_WITHOUT_LODGING") {
    return `no pet-friendly lodging is available on night ${first.day} (try turning off "With pets" or choosing another province)`;
  }
  if (hasPetReject && first.code === "MEAL_MISSING") {
    return `no pet-friendly restaurant is open for ${first.meal} on day ${first.day} (try turning off "With pets" or choosing another province)`;
  }
  if (hasPetReject && first.code === "NO_FEASIBLE_SET" && (result?.validPois ?? []).length === 0) {
    return 'no pet-friendly lodging or restaurant matches these choices (try turning off "With pets" or choosing another province)';
  }
  const name = (id) => result?.validPois?.find((p) => p.id === id)?.name ?? id;
  return FAILURE_TEXT[first.code]?.(first, name, (id) => provLabel(id, provinceNames)) ?? "no plan fits these choices";
}

export function computeRecommendedBudget(minBudgetVnd, currentBudgetVnd = 0) {
  const base = Math.ceil(((minBudgetVnd || 0) * 1.5) / 100000) * 100000;
  if (currentBudgetVnd >= base && currentBudgetVnd > 0) {
    return Math.ceil(Math.max(currentBudgetVnd * 1.25, currentBudgetVnd + 500000) / 100000) * 100000;
  }
  return Math.max(base, 500000);
}

export function attachMaxSelectGuard(container, maxSelect, hintEl) {
  const updateHint = (hitLimit = false) => {
    const count = container.querySelectorAll('input[type="checkbox"]:checked').length;
    if (!hintEl) return;
    hintEl.textContent = hitLimit
      ? `You can choose up to ${maxSelect} interests (${count}/${maxSelect} chosen).`
      : `${count}/${maxSelect} interests chosen.`;
    hintEl.className = hitLimit ? "field-hint is-limit" : "field-hint";
  };
  container.addEventListener("change", (e) => {
    if (e.target?.type !== "checkbox") return;
    const checked = container.querySelectorAll('input[type="checkbox"]:checked');
    if (checked.length > maxSelect) {
      e.target.checked = false;
      updateHint(true);
      return;
    }
    updateHint(false);
  });
  updateHint(false);
}

export function buildExplorerTable(provinces, completed, explored, tripIds) {
  const table = document.createElement("table");
  table.style.borderCollapse = "collapse";
  table.style.fontSize = "13px";
  for (const p of provinces) {
    let status = "Locked";
    if (completed.includes(p.id)) status = "Unlocked";
    else if (explored.includes(p.id)) status = "Started";
    const row = document.createElement("tr");
    const nameCell = el("td", (tripIds.includes(p.id) ? "★ " : "") + p.name);
    const statusCell = el("td", status);
    nameCell.style.padding = "2px 8px 2px 0";
    statusCell.style.color = status === "Locked" ? "#999" : "#1a7f37";
    row.append(nameCell, statusCell);
    table.appendChild(row);
  }
  return table;
}
