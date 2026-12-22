// Biểu đồ chuyến đi cho người dùng: mỗi ngày một hàng, xem theo lịch, tiền hoặc đường đi.
// Mọi nút chỉnh chỉ gửi yêu cầu mới qua onEdit; tám bước trong lõi tính lại, biểu đồ không tự tính lịch.
import { el } from "./plannerViewFormatters.js";
import { buildTrip, dong, duration } from "./tripData.js";

const VIEWS = {
  plan: { label: "Lịch", dev: "schedule", link: "Giờ giấc được xếp thế nào?" },
  money: { label: "Tiền", dev: "validate", link: "Máy giữ ngân sách thế nào?" },
  road: { label: "Đường đi", dev: "tsp", link: "Máy chọn đường ngắn thế nào?" },
};
const PARTS = [["activitiesVnd", "Tham quan"], ["foodVnd", "Ăn uống"], ["lodgingVnd", "Lưu trú"], ["transportVnd", "Đi lại"]];
const PACES = [["relaxed", "Thư thả"], ["balanced", "Cân bằng"], ["packed", "Dày đặc"]];

const names = new Map(); // nhớ tên các điểm đã bỏ để còn cho lấy lại
let ui = null; // đang xem gì; giữ nguyên qua các lần tính lại

export function resetTripChart(profile) {
  ui = { view: "plan", day: 1, stop: null, budget: profile.budgetVnd };
}

function button(text, onClick, className = "link-button") {
  const b = el("button", text, className);
  b.type = "button";
  b.onclick = onClick;
  return b;
}

function choices(label, items, active, onPick) {
  const box = el("div", null, "trip-choices");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", label);
  for (const [value, text] of items) {
    const b = button(text, () => value !== active && onPick(value), "trip-choice");
    b.setAttribute("aria-pressed", String(value === active));
    box.appendChild(b);
  }
  return box;
}

/**
 * @param {{ result, profile, provinceNames, note?: string, canUndo?: boolean }} data
 * @param {{ onEdit: (action) => void, onUndo: () => void, onOpenDev: (id: string) => void }} on
 */
export function renderTripChart(container, data, on) {
  const { profile } = data;
  const trip = buildTrip(data.result, data.provinceNames);
  for (const d of trip.days) for (const s of d.stops) {
    names.set(s.id, s.name);
    if (s.rainPlan) names.set(s.rainPlan.id, s.rainPlan.name);
  }
  const keep = new Set(profile.mustVisit ?? []);
  const redraw = () => renderTripChart(container, data, on);
  ui.day = Math.min(ui.day, trip.days.length);

  const box = el("section", null, "trip-chart");
  box.append(el("h3", "Chuyến đi của bạn"),
    el("p", `${trip.days.length} ngày, ${trip.provinceCount} tỉnh, ${trip.stopCount} điểm tham quan. Đi đường ${duration(trip.minutes)} (${trip.km} km). Tốn ${dong(trip.total)}, còn dư ${dong(trip.remaining)}.`));
  const note = el("p", data.note ?? "", "trip-note");
  note.setAttribute("role", "status");
  if (data.canUndo) note.append(" ", button("Hoàn tác", on.onUndo));
  box.append(note, choices("Xem theo", Object.entries(VIEWS).map(([k, v]) => [k, v.label]), ui.view, (v) => { ui.view = v; redraw(); }));

  const hint = { plan: "Bấm vào một ô để xem hoặc đổi điểm đó.", money: "Bấm vào một ngày để xem tiền đi vào đâu.", road: "Bấm vào một ngày để xem từng chặng." }[ui.view];
  const read = el("p", hint, "field-hint");
  const say = (text) => ({ onpointerenter: () => { read.textContent = text; }, onfocus: () => { read.textContent = text; }, onpointerleave: () => { read.textContent = hint; }, onblur: () => { read.textContent = hint; } });
  box.appendChild(read);

  const chart = el("div", null, "trip-days");
  if (ui.view === "plan") chart.appendChild(hourScale(trip));
  const max = Math.max(1, ...trip.days.map((d) => (ui.view === "money" ? d.money.totalVnd : d.minutes)));
  for (const d of trip.days) {
    const open = d.day === ui.day;
    const toggle = () => { ui.day = open ? 0 : d.day; ui.stop = null; redraw(); };
    const row = el("div", null, "trip-row");
    const head = button("", toggle, "trip-day-name");
    head.append(el("strong", `Ngày ${d.day}`), el("small", d.date));
    head.setAttribute("aria-expanded", String(open));
    row.appendChild(head);
    if (ui.view === "plan") row.appendChild(timeline(d, trip, keep, say, (id) => { ui.day = d.day; ui.stop = id; redraw(); }));
    else {
      const value = ui.view === "money" ? d.money.totalVnd : d.minutes;
      row.classList.add("has-value");
      const track = bar((value / max) * 100);
      track.onclick = toggle;
      row.append(track, el("span", ui.view === "money" ? dong(value) : duration(value), "trip-money"));
    }
    chart.appendChild(row);
    if (open) chart.appendChild({ plan: planDetail, money: moneyDetail, road: roadDetail }[ui.view](d, { keep, on, redraw, max }));
  }
  box.appendChild(chart);
  if (ui.view === "plan") {
    const key = el("p", null, "trip-key");
    for (const [cls, text] of [["stop", "Tham quan"], ["meal", "Bữa ăn"], ["move", "Sang tỉnh khác hoặc đổi chỗ ở"]]) key.appendChild(el("span", text, `is-${cls}`));
    box.appendChild(key);
  }
  box.append(controls(profile, on), button(VIEWS[ui.view].link, () => on.onOpenDev(VIEWS[ui.view].dev)));
  container.replaceChildren(box);
}

