// Thiệp Giáng sinh 3D hiện ra khi lịch trình vừa tạo xong (chỉ hiển thị số lõi đã trả về).
// Bìa thiệp quay quanh mép trái (rotateY) như mở một tấm thiệp thật, để lộ phần tóm tắt bên trong.

function node(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (className) e.className = className;
  return e;
}

export function showPlanCard(result, { onClose } = {}) {
  const plan = result.plan;
  const stops = plan.activities.reduce((n, d) => n + d.stops.length, 0);
  const provinces = new Set(plan.activities.flatMap((d) => d.stops.map((s) => s.provinceId))).size;
  const facts = [
    [plan.route.length, "ngày"],
    [provinces, "tỉnh"],
    [stops, "điểm tham quan"],
    [plan.budget.totalVnd.toLocaleString("vi-VN"), "đồng tổng chi"],
  ];

  const overlay = node("div", null, "card3d-overlay");
  const dialog = node("div", null, "card3d");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", "Lịch trình đã sẵn sàng");

  const inside = node("div", null, "card3d-inside");
  inside.appendChild(node("h2", "Lịch trình đã sẵn sàng"));
  const list = node("dl", null, "card3d-facts");
  for (const [value, label] of facts) {
    const item = node("div");
    item.append(node("dt", String(value)), node("dd", label));
    list.appendChild(item);
  }
  inside.appendChild(list);
  const btn = node("button", "Xem lịch trình", "card3d-btn");
  btn.type = "button";
  inside.appendChild(btn);

  const cover = node("div", null, "card3d-cover");
  cover.innerHTML = `<svg viewBox="0 0 120 140" aria-hidden="true"><polygon points="60,8 66,24 84,24 70,34 75,51 60,41 45,51 50,34 36,24 54,24" /><path d="M60 46 L20 120 L100 120 Z" /><rect x="52" y="120" width="16" height="14" /></svg>`;
  cover.appendChild(node("p", "Giáng sinh trên núi"));

  dialog.append(inside, cover);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("is-open")));
  btn.focus({ preventScroll: true });

  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  btn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", onKey);
}
