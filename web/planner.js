import { getUnlockedProvinceIds, loadProgress, loadExploredProgress } from "../src/VietNamTrip.Core/progress.js";

const QUESTIONS = [
  // Q1. Trip dates
  {
    id: "Q1",
    step: 1,
    title: "When does your trip start, and how many days?",
    type: "trip_dates",
    required: true,
    profile_field: ["startDate", "days"],
    min: 1,
    max: 14,
  },

  // Q2. Budget
  {
    id: "Q2",
    step: 2,
    title: "What is the budget for the trip (VND)?",
    type: "number",
    required: true,
    profile_field: "budgetVnd",
    min: 1000000,
    default: 5000000,
  },

  // Q3. Provinces
  {
    id: "Q3",
    step: 3,
    title: "Which provinces do you want to visit?",
    type: "province_select",
    required: true,
    profile_field: "provinceIds",
  },

  // Q4. Who is going
  {
    id: "Q4",
    step: 4,
    title: "Who is going, and how many people?",
    type: "group_count",
    required: true,
    profile_field: ["groupTypes", "headcount"],
    min: 1,
    default: 1,
    options: [
      { value: "solo", label: "Solo" },
      { value: "couple", label: "Couple" },
      { value: "friends", label: "Friends" },
      { value: "family", label: "Family" },
      { value: "children", label: "With children" },
      { value: "seniors", label: "With seniors" },
      { value: "pets", label: "With pets" },
    ],
  },

  // Q5. Interests (chọn tối đa 3)
  {
    id: "Q5",
    step: 5,
    title: "What are you interested in? (pick up to 3)",
    type: "multi_select",
    required: true,
    profile_field: "interests",
    max_select: 3,
    options: [
      { value: "nature", label: "Nature" },
      { value: "culture", label: "Culture" },
      { value: "food", label: "Food" },
      { value: "beach", label: "Beach" },
      { value: "adventure", label: "Adventure" },
      { value: "spiritual", label: "Spiritual" },
      { value: "photography", label: "Photography" },
      { value: "wellness", label: "Wellness" },
      { value: "nightlife", label: "Nightlife" },
      { value: "shopping", label: "Shopping" },
    ],
  },

  // Q6. Pace
  {
    id: "Q6",
    step: 6,
    title: "What pace would you like?",
    type: "single_select",
    required: false,
    profile_field: "pace",
    default: "balanced",
    options: [
      { value: "relaxed", label: "Relaxed" },
      { value: "balanced", label: "Balanced" },
      { value: "packed", label: "Packed" },
    ],
  },
];

const root = document.getElementById("planner");
const form = document.createElement("form");
root.appendChild(form);

// Tạo một ô <input>. `name` chính là tên trường trong TripProfile.
function makeInput(type, name, attrs = {}) {
  const input = document.createElement("input");
  input.type = type;
  input.name = name;
  Object.assign(input, attrs);
  return input;
}

// Tạo một ô tick kèm chữ bên cạnh.
function makeCheckbox(name, value, text) {
  const label = document.createElement("label");
  label.style.display = "block";
  const input = makeInput("checkbox", name, { value });
  label.append(input, " ", text);
  return label;
}

