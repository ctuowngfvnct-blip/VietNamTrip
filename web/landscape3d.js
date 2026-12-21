// Cảnh núi đêm Giáng sinh 3D ở đầu trang lập lịch trình (chỉ trang trí, không tính toán gì).
// Mỗi lớp nằm ở một độ sâu translateZ riêng trong không gian CSS 3D:
//  - rê chuột: cả cảnh nghiêng, lớp gần trượt nhiều hơn lớp xa (thị sai);
//  - cuộn trang: "máy quay" bay xuyên qua các lớp núi, rừng thông lướt qua mặt người xem.

const W = 1600;
const H = 700;
const SVG_NS = "http://www.w3.org/2000/svg";

// Số giả ngẫu nhiên có hạt giống: lần nào tải trang cũng ra đúng một cảnh (giống tính tất định của lõi).
function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function karstPath(seed, baseY, minH, maxH, count) {
  const rand = seeded(seed);
  const step = W / count;
  let d = `M0 ${H} L0 ${baseY}`;
  for (let i = 0; i < count; i++) {
    const x0 = i * step;
    const top = baseY - (minH + rand() * (maxH - minH));
    const lean = (rand() - 0.5) * step * 0.4;
    d += ` C${x0 + step * 0.1} ${top}, ${x0 + step * 0.5 + lean} ${top - 10}, ${x0 + step * 0.55 + lean} ${top}`;
    d += ` S${x0 + step * 0.95} ${baseY - rand() * 30}, ${x0 + step} ${baseY - rand() * 20}`;
  }
  return `${d} L${W} ${H} Z`;
}

function ridgePath(seed, baseY, amp, count) {
  const rand = seeded(seed);
  const step = W / count;
  let d = `M0 ${H} L0 ${baseY}`;
  for (let i = 0; i < count; i++) {
    const x = (i + 1) * step;
    const y = baseY - rand() * amp;
    d += ` Q${x - step / 2} ${y - amp * 0.6}, ${x} ${y}`;
  }
  return `${d} L${W} ${H} Z`;
}

function pinesPath(seed, baseY, skipFrom, skipTo) {
  const rand = seeded(seed);
  let d = `M0 ${H} L0 ${baseY}`;
  for (let x = 0; x < W; x += 18 + rand() * 22) {
    const h = 60 + rand() * 120;
    const w = 16 + rand() * 18;
    if (x > skipFrom && x < skipTo) continue; // chừa chỗ cho cây thông Noel
    d += ` L${x} ${baseY} L${x + w / 2} ${baseY - h} L${x + w} ${baseY}`;
  }
  return `${d} L${W} ${baseY} L${W} ${H} Z`;
}

function pagoda(cx, baseY) {
  let roofs = "";
  let windows = "";
  const tiers = [[46, 22], [36, 18], [26, 16]];
  let y = baseY;
  for (const [half, h] of tiers) {
    const ry = y - h * 0.55;
    roofs += `M${cx - half + 8} ${y} L${cx - half + 8} ${ry} L${cx + half - 8} ${ry} L${cx + half - 8} ${y} Z `;
    roofs += `M${cx - half - 6} ${ry - 6} Q${cx - half + 4} ${ry} ${cx - half + 10} ${ry - 2} L${cx - half / 3} ${ry - h * 0.7} `;
    roofs += `L${cx + half / 3} ${ry - h * 0.7} L${cx + half - 10} ${ry - 2} Q${cx + half - 4} ${ry} ${cx + half + 6} ${ry - 6} Z `;
    windows += `<rect x="${cx - 5}" y="${ry + 2}" width="10" height="${h * 0.4}" rx="2" />`;
    y = ry - h * 0.7;
  }
  roofs += `M${cx - 2} ${y} L${cx - 2} ${y - 22} L${cx + 2} ${y - 22} L${cx + 2} ${y} Z`;
  return `<path class="pagoda" d="${roofs}" /><g class="pagoda-light">${windows}</g>`;
}

