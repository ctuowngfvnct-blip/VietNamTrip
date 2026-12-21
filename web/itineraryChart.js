// Biểu đồ chuyến đi (tương tác): cột chồng chi phí từng ngày, hoặc thời gian di chuyển từng ngày.
// buildTripChartData chỉ lấy lại số mà lõi đã tính (plan.budget.perDay, plan.transport), không tính mới.
// renderTripChart vẽ SVG: rê chuột/Tab vào cột để xem số, bấm chú thích để ẩn/hiện từng loại.

const SVG_NS = "http://www.w3.org/2000/svg";

export function buildTripChartData(plan) {
  return {
    cost: {
      title: "Chi phí từng ngày",
      unit: "đ",
      series: [
        { key: "activitiesVnd", label: "Tham quan", color: "#5fae7f" },
        { key: "foodVnd", label: "Ăn uống", color: "#d9a441" },
        { key: "lodgingVnd", label: "Lưu trú", color: "#9a6a43" },
        { key: "transportVnd", label: "Đi lại", color: "#b23a4c" },
      ],
      days: (plan?.budget?.perDay ?? []).map((d) => ({
        day: d.day,
        values: { activitiesVnd: d.activitiesVnd, foodVnd: d.foodVnd, lodgingVnd: d.lodgingVnd, transportVnd: d.transportVnd },
        total: d.totalVnd,
      })),
    },
    travel: {
      title: "Thời gian di chuyển từng ngày",
      unit: "phút",
      series: [{ key: "minutes", label: "Di chuyển", color: "#7cc39a" }],
      days: (plan?.transport ?? []).map((d) => ({ day: d.day, values: { minutes: d.totalMinutes }, total: d.totalMinutes })),
    },
  };
}

function svgEl(tag, attrs) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

const fmt = (n, unit) => `${Number(n).toLocaleString("vi-VN")} ${unit}`;

export function renderTripChart(container, data) {
  const state = { view: "cost", hidden: new Set() };
  const box = el("div", null, "trip-chart");
  const head = el("div", null, "trip-chart-head");
  const title = el("h3");
  const switcher = el("div", null, "trip-chart-switch");
  head.append(title, switcher);
  const legend = el("div", null, "trip-chart-legend");
  const plot = el("div", null, "trip-chart-plot");
  const tip = el("div", null, "trip-chart-tip");
  tip.setAttribute("role", "status");
  plot.appendChild(tip);
  box.append(head, legend, plot);
  container.appendChild(box);

  for (const [view, label] of [["cost", "Chi phí"], ["travel", "Di chuyển"]]) {
    const b = el("button", label);
    b.type = "button";
    b.addEventListener("click", () => { state.view = view; state.hidden.clear(); draw(); });
    b.dataset.view = view;
    switcher.appendChild(b);
  }

  function showTip(d, chart, x) {
    tip.replaceChildren(el("strong", `Ngày ${d.day}`));
    for (const s of chart.series) {
      if (state.hidden.has(s.key)) continue;
      const row = el("div");
      const dot = el("i");
      dot.style.background = s.color;
      row.append(dot, `${s.label}: ${fmt(d.values[s.key], chart.unit)}`);
      tip.appendChild(row);
    }
    if (chart.series.length > 1) tip.appendChild(el("div", `Cả ngày: ${fmt(d.total, chart.unit)}`, "trip-chart-total"));
    tip.style.left = `${x}%`;
    tip.classList.add("is-on");
  }

  function draw() {
    const chart = data[state.view];
    title.textContent = chart.title;
    for (const b of switcher.children) b.setAttribute("aria-pressed", String(b.dataset.view === state.view));

    legend.replaceChildren();
    for (const s of chart.series) {
      const b = el("button", s.label);
      b.type = "button";
      b.style.setProperty("--c", s.color);
      b.setAttribute("aria-pressed", String(!state.hidden.has(s.key)));
      b.addEventListener("click", () => {
        if (state.hidden.has(s.key)) state.hidden.delete(s.key); else state.hidden.add(s.key);
        draw();
      });
      legend.appendChild(b);
    }

    plot.querySelector("svg")?.remove();
    tip.classList.remove("is-on");
    if (chart.days.length === 0) {
      plot.querySelector(".trip-chart-empty") ?? plot.appendChild(el("p", "Không có dữ liệu", "trip-chart-empty"));
      return;
    }
    const shown = chart.series.filter((s) => !state.hidden.has(s.key));
    // Chiều cao cột = cộng các phần đang hiện; chỉ để xếp chồng cho đúng hình, không phải số liệu mới.
    const stackOf = (d) => shown.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0);
    const max = Math.max(1, ...chart.days.map(stackOf));
    const W = 640, H = 240, pad = 28, gap = 18;
    const bw = (W - pad * 2 - gap * (chart.days.length - 1)) / chart.days.length;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H + 26}`, role: "img", "aria-label": chart.title });
    for (let i = 0; i <= 4; i++) {
      const y = H - (H - 10) * (i / 4);
      svg.appendChild(svgEl("line", { x1: pad, x2: W - pad, y1: y, y2: y, class: "grid" }));
    }
    chart.days.forEach((d, i) => {
      const x = pad + i * (bw + gap);
      const g = svgEl("g", { class: "bar", tabindex: "0", "aria-label": `Ngày ${d.day}: ${fmt(d.total, chart.unit)}` });
      let y = H;
      for (const s of shown) {
        const h = ((d.values[s.key] ?? 0) / max) * (H - 10);
        y -= h;
        g.appendChild(svgEl("rect", { x, y, width: bw, height: Math.max(h, 0), fill: s.color, rx: 3 }));
      }
      const label = svgEl("text", { x: x + bw / 2, y: H + 18, class: "day" });
      label.textContent = `Ngày ${d.day}`;
      g.appendChild(label);
      const center = ((x + bw / 2) / W) * 100;
      g.addEventListener("mouseenter", () => showTip(d, chart, center));
      g.addEventListener("focus", () => showTip(d, chart, center));
      g.addEventListener("mouseleave", () => tip.classList.remove("is-on"));
      g.addEventListener("blur", () => tip.classList.remove("is-on"));
      svg.appendChild(g);
    });
    plot.querySelector(".trip-chart-empty")?.remove();
    plot.prepend(svg);
  }
  draw();
}