function renderQuestion(q) {
  const box = document.createElement("div");
  box.className = "question";
  box.dataset.id = q.id;

  const title = document.createElement("h3");
  title.textContent = `${q.step}. ${q.title}`;
  box.appendChild(title);

  if (q.type === "trip_dates") {
    const [dateField, daysField] = q.profile_field;
    box.appendChild(makeInput("date", dateField));
    box.appendChild(makeInput("number", daysField, { min: q.min, max: q.max, value: 3 }));
  }

  if (q.type === "number") {
    box.appendChild(makeInput("number", q.profile_field, { min: q.min, value: q.default }));
  }

  if (q.type === "province_select") {
    if (AVAILABLE_PROVINCES.length === 0) {
      box.appendChild(el("p", "No province unlocked yet. Solve a puzzle on the map first."));
    }
    for (const p of AVAILABLE_PROVINCES) {
      box.appendChild(makeCheckbox(q.profile_field, p.id, p.name));
    }
  }

  if (q.type === "group_count") {
    const [groupField, countField] = q.profile_field;
    for (const o of q.options) {
      box.appendChild(makeCheckbox(groupField, o.value, o.label));
    }
    box.append("Number of people: ");
    box.appendChild(makeInput("number", countField, { min: q.min, value: q.default }));
  }

  if (q.type === "multi_select") {
    for (const o of q.options) {
      box.appendChild(makeCheckbox(q.profile_field, o.value, o.label));
    }
    // Không cho chọn quá max_select
    box.addEventListener("change", (e) => {
      const checked = box.querySelectorAll("input:checked");
      if (checked.length > q.max_select) e.target.checked = false;
    });
  }

  if (q.type === "single_select") {
    const select = document.createElement("select");
    select.name = q.profile_field;
    for (const o of q.options) {
      select.appendChild(new Option(o.label, o.value));
    }
    select.value = q.default;
    box.appendChild(select);
  }

  return box;
}

let ALL_PROVINCES = [];
let AVAILABLE_PROVINCES = [];

try {
  const provincesResponse = await fetch("/api/provinces");
  ALL_PROVINCES = await provincesResponse.json();

  // Thêm ?all=1 vào địa chỉ trang để xem mọi tỉnh khi thử nghiệm
  const showAll = new URLSearchParams(location.search).has("all");
  const unlockedIds = getUnlockedProvinceIds(
    ALL_PROVINCES,
    loadProgress(ALL_PROVINCES)
  );
  AVAILABLE_PROVINCES = showAll
    ? ALL_PROVINCES
    : ALL_PROVINCES.filter((p) => unlockedIds.includes(p.id));
  console.log("unlocked provinces:", unlockedIds);
} catch (err) {
  // Nếu lấy tiến độ bị lỗi, vẫn cho chọn mọi tỉnh để form không bị chết
  console.error("Could not load unlocked provinces:", err);
  AVAILABLE_PROVINCES = ALL_PROVINCES;
}

for (const q of QUESTIONS) {
  form.appendChild(renderQuestion(q));
}

// ---- Bước 3: gom câu trả lời thành TripProfile ----
function collectProfile() {
  const data = new FormData(form);
  return {
    startDate: data.get("startDate"),
    days: Number(data.get("days")),
    budgetVnd: Number(data.get("budgetVnd")),
    provinceIds: data.getAll("provinceIds"),
    groupTypes: data.getAll("groupTypes"),
    headcount: Number(data.get("headcount")),
    interests: data.getAll("interests"),
    pace: data.get("pace"),
  };
}

// Trả về danh sách lỗi (rỗng nghĩa là hợp lệ), theo luật trong schema.md
function validateProfile(p) {
  const errors = [];
  if (!p.startDate) errors.push("Q1: please pick a start date.");
  if (!Number.isInteger(p.days) || p.days < 1 || p.days > 14) {
    errors.push("Q1: days must be a whole number from 1 to 14.");
  }
  if (!(p.budgetVnd > 0)) errors.push("Q2: budget must be greater than 0.");
  if (p.provinceIds.length === 0) errors.push("Q3: pick at least one province.");
  if (!Number.isInteger(p.headcount) || p.headcount < 1) {
    errors.push("Q4: number of people must be at least 1.");
  }
  if (p.interests.length < 1 || p.interests.length > 3) {
    errors.push("Q5: pick 1 to 3 interests.");
  }
  return errors;
}

const submitButton = document.createElement("button");
submitButton.type = "submit";
submitButton.textContent = "Create trip profile";
form.appendChild(submitButton);

const output = document.createElement("pre");
output.style.whiteSpace = "pre-wrap";
root.appendChild(output);