function bar(percent) {
  const track = el("span", null, "trip-track");
  const fill = el("span", null, "trip-fill");
  fill.style.width = `${percent}%`;
  track.appendChild(fill);
  return track;
}

const at = (minute, trip) => `${((minute - trip.from) / (trip.to - trip.from)) * 100}%`;

function hourScale(trip) {
  const row = el("div", null, "trip-row trip-hours");
  const line = el("div", null, "trip-line");
  for (let h = Math.ceil(trip.from / 60); h * 60 <= trip.to; h += 3) {
    const t = el("span", `${h}h`);
    t.style.left = at(h * 60, trip);
    line.appendChild(t);
  }
  row.append(el("span"), line);
  return row;
}

function timeline(d, trip, keep, say, onStop) {
  const line = el("div", null, "trip-line");
  const put = (node, start, end, text) => {
    node.style.left = at(start, trip);
    node.style.width = `calc(${at(trip.from + end - start, trip)} - 2px)`;
    Object.assign(node, say(text));
    line.appendChild(node);
  };
  for (const m of d.moves) if (m.far && m.start !== undefined) put(el("span", null, "trip-block is-move"), m.start, m.end, `${m.window} ${m.from} sang ${m.to}`);
  for (const m of d.meals) put(el("span", null, "trip-block is-meal"), m.start, m.end, `${m.window} ${m.label}: ${m.name}`);
  for (const s of d.stops) {
    const b = button(keep.has(s.id) ? "★" : "", () => onStop(s.id), "trip-block is-stop");
    b.setAttribute("aria-label", `${s.name}, ${s.arrive} đến ${s.depart}`);
    b.setAttribute("aria-pressed", String(ui.stop === s.id));
    put(b, s.start, s.end, `${s.arrive}-${s.depart} ${s.name}`);
  }
  return line;
}

