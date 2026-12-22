// Trang hậu trường cho dev: thay nền bản đồ bằng phần phân tích thuật toán. Nội dung nằm ở devAlgorithms.js.
import { el } from "./plannerViewFormatters.js";
import { ALGORITHMS, DEFAULT_PROFILE, buildPipeline, runMeasure } from "./devAlgorithms.js";

const NS = "http://www.w3.org/2000/svg";
const MAU = ["#1565c0", "#b45309"];
const ctx = { profile: DEFAULT_PROFILE, result: null, pois: null, edges: null };
let page = null;
let current = "tsp";

export function setDevData(profile, result) {
  ctx.profile = { ...DEFAULT_PROFILE, ...profile };
  ctx.result = result?.ok ? result : null;
  if (page && !page.hidden) draw();
}

export async function toggleDevView(open = !page || page.hidden, id = current) {
  current = id;
  if (!page) {
    page = el("main", null, "dev-view planner-ui");
    page.hidden = true;
    page.setAttribute("aria-label", "Hậu trường thuật toán");
    document.body.appendChild(page);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") page.hidden = true; });
  }
  page.hidden = !open;
  if (!open) return;
  if (!ctx.pois) {
    page.replaceChildren(el("p", "Đang tải dữ liệu..."));
    try {
      [ctx.pois, ctx.edges] = await Promise.all(["/api/pois", "/api/edges"].map(async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(url);
        return res.json();
      }));
    } catch {
      ctx.pois = null;
      page.replaceChildren(closeButton(), el("p", "Không tải được dữ liệu. Đóng trang này rồi mở lại nhé."));
      return;
    }
  }
  draw();
}

function closeButton() {
  const b = el("button", "Về bản đồ", "link-button dev-close");
  b.type = "button";
  b.onclick = () => toggleDevView(false);
  return b;
}

function draw() {
  const top = page.scrollTop; // vẽ lại khi chuyến đi đổi thì đừng nhảy về đầu trang
  const list = el("nav", null, "dev-list");
  list.setAttribute("aria-label", "Danh sách thuật toán");
  let part = "";
  for (const a of ALGORITHMS) {
    if (a.part !== part) list.appendChild(el("h3", (part = a.part)));
    const b = el("button", a.name);
    b.type = "button";
    b.setAttribute("aria-current", String(a.id === current));
    b.onclick = () => pick(a.id);
    list.appendChild(b);
  }
  const body = el("div", null, "dev-body");
  body.append(list, detail(ALGORITHMS.find((a) => a.id === current)));
  page.replaceChildren(closeButton(), el("h2", "Hậu trường thuật toán"), funnel(), body);
  page.scrollTop = top;
}

function pick(id) {
  current = id;
  const listTop = page.querySelector(".dev-list").scrollTop;
  draw();
  page.querySelector(".dev-list").scrollTop = listTop;
  page.querySelector('[aria-current="true"]').focus({ preventScroll: true });
}

function funnel() {
  const box = el("div", null, "dev-funnel");
  const rows = buildPipeline(ctx.result);
  if (rows.length === 0) {
    box.appendChild(el("p", "Tạo một lịch trình ở khung bên phải để thấy số liệu của đúng chuyến đó. Phần đo tốc độ thì xem được ngay.", "field-hint"));
    return box;
  }
  box.appendChild(el("p", "Chuyến vừa lập đi qua tám bước thế nào? Vạch xanh là số địa điểm mỗi bước đang giữ. Bấm vào một bước để xem thuật toán."));
  for (const r of rows) {
    const b = el("button", null, "dev-funnel-row");
    b.type = "button";
    const track = el("span", null, "trip-track");
    const fill = el("span", null, "trip-fill");
    fill.style.width = `${(r.value / Math.max(1, rows[0].value)) * 100}%`;
    track.appendChild(fill);
    b.append(el("span", r.label), track, el("strong", String(r.value)), el("span", r.text, "dev-step-text"));
    b.onclick = () => pick(r.id);
    box.appendChild(b);
  }
  box.appendChild(el("p", "Bước 8 mà thấy lịch phạm luật thì bỏ bớt một điểm rồi quay lại bước 5. Khi lịch đã sạch, nó thử thêm lại những điểm đã bỏ.", "field-hint"));
  return box;
}

