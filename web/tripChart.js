// Biểu đồ cho người dùng: mỗi ngày một vạch chi phí, bấm vào ngày nào thì mở ra từng khoản của ngày đó.
// Chỉ vẽ lại số lõi đã tính (plan.budget), không tự cộng tiền.
import { el } from "./plannerViewFormatters.js";

const KHOAN = [["activitiesVnd", "Tham quan"], ["foodVnd", "Ăn uống"], ["lodgingVnd", "Lưu trú"], ["transportVnd", "Đi lại"]];
const dong = (n) => `${Number(n ?? 0).toLocaleString("vi-VN")} đ`;

export function buildDayCosts(plan) {
  const days = plan?.budget?.perDay ?? [];
  const max = Math.max(1, ...days.map((d) => d.totalVnd));
  return days.map((d) => ({
    day: d.day,
    total: dong(d.totalVnd),
    percent: (d.totalVnd / max) * 100, // ngày tốn nhất dài kín hàng, các ngày khác dài theo tỉ lệ
    parts: KHOAN.map(([key, label]) => ({ label, text: dong(d[key]), percent: (d[key] / max) * 100 })),
  }));
}

function bar(percent) {
  const track = el("span", null, "trip-track");
  const fill = el("span", null, "trip-fill");
  fill.style.width = `${percent}%`;
  track.appendChild(fill);
  return track;
}

export function renderTripChart(container, plan, onOpenDev) {
  const days = buildDayCosts(plan);
  container.replaceChildren();
  if (days.length === 0) return;
  const box = el("section", null, "trip-chart");
  box.append(el("h3", "Mỗi ngày tốn bao nhiêu?"), el("p", "Bấm vào một ngày để xem tiền đi vào đâu.", "field-hint"));
  for (const d of days) {
    const row = el("details", null, "trip-day");
    const head = el("summary");
    head.append(el("span", `Ngày ${d.day}`), bar(d.percent), el("span", d.total, "trip-money"));
    row.appendChild(head);
    for (const p of d.parts) {
      const line = el("div", null, "trip-part");
      line.append(el("span", p.label), bar(p.percent), el("span", p.text, "trip-money"));
      row.appendChild(line);
    }
    box.appendChild(row);
  }
  box.appendChild(el("p", `Cả chuyến ${dong(plan.budget.totalVnd)}, còn dư ${dong(plan.budget.remainingVnd)}.`, "trip-sum"));
  const more = el("button", "Máy đã tính thế nào? Xem hậu trường", "link-button");
  more.type = "button";
  more.onclick = onOpenDev;
  box.appendChild(more);
  container.appendChild(box);
}