function planDetail(d, { keep, on, redraw }) {
  const box = el("div", null, "trip-detail");
  const items = [
    ...d.stops.map((s) => ({ start: s.start, stop: s })),
    ...d.meals.map((m) => ({ start: m.start, text: `${m.window}  ${m.label}: ${m.name}, ${dong(m.price)}/người` })),
    ...d.moves.filter((m) => m.far).map((m) => ({ start: m.start ?? 0, text: `${m.window}  ${m.fly ? "Bay" : "Đi xe"} từ ${m.from} sang ${m.to}` })),
  ].sort((a, b) => a.start - b.start);
  for (const it of items) {
    if (!it.stop) { box.appendChild(el("p", it.text)); continue; }
    const s = it.stop, open = ui.stop === s.id;
    const head = button(`${s.arrive}-${s.depart}  ${keep.has(s.id) ? "★ " : ""}${s.evening ? "Buổi tối: " : ""}${s.name}`, () => { ui.stop = open ? null : s.id; redraw(); }, "trip-stop");
    head.setAttribute("aria-expanded", String(open));
    box.appendChild(head);
    if (!open) continue;
    const more = el("div", null, "trip-stop-more");
    more.appendChild(el("p", `${s.reason}. Vé khoảng ${dong(s.price)}/người${s.wait ? `, chờ mở cửa ${s.wait} phút` : ""}.`));
    const actions = el("div", null, "trip-actions");
    actions.append(
      button("Bỏ điểm này", () => on.onEdit({ type: "remove", id: s.id })),
      keep.has(s.id) ? button("Thôi giữ", () => on.onEdit({ type: "unkeep", id: s.id })) : button("★ Nhất định phải đi", () => on.onEdit({ type: "keep", id: s.id })));
    if (s.rainPlan) actions.appendChild(button(`Sợ mưa? Đổi sang ${s.rainPlan.name}`, () => on.onEdit({ type: "swap", id: s.id, to: s.rainPlan.id })));
    more.appendChild(actions);
    box.appendChild(more);
  }
  if (d.stops.length === 0) box.appendChild(el("p", "Ngày này chưa có điểm tham quan."));
  const facts = [
    d.hotel && `Ngủ ở ${d.hotel.name}, ${dong(d.hotel.priceVnd)}/phòng.`,
    d.weather.length && `Thời tiết: ${d.weather.join("; ")}.`,
    d.hospital && `Bệnh viện gần nhất: ${d.hospital.name}, cách nơi nghỉ ${d.hospital.minutes} phút.`,
  ].filter(Boolean);
  if (facts.length) box.appendChild(el("p", facts.join(" "), "trip-facts"));
  return box;
}

function lines(rows) {
  const box = el("div", null, "trip-detail");
  for (const [label, percent, value] of rows) {
    const line = el("div", null, "trip-part");
    line.append(el("span", label), bar(percent), el("span", value, "trip-money"));
    box.appendChild(line);
  }
  return box;
}

const moneyDetail = (d, { max }) => lines(PARTS.map(([k, label]) => [label, (d.money[k] / max) * 100, dong(d.money[k])]));

function roadDetail(d, { max }) {
  const box = lines(d.moves.map((m) => [`${m.from} → ${m.to}`, (m.minutes / max) * 100, `${duration(m.minutes)}, ${m.km.toLocaleString("vi-VN")} km`]));
  box.classList.add("is-road");
  return box;
}

function controls(profile, on) {
  const box = el("div", null, "trip-controls");
  const set = (field, value) => on.onEdit({ type: "set", field, value });
  const line = (label, ...nodes) => { const r = el("div", null, "trip-control"); r.append(el("span", label), ...nodes); box.appendChild(r); };
  box.appendChild(el("h4", "Đổi thử xem sao"));

  const less = button("−", () => set("days", profile.days - 1), "trip-step");
  const plus = button("+", () => set("days", profile.days + 1), "trip-step");
  less.disabled = profile.days <= 1;
  plus.disabled = profile.days >= 14;
  less.setAttribute("aria-label", "Bớt một ngày");
  plus.setAttribute("aria-label", "Thêm một ngày");
  const days = el("div", null, "trip-stepper");
  days.append(less, el("strong", `${profile.days} ngày`), plus);
  line("Đi mấy ngày", days);
  line("Nhịp độ", choices("Nhịp độ", PACES, profile.pace, (v) => set("pace", v)));

  const slider = el("input");
  const step = ui.budget >= 5_000_000 ? 500_000 : 100_000;
  Object.assign(slider, { type: "range", step, min: Math.max(step, Math.floor((Math.min(ui.budget, profile.budgetVnd) * 0.4) / step) * step), max: Math.ceil((Math.max(ui.budget, profile.budgetVnd) * 2) / step) * step });
  slider.value = profile.budgetVnd;
  slider.setAttribute("aria-label", "Ngân sách");
  const shown = el("span", dong(profile.budgetVnd), "trip-money");
  slider.oninput = () => { shown.textContent = dong(slider.value); };
  slider.onchange = () => set("budgetVnd", Number(slider.value));
  line("Ngân sách", slider, shown);

  const removed = profile.mustAvoid ?? [];
  if (removed.length) {
    const list = el("p", "Đã bỏ: ");
    removed.forEach((id) => list.append(names.get(id) ?? id, " ", button("lấy lại", () => on.onEdit({ type: "restore", id })), "  "));
    box.appendChild(list);
  }
  return box;
}