function detail(a) {
  const box = el("article", null, "dev-detail");
  box.append(el("h2", a.name), el("p", a.problem, "dev-problem"));
  const facts = (a.facts?.(ctx) ?? []).filter(Boolean);
  if (facts.length) {
    const ul = el("ul", null, "dev-facts");
    for (const f of facts) ul.appendChild(el("li", f));
    box.append(el("h3", "Số liệu thật"), ul);
  }
  box.appendChild(el("h3", "Càng nhiều dữ liệu thì chậm đi bao nhiêu?"));
  const slot = el("div", a.measure ? "Đang đo..." : a.noMeasure, a.measure ? "dev-plot" : "field-hint");
  box.appendChild(slot);
  if (a.measure) setTimeout(() => { if (slot.isConnected) drawMeasure(slot, a); }, 30); // cho trang kịp hiện chữ "Đang đo"
  const dl = el("dl");
  for (const [k, v] of [["Cách làm", a.how], ["Cấu trúc dữ liệu", a.structure], ["Thời gian", a.time], ["Bộ nhớ", a.space], ["Sao không làm cách khác", a.why], ["Nằm ở file", a.file]]) {
    dl.append(el("dt", k), el("dd", v));
  }
  box.appendChild(dl);
  return box;
}

const fmt = (ms) => (ms >= 1 ? `${ms.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ms` : `${(ms * 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} µs`);

function svg(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function drawMeasure(slot, a) {
  let m;
  try { m = runMeasure(a, ctx); } catch (err) {
    console.error(err);
    slot.textContent = "Không đo được với dữ liệu này.";
    return;
  }
  const W = 560, H = 230, L = 64, R = 14, T = 12, B = 44;
  const max = Math.max(...m.series.flatMap((s) => s.ms)), xMax = m.sizes.at(-1);
  const x = (n) => L + (n / xMax) * (W - L - R), y = (v) => H - B - (v / max) * (H - T - B);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Thời gian chạy theo ${m.xLabel}` });
  for (const t of [0, 0.5, 1]) {
    root.append(svg("line", { x1: L, x2: W - R, y1: y(max * t), y2: y(max * t), class: "grid" }),
      svg("text", { x: L - 8, y: y(max * t) + 4, "text-anchor": "end" }, t ? fmt(max * t) : "0"));
  }
  m.sizes.forEach((n) => root.appendChild(svg("text", { x: x(n), y: H - B + 18, "text-anchor": "middle" }, n.toLocaleString("vi-VN"))));
  root.appendChild(svg("text", { x: (L + W - R) / 2, y: H - 6, "text-anchor": "middle" }, m.xLabel));
  m.series.forEach((s, i) => {
    root.appendChild(svg("polyline", { points: s.ms.map((v, k) => `${x(m.sizes[k])},${y(v)}`).join(" "), fill: "none", stroke: MAU[i], "stroke-width": 2 }));
    s.ms.forEach((v, k) => root.appendChild(svg("circle", { cx: x(m.sizes[k]), cy: y(v), r: 4, fill: MAU[i], stroke: "#fff", "stroke-width": 2 })));
  });
  const cursor = svg("line", { y1: T, y2: H - B, class: "cursor", visibility: "hidden" });
  root.appendChild(cursor);

  const read = el("p", null, "dev-read"); // dòng chú thích, đổi số theo vị trí chuột
  read.setAttribute("aria-live", "polite");
  const show = (k) => {
    read.replaceChildren(el("span", `Với ${m.sizes[k].toLocaleString("vi-VN")}: `));
    m.series.forEach((s, i) => {
      const item = el("span", `${s.name} ${fmt(s.ms[k])}`, "dev-key");
      item.style.setProperty("--c", MAU[i]);
      read.appendChild(item);
    });
    cursor.setAttribute("x1", x(m.sizes[k]));
    cursor.setAttribute("x2", x(m.sizes[k]));
    cursor.setAttribute("visibility", "visible");
  };
  let at = m.sizes.length - 1;
  root.addEventListener("pointermove", (e) => {
    const box = root.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    at = m.sizes.reduce((best, n, k) => (Math.abs(x(n) - px) < Math.abs(x(m.sizes[best]) - px) ? k : best), 0);
    show(at);
  });
  root.tabIndex = 0;
  root.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) show((at = Math.min(m.sizes.length - 1, Math.max(0, at + step))));
  });
  show(at);
  const again = el("button", "Đo lại", "link-button");
  again.type = "button";
  again.onclick = () => { slot.replaceChildren("Đang đo..."); setTimeout(() => drawMeasure(slot, a), 30); };
  slot.replaceChildren(read, root, el("p", `${m.note ? `${m.note} ` : ""}Đo ngay trên máy bạn bằng code trong Core, nên mỗi lần đo số sẽ xê dịch một chút.`, "field-hint"), again);
}