// ---- Các màn hình hiển thị kết quả pipeline ----
const resultBox = document.createElement("div");
root.appendChild(resultBox);

let currentResult = null;

function el(tag, text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}

function renderGroup(result) {
  const wrap = el("div");
  result.days.forEach((pois, i) => {
    wrap.appendChild(el("h4", `Day ${i + 1}`));
    const ul = el("ul");
    for (const poi of pois) {
      ul.appendChild(el("li", `${poi.name} (${poi.type}, ${poi.province_id})`));
    }
    wrap.appendChild(ul);
  });
  return wrap;
}

function renderOrder(result) {
  const wrap = el("div");
  for (const d of result.orderedDays) {
    wrap.appendChild(el("h4", `Day ${d.day}`));
    wrap.appendChild(el("p", `Stay: ${d.lodging?.name ?? "-"}`));
    const ol = el("ol");
    for (const poi of d.stops) ol.appendChild(el("li", poi.name));
    wrap.appendChild(ol);
    wrap.appendChild(el("p", `Travel: ${d.travelMinutes} min (${d.algorithm})`));
  }
  return wrap;
}

function renderSchedule(result) {
  const wrap = el("div");
  result.scheduledDays.forEach((day, i) => {
    const date = day[0]?.date ?? "";
    wrap.appendChild(el("h4", `Day ${i + 1} ${date}`));
    const ul = el("ul");
    for (const s of day) {
      let line = `${s.arrive}-${s.depart}  ${s.poi.name}`;
      if (s.waitMinutes > 0) line += ` (wait ${s.waitMinutes} min)`;
      if (s.closedViolation) line += "  ⚠ closed";
      ul.appendChild(el("li", line));
    }
    wrap.appendChild(ul);
  });
  return wrap;
}

function vnd(n) {
  return Number(n).toLocaleString("vi-VN") + " VND";
}

function renderAttach(result) {
  const plan = result.plan;
  const wrap = el("div");

  // Budget
  const b = plan.budget;
  wrap.appendChild(el("h4", "Budget"));
  wrap.appendChild(
    el(
      "p",
      `Total ${vnd(b.totalVnd)} of ${vnd(b.budgetVnd)}, remaining ${vnd(b.remainingVnd)} ` +
      (b.withinBudget ? "(within budget)" : "(OVER BUDGET)")
    )
  );

  // Activities
  wrap.appendChild(el("h4", "Activities"));
  for (const d of plan.activities) {
    wrap.appendChild(el("strong", `Day ${d.day}`));
    const ul = el("ul");
    for (const s of d.stops) {
      ul.appendChild(el("li", `${s.arrive}-${s.depart} ${s.name}: ${s.explainReason}`));
    }
    wrap.appendChild(ul);
  }

  // Food
  wrap.appendChild(el("h4", "Food"));
  for (const d of plan.food) {
    wrap.appendChild(el("strong", `Day ${d.day}`));
    const ul = el("ul");
    for (const m of d.meals) {
      const pick = m.chosen ? `${m.chosen.name} (${vnd(m.chosen.priceVnd)})` : "-";
      ul.appendChild(el("li", `${m.meal} ${m.window}: ${pick}`));
    }
    wrap.appendChild(ul);
  }

  // Lodging
  wrap.appendChild(el("h4", "Lodging"));
  const lodgingList = el("ul");
  for (const d of plan.lodging) {
    lodgingList.appendChild(
      el("li", `Day ${d.day}: ${d.lodging?.name ?? "-"} (${vnd(d.lodging?.priceVnd ?? 0)})`)
    );
  }
  wrap.appendChild(lodgingList);

  // Transport
  wrap.appendChild(el("h4", "Transport"));
  const transportList = el("ul");
  for (const d of plan.transport) {
    transportList.appendChild(
      el("li", `Day ${d.day}: ${d.totalMinutes} min, ${d.totalKm} km, ${vnd(d.totalCostVnd)}`)
    );
  }
  wrap.appendChild(transportList);

  // Các phần còn lại tạm hiện dạng thu gọn, sẽ làm đẹp sau
  for (const key of ["route", "healthcare", "context", "backup", "practicalGuide", "souvenirs"]) {
    const details = el("details");
    details.appendChild(el("summary", key));
    details.appendChild(el("pre", JSON.stringify(plan[key], null, 2)));
    wrap.appendChild(details);
  }

  return wrap;
}

const SCREENS = {
  group: { label: "Group", render: renderGroup },
  order: { label: "Order", render: renderOrder },
  schedule: { label: "Schedule", render: renderSchedule },
  attach: { label: "Attach", render: renderAttach },
};

function showScreen(name) {
  resultBox.replaceChildren();
  const warnings = currentResult.warnings ?? [];
  if (warnings.length) {
    resultBox.appendChild(
      el(
        "p",
        `⚠ ${warnings.length} warning(s): ` +
        warnings.map((w) => w.code + (w.day ? ` (day ${w.day})` : "")).join(", ")
      )
    );
  }
  const nav = el("div");
  for (const [key, screen] of Object.entries(SCREENS)) {
    const button = el("button", screen.label);
    button.type = "button";
    button.disabled = key === name; // nút của màn hình đang xem bị tắt
    button.addEventListener("click", () => showScreen(key));
    nav.appendChild(button);
  }
  resultBox.appendChild(nav);
  resultBox.appendChild(SCREENS[name].render(currentResult));
}

// ===== Explorer =====
const explorerBox = el("div", "");
explorerBox.style.marginTop = "12px";
root.appendChild(explorerBox);

function toIds(value, key) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value[key])) return value[key];
  return [];
}

function renderExplorer() {
  explorerBox.replaceChildren();
  explorerBox.appendChild(el("h3", "Explorer"));

  const completed = toIds(
    loadProgress(ALL_PROVINCES),
    "completedProvinceIds"
  );

  const explored = toIds(
    loadExploredProgress(ALL_PROVINCES),
    "exploredProvinceIds"
  );
  const unlocked = getUnlockedProvinceIds(ALL_PROVINCES, completed);

  let tripIds = [];
  try {
    tripIds = collectProfile().provinceIds || [];
  } catch (err) {
    tripIds = [];
  }

  const table = document.createElement("table");
  table.style.borderCollapse = "collapse";
  table.style.fontSize = "13px";

  for (const p of ALL_PROVINCES) {
    let status = "Còn khóa";
    if (completed.includes(p.id)) status = "Đã hoàn thành";
    else if (explored.includes(p.id)) status = "Đã khám phá";
    else if (unlocked.includes(p.id)) status = "Đã mở";

    const row = document.createElement("tr");
    const nameCell = el("td", (tripIds.includes(p.id) ? "★ " : "") + p.name);
    const statusCell = el("td", status);
    nameCell.style.padding = "2px 8px 2px 0";
    statusCell.style.color = status === "Còn khóa" ? "#999" : "#1a7f37";
    row.appendChild(nameCell);
    row.appendChild(statusCell);
    table.appendChild(row);
  }
  explorerBox.appendChild(table);
}

renderExplorer();
form.addEventListener("change", renderExplorer);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const profile = collectProfile();
  const errors = validateProfile(profile);
  if (errors.length) {
    output.textContent = errors.join("\n");
    return;
  }

  output.textContent = "Planning...";
  try {
    const res = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    const result = await res.json();
    console.log("plan result", result);
    window.lastResult = result; // để xem trong Console

    if (!res.ok || result.ok === false) {
      output.textContent = `Error: ${result.error ?? "unknown"} ${result.reason ?? ""}`;
      return;
    }
    output.textContent = `Done. ${result.warnings?.length ?? 0} warning(s).`;
    currentResult = result;
    showScreen("group");
    renderExplorer();
  } catch (err) {
    output.textContent = "Request failed: " + err.message;
  }
});