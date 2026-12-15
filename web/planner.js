import { getUnlockedProvinceIds, loadProgress, loadExploredProgress } from "../src/VietNamTrip.Core/progress.js";
import { el, renderScreen, buildExplorerTable } from "./plannerViews.js";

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
  {
    id: "lodging_nights_mode",
    prompt: "7. Lodging nights for multi-day trips?",
    type: "single",
    required: false,
    profile_field: "lodgingNightsMode",
    default: "n_minus_1",
    options: [
      { value: "n_minus_1", label: "N - 1 nights (checkout final day)" },
      { value: "n_nights", label: "N nights (every day)" },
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
    lodgingNightsMode: data.get("lodgingNightsMode") || "n_minus_1",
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

function showScreen(name) {
  renderScreen(resultBox, currentResult, name);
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

  explorerBox.appendChild(buildExplorerTable(ALL_PROVINCES, completed, explored, unlocked, tripIds));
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