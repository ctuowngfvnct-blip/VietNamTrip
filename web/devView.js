// Trang hậu trường cho dev: thay nền bản đồ bằng phần phân tích thuật toán. Nội dung nằm ở devAlgorithms.js.
import { el } from "./plannerViewFormatters.js";
import { ALGORITHMS, DEFAULT_PROFILE, buildPipeline, runMeasure } from "./devAlgorithms.js";
import { HEALTH_ROWS, buildDefaultProfile, createHealth, formatHealth, healthCases, recordRun, summarizeHealth } from "./pipelineHealth.js";
import { HEALTH_AFTER, HEALTH_BEFORE } from "./pipelineHealthData.js";

const NS = "http://www.w3.org/2000/svg";
const MAU = ["#1565c0", "#b45309"];
const ctx = { profile: DEFAULT_PROFILE, result: null, pois: null, edges: null, provinces: null };
let page = null;
let current = "tsp";
let health = null; // giữ bảng khám lại qua các lần vẽ, để đổi thuật toán không làm mất số vừa đo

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
      [ctx.pois, ctx.edges, ctx.provinces] = await Promise.all(["/api/pois", "/api/edges", "/api/provinces"].map(async (url) => {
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
  page.replaceChildren(closeButton(), el("h2", "Hậu trường thuật toán"), funnel(), (health ??= healthPanel()), body);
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
  box.appendChild(el("p", "Chuyến vừa lập đi qua tám bước thế nào? Vạch xanh là số địa điểm mỗi bước đang giữ."));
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
  box.appendChild(el("p", "Bấm vào một bước để đọc vì sao nó ra đúng kết quả đó. Bước 8 mà thấy lịch phạm luật thì sửa một chỗ rồi quay lại bước 5; khi lịch đã sạch, nó thử thêm lại những điểm đã bỏ.", "field-hint"));
  return box;
}

function healthPanel() {
  const box = el("details", null, "dev-health");
  box.appendChild(el("summary", `Khám sức khoẻ tám bước: ${HEALTH_BEFORE.badOk} lịch hỏng trước khi sửa, ${HEALTH_AFTER.badOk} sau khi sửa`));
  box.appendChild(el("p", `Thử ${HEALTH_AFTER.runs} chuyến khác nhau (tỉnh, số ngày, số người, ngân sách) rồi đếm. Một lịch là hỏng khi máy báo ok mà có ngày trống, có đêm không giường, hoặc một tỉnh bạn chọn biến mất.`));
  const table = el("table"), status = el("p", null, "field-hint"), run = el("button", "Đo lại ngay trên máy này", "link-button");
  status.setAttribute("role", "status");
  run.type = "button";
  const fill = (live) => {
    const head = el("tr");
    for (const t of ["", "Trước", "Sau", ...(live ? ["Vừa đo"] : []), "Mục tiêu"]) {
      const th = el("th", t);
      th.scope = "col";
      head.appendChild(th);
    }
    table.replaceChildren(head, ...HEALTH_ROWS.map((row) => {
      const tr = el("tr", null, row.sub ? "is-sub" : ""), name = el("th", row.label);
      name.scope = "row";
      tr.append(name, ...[HEALTH_BEFORE, HEALTH_AFTER, ...(live ? [live] : [])].map((s) => el("td", formatHealth(row, s))), el("td", row.goal ?? ""));
      return tr;
    }));
  };
  fill(null);
  run.onclick = async () => {
    run.disabled = true;
    try {
      fill(await sweep((done, all) => { status.textContent = `Đã thử ${done} trên ${all} chuyến...`; }));
      status.textContent = "Xong. Cột thời gian phụ thuộc máy bạn; các cột đếm thì lần nào cũng phải giống nhau.";
    } catch (err) {
      console.error(err);
      status.textContent = "Không đo được. Kiểm tra máy chủ còn chạy không rồi bấm lại nhé.";
    }
    run.disabled = false;
  };
  box.append(table,
    el("p", "Vì sao khác: trước đây Select chỉ nhìn đồng hồ, chọn dư gấp đôi rồi để Validate cắt tới khi hết quá tiền, cắt cả vào ngày duy nhất và tỉnh duy nhất. Giờ Select biết cả tiền lẫn giờ, và Validate không được phép trả lịch thiếu."),
    el("p", "Số lần từ chối tăng, và đó là chủ ý: chuyến không đủ tiền, không đủ ngày cho số tỉnh, hoặc tới tỉnh mà dữ liệu chưa có chỗ ngủ thì giờ được nói thẳng, thay vì nhận một lịch thủng."),
    run, status);
  return box;
}

async function sweep(onProgress) {
  const [questionnaire, provinces] = await Promise.all(["/api/questionnaire", "/api/provinces"].map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url);
    return res.json();
  }));
  const cases = healthCases(provinces.map((p) => p.id)), h = createHealth();
  for (const [i, c] of cases.entries()) { // lần lượt từng chuyến: chạy song song thì các chuyến chờ nhau, số thời gian sẽ sai
    const t0 = performance.now();
    const res = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(buildDefaultProfile(questionnaire, c)) });
    const result = await res.json();
    recordRun(h, c, result, performance.now() - t0, res.status);
    if (i % 8 === 7 || i === cases.length - 1) onProgress(i + 1, cases.length);
  }
  if (h.httpErrors) throw new Error(`${h.httpErrors} lượt lỗi`);
  return summarizeHealth(h);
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
  if (a.decides) box.append(el("h3", "Cái gì quyết định đầu ra?"), el("p", a.decides, "dev-decides"));
  const reasons = (a.because?.(ctx) ?? []).filter(Boolean);
  if (reasons.length) {
    const ul = el("ul", null, "dev-facts");
    for (const t of reasons) ul.appendChild(el("li", t));
    box.appendChild(el("h3", "Vì sao chuyến này ra kết quả đó?"));
    if (a.draft) box.appendChild(el("p", "Nói về bản nháp, trước khi bước 8 sửa.", "field-hint"));
    box.appendChild(ul);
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