// Cây thông Noel: 4 tầng lá, dây kim tuyến đỏ đô, đèn nhấp nháy, ngôi sao vàng, hộp quà nâu/đỏ dưới gốc.
function christmasTree(cx, baseY) {
  const rand = seeded(5);
  const tiers = [[150, 150, 0], [125, 140, 110], [98, 125, 210], [68, 110, 300]];
  let leaves = "";
  let lights = "";
  for (const [half, h, lift] of tiers) {
    const b = baseY - 60 - lift;
    leaves += `M${cx - half} ${b} Q${cx - half * 0.4} ${b - h * 0.35} ${cx} ${b - h} Q${cx + half * 0.4} ${b - h * 0.35} ${cx + half} ${b} Q${cx} ${b + 18} ${cx - half} ${b} Z `;
    for (let i = 0; i < 7; i++) {
      const t = (i + 0.5) / 7;
      const x = cx - half * 0.85 + half * 1.7 * t;
      const y = b - 8 - Math.sin(t * Math.PI) * 10 - rand() * 10;
      lights += `<circle class="bulb b${i % 3}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" style="animation-delay:${(rand() * 2).toFixed(2)}s" />`;
    }
  }
  const top = baseY - 60 - 300 - 110;
  const star = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? 30 : 12;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(top + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  const garland = tiers.map(([half, , lift]) => {
    const b = baseY - 60 - lift - 30;
    return `M${cx - half * 0.7} ${b - 30} Q${cx} ${b + 20} ${cx + half * 0.75} ${b - 40}`;
  }).join(" ");
  return `
    <rect class="trunk" x="${cx - 18}" y="${baseY - 70}" width="36" height="70" />
    <path class="tree-leaves" d="${leaves}" />
    <path class="garland" d="${garland}" />
    ${lights}
    <polygon class="tree-star" points="${star}" />
    <g class="gifts">
      <rect class="gift g1" x="${cx - 150}" y="${baseY - 52}" width="70" height="52" rx="4" />
      <rect class="ribbon" x="${cx - 119}" y="${baseY - 52}" width="8" height="52" />
      <rect class="gift g2" x="${cx + 70}" y="${baseY - 64}" width="80" height="64" rx="4" />
      <rect class="ribbon" x="${cx + 106}" y="${baseY - 64}" width="8" height="64" />
      <rect class="gift g3" x="${cx - 70}" y="${baseY - 36}" width="54" height="36" rx="4" />
    </g>`;
}

function starsLayer() {
  const rand = seeded(41);
  let s = "";
  for (let i = 0; i < 140; i++) {
    const cls = i % 6 === 0 ? ' class="twinkle"' : "";
    s += `<circle${cls} cx="${(rand() * W).toFixed(0)}" cy="${(rand() * 420).toFixed(0)}" r="${(0.6 + rand() * 1.6).toFixed(1)}" style="animation-delay:${(rand() * 4).toFixed(1)}s" />`;
  }
  return s;
}

function layerSvg(depth, className, inner) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMax slice");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("scape-layer", className);
  svg.style.setProperty("--z", depth);
  svg.innerHTML = inner;
  return svg;
}

// Tuyết và đèn lồng: các phần tử nhỏ rải ở nhiều độ sâu khác nhau, nên khi nghiêng hay bay qua
// thì bông gần lướt nhanh, bông xa trôi chậm. Lớp ngoài giữ độ sâu, lớp trong chạy hiệu ứng rơi/bay.
function particles(stage, count, className, zMin, zMax, seed) {
  const rand = seeded(seed);
  for (let i = 0; i < count; i++) {
    const holder = document.createElement("div");
    holder.className = "particle";
    holder.style.setProperty("--z", (zMin + rand() * (zMax - zMin)).toFixed(0));
    holder.style.left = `${(rand() * 100).toFixed(1)}%`;
    holder.style.top = `${(rand() * 100).toFixed(1)}%`;
    const inner = document.createElement("span");
    inner.className = className;
    inner.style.animationDelay = `${(-rand() * 12).toFixed(1)}s`;
    inner.style.animationDuration = `${(8 + rand() * 10).toFixed(1)}s`;
    holder.appendChild(inner);
    stage.appendChild(holder);
  }
}

export function buildLandscape(stage, headline) {
  const far = [
    layerSvg(-480, "scape-stars", starsLayer()),
    layerSvg(-440, "scape-moon", `<circle cx="1180" cy="210" r="70" />`),
    layerSvg(-340, "scape-far", `<path d="${karstPath(7, 470, 140, 330, 13)}" />`),
    layerSvg(-250, "scape-mist", `<ellipse cx="500" cy="480" rx="620" ry="46" /><ellipse cx="1300" cy="500" rx="520" ry="40" />`),
    layerSvg(-160, "scape-mid", `<path d="${karstPath(29, 540, 60, 210, 9)}" />`),
  ];
  const near = [
    layerSvg(40, "scape-near", `<path d="${ridgePath(3, 600, 70, 6)}" />${pagoda(720, 556)}`),
    layerSvg(100, "scape-mist", `<ellipse cx="800" cy="630" rx="760" ry="34" />`),
    layerSvg(170, "scape-pines", `<path d="${pinesPath(11, 700, 960, 1290)}" />`),
    layerSvg(240, "scape-tree", christmasTree(1120, 640)),
  ];
  headline.style.setProperty("--z", -40);
  stage.prepend(...far);
  stage.append(...near);
  stage.insertBefore(headline, near[0]);
  particles(stage, 14, "lantern", -320, 60, 77);
  particles(stage, 90, "flake", -400, 420, 13);

  const scene = stage.closest(".scape");
  const wrap = stage.closest(".scape-wrap");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  scene.addEventListener("pointermove", (e) => {
    if (reduce.matches || e.pointerType !== "mouse") return;
    const r = scene.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width - 0.5;
    const dy = (e.clientY - r.top) / r.height - 0.5;
    stage.style.setProperty("--ry", `${dx * 14}deg`);
    stage.style.setProperty("--rx", `${-dy * 8}deg`);
  });
  scene.addEventListener("pointerleave", () => {
    stage.style.setProperty("--ry", "0deg");
    stage.style.setProperty("--rx", "0deg");
  });

  // Cuộn trong vùng .scape-wrap: --fly đi từ 0 đến 1, CSS dùng nó để đẩy máy quay vào sâu trong cảnh.
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    if (reduce.matches) return;
    const travel = wrap.offsetHeight - scene.offsetHeight;
    const fly = Math.min(1, Math.max(0, -wrap.getBoundingClientRect().top / travel));
    stage.style.setProperty("--fly", fly.toFixed(3));
  };
  window.addEventListener("scroll", () => {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
}
