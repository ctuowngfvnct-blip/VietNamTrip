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
    page.setAttribute("aria-label", "Algorithm Backstage");
    document.body.appendChild(page);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") page.hidden = true; });
  }
  page.hidden = !open;
  if (!open) return;
  if (!ctx.pois) {
    page.replaceChildren(el("p", "Loading data..."));
    try {
      [ctx.pois, ctx.edges, ctx.provinces] = await Promise.all(["/api/pois", "/api/edges", "/api/provinces"].map(async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(url);
        return res.json();
      }));
    } catch {
      ctx.pois = null;
      page.replaceChildren(closeButton(), el("p", "Could not load data. Close this panel and try again."));
      return;
    }
  }
  draw();
}

function closeButton() {
  const b = el("button", "Back to Map", "link-button dev-close");
  b.type = "button";
  b.onclick = () => toggleDevView(false);
  return b;
}

function draw() {
  const top = page.scrollTop; // vẽ lại khi chuyến đi đổi thì đừng nhảy về đầu trang
  const list = el("nav", null, "dev-list");
  list.setAttribute("aria-label", "Algorithm list");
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
  page.replaceChildren(closeButton(), el("h2", "Algorithm Backstage"), funnel(), (health ??= healthPanel()), body);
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
    box.appendChild(el("p", "Create an itinerary in the right panel to inspect numbers for that exact trip. Runtime benchmarks are available immediately below.", "field-hint"));
    return box;
  }
  box.appendChild(el("p", "How did this trip move through the 8 pipeline steps? The bar shows how many places each step kept."));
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
  box.appendChild(el("p", "Click any step to see why it produced that result. If step 8 spots a rule violation, it repairs one issue and loops back to step 5; once valid, it tries restoring previously pruned places.", "field-hint"));
  return box;
}

function healthPanel() {
  const box = el("details", null, "dev-health");
  box.appendChild(el("summary", `8-step health check: ${HEALTH_BEFORE.badOk} broken plans before fix, ${HEALTH_AFTER.badOk} after fix`));
  box.appendChild(el("p", `Tests ${HEALTH_AFTER.runs} different trips (provinces, days, travelers, budgets) and counts outcomes. A plan counts as broken if it returns ok with an empty day, a night without lodging, or a missing chosen province.`));
  const table = el("table"), status = el("p", null, "field-hint"), run = el("button", "Re-run benchmark on this device", "link-button");
  status.setAttribute("role", "status");
  run.type = "button";
  const fill = (live) => {
    const head = el("tr");
    for (const t of ["", "Before", "After", ...(live ? ["Measured"] : []), "Target"]) {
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
      fill(await sweep((done, all) => { status.textContent = `Tested ${done} of ${all} trips...`; }));
      status.textContent = "Done. Timing depends on your device; counts should match on every run.";
    } catch (err) {
      console.error(err);
      status.textContent = "Could not measure. Check that the server is running and try again.";
    }
    run.disabled = false;
  };
  box.append(table,
    el("p", "Why it changed: previously Select only checked time, over-selected by 2x, and relied on Validate to prune until budget fit—sometimes deleting the only day or province. Now Select tracks both time and money, and Validate never returns an incomplete plan."),
    el("p", "Rejections increased intentionally: trips without enough budget, enough days for the selected provinces, or lodging data are now rejected honestly instead of returning a broken itinerary."),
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
  if (h.httpErrors) throw new Error(`${h.httpErrors} failed requests`);
  return summarizeHealth(h);
}

function detail(a) {
  const box = el("article", null, "dev-detail");
  box.append(el("h2", a.name), el("p", a.problem, "dev-problem"));
  const facts = (a.facts?.(ctx) ?? []).filter(Boolean);
  if (facts.length) {
    const ul = el("ul", null, "dev-facts");
    for (const f of facts) ul.appendChild(el("li", f));
    box.append(el("h3", "Live metrics"), ul);
  }
  if (a.decides) box.append(el("h3", "What decides the output?"), el("p", a.decides, "dev-decides"));
  const reasons = (a.because?.(ctx) ?? []).filter(Boolean);
  if (reasons.length) {
    const ul = el("ul", null, "dev-facts");
    for (const t of reasons) ul.appendChild(el("li", t));
    box.append(el("h3", "Why did this trip produce this result?"));
    if (a.draft) box.appendChild(el("p", "Draft notes, before step 8 repairs.", "field-hint"));
    box.appendChild(ul);
  }
  box.append(el("h3", "How does runtime scale with data size?"));
  const slot = el("div", a.measure ? "Measuring..." : a.noMeasure, a.measure ? "dev-plot" : "field-hint");
  box.appendChild(slot);
  if (a.measure) setTimeout(() => { if (slot.isConnected) drawMeasure(slot, a); }, 30); // cho trang kịp hiện chữ "Đang đo"
  const dl = el("dl");
  for (const [k, v] of [["How it works", a.how], ["Data structure", a.structure], ["Time complexity", a.time], ["Space complexity", a.space], ["Why not another approach", a.why], ["Source file", a.file]]) {
    dl.append(el("dt", k), el("dd", v));
  }
  box.appendChild(dl);
  return box;
}

const fmt = (ms) => (ms >= 1 ? `${ms.toLocaleString("en-US", { maximumFractionDigits: 1 })} ms` : `${(ms * 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} µs`);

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
    slot.textContent = "Could not measure with this dataset.";
    return;
  }
  const W = 560, H = 230, L = 64, R = 14, T = 12, B = 44;
  const max = Math.max(...m.series.flatMap((s) => s.ms)), xMax = m.sizes.at(-1);
  const x = (n) => L + (n / xMax) * (W - L - R), y = (v) => H - B - (v / max) * (H - T - B);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Runtime by ${m.xLabel}` });
  for (const t of [0, 0.5, 1]) {
    root.append(svg("line", { x1: L, x2: W - R, y1: y(max * t), y2: y(max * t), class: "grid" }),
      svg("text", { x: L - 8, y: y(max * t) + 4, "text-anchor": "end" }, t ? fmt(max * t) : "0"));
  }
  m.sizes.forEach((n) => root.appendChild(svg("text", { x: x(n), y: H - B + 18, "text-anchor": "middle" }, n.toLocaleString("en-US"))));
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
    read.replaceChildren(el("span", `At ${m.sizes[k].toLocaleString("en-US")}: `));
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
  const again = el("button", "Run again", "link-button");
  again.type = "button";
  again.onclick = () => { slot.replaceChildren("Measuring..."); setTimeout(() => drawMeasure(slot, a), 30); };
  slot.replaceChildren(read, root, el("p", `${m.note ? `${m.note} ` : ""}Measured directly on your device using Core code, so results may vary slightly each run.`, "field-hint"), again);
}
