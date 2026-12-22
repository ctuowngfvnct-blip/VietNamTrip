export function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

export function vnd(n) {
  return Number(n).toLocaleString("vi-VN") + " VND";
}

export const MODE_LABELS = { road: "Đường bộ", flight: "Máy bay" };
export const MEAL_LABELS = { breakfast: "Bữa sáng", lunch: "Bữa trưa", dinner: "Bữa tối" };
export const DETAIL_LABELS = {
  route: "Tuyến đường chi tiết",
  healthcare: "Cơ sở y tế gần nhất",
  context: "Thời tiết & ngữ cảnh",
  backup: "Phương án dự phòng",
  practicalGuide: "Mẹo thực tế",
  souvenirs: "Đặc sản & quà tặng",
};
export const WARNING_LABELS = {
  FEWER_POIS_THAN_DAYS: "Ít điểm phù hợp hơn số ngày",
  MAX_TRAVEL_EXCEEDED: "Thời gian di chuyển trong ngày vượt ngưỡng",
  NO_LODGING_AVAILABLE: "Chưa có dữ liệu lưu trú",
  NO_RESTAURANT_AVAILABLE: "Chưa có dữ liệu quán ăn",
  PINNED_OVER_CAPACITY: "Có điểm đã ghim không vừa số ngày",
  PINNED_NO_EVENING: "Có chỗ chơi tối đã ghim mà không còn tối nào hợp: hết đêm, trùng ngày đóng cửa, hoặc quá xa khách sạn",
  PINNED_OVER_BUDGET: "Có điểm đã ghim vượt phần tiền dành cho tham quan",
  PINNED_NOT_SELECTABLE: "Có chỗ đã ghim không phải điểm tham quan; quán ăn và khách sạn thì được ưu tiên khi xếp bữa, xếp phòng",
  NO_HOSPITAL_IN_PROVINCE: "Dữ liệu chưa có bệnh viện ở tỉnh này",
  INSUFFICIENT_RESTAURANTS: "Số quán ăn ít hơn 3 bữa/ngày",
};

export function provLabel(id, provinceNames) {
  return provinceNames?.get?.(id) ?? id;
}

export function formatRelaxationItem(item) {
  if (!item || typeof item !== "object") return "";
  if (item.rule === "dietary") return `Bỏ chế độ ăn (${(item.from ?? []).join(", ")})`;
  if (item.rule === "lodging_type" && item.skipped) return "Loại chỗ ở (bỏ qua — chưa áp dụng)";
  if (item.rule === "pace") return `Hạ nhịp độ: ${item.from} → ${item.to}`;
  if (item.rule === "interests") return `Bỏ sở thích cuối: ${item.dropped}`;
  return String(item.rule ?? "");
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
      ? `Chỉ được chọn tối đa ${maxSelect} sở thích (đã chọn ${count}/${maxSelect}).`
      : `Đã chọn ${count}/${maxSelect} sở thích.`;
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
