import { getUnlockedProvinceIds, loadProgress, loadExploredProgress } from "../src/VietNamTrip.Core/progress.js";
import { QUESTIONS } from "./plannerQuestions.js";
import { renderTripChart } from "./tripChart.js";
import { setDevData, toggleDevView } from "./devView.js";
import { el, renderScreen, renderFailureAdvice, attachMaxSelectGuard, buildExplorerTable } from "./plannerViews.js";

const root = document.getElementById("planner");
root.classList.add("planner-ui");

const topBar = el("div");
topBar.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;";
topBar.appendChild(el("strong", "Lập lịch trình"));
const devButton = el("button", "Hậu trường thuật toán", "link-button");
devButton.type = "button";
devButton.onclick = () => toggleDevView();
topBar.appendChild(devButton);
root.appendChild(topBar);

const form = document.createElement("form");
root.appendChild(form);

function makeInput(type, name, attrs = {}) {
  const input = document.createElement("input");
  input.type = type;
  input.name = name;
  Object.assign(input, attrs);
  return input;
}

function makeCheckbox(name, value, text) {
  const label = document.createElement("label");
  label.style.display = "block";
  label.style.cursor = "pointer";
  const input = makeInput("checkbox", name, { value });
  label.append(input, " ", text);
  return label;
}

function renderChoiceField(box, q) {
  if (q.type === "group_count") {
    const [groupField, countField] = q.profile_field;
    for (const o of q.options) box.appendChild(makeCheckbox(groupField, o.value, o.label));
    const countRow = el("div", null, "input-row");
    countRow.style.marginTop = "6px";
    countRow.append("Số người: ", makeInput("number", countField, { min: q.min, value: q.default }));
    box.appendChild(countRow);
    return;
  }
  if (q.type === "multi_select") {
    const listWrap = el("div");
    for (const o of q.options) listWrap.appendChild(makeCheckbox(q.profile_field, o.value, o.label));
    const hint = el("p", "", "field-hint");
    hint.setAttribute("aria-live", "polite");
    attachMaxSelectGuard(listWrap, q.max_select, hint);
    box.append(listWrap, hint);
    return;
  }
  if (q.type === "single_select") {
    const select = document.createElement("select");
    select.name = q.profile_field;
    for (const o of q.options) select.appendChild(new Option(o.label, o.value));
    select.value = q.default;
    box.appendChild(select);
  }
}

function renderQuestion(q) {
  const box = el("div", null, "question");
  box.dataset.id = q.id;
  box.appendChild(el("h3", `${q.step}. ${q.title}`));
  if (q.type === "trip_dates") {
    const [dateField, daysField] = q.profile_field;
    const row = el("div", null, "input-row");
    row.append(
      makeInput("date", dateField, { value: q.defaultDate ?? "2026-12-10" }),
      makeInput("number", daysField, { min: q.min, max: q.max, value: q.defaultDays ?? 3 })
    );
    box.appendChild(row);
  } else if (q.type === "number") {
    box.appendChild(makeInput("number", q.profile_field, { min: q.min, step: q.inputStep ?? 1000, value: q.default }));
  } else if (q.type === "province_select") {
    if (AVAILABLE_PROVINCES.length === 0) {
      box.appendChild(el("p", "Không tải được danh sách tỉnh. Hãy tải lại trang.", "field-hint"));
    } else {
      const list = el("div", null, "province-list");
      for (const p of AVAILABLE_PROVINCES) list.appendChild(makeCheckbox(q.profile_field, p.id, p.name));
      box.appendChild(list);
    }
  } else {
    renderChoiceField(box, q);
  }
  return box;
}

let ALL_PROVINCES = [];
let AVAILABLE_PROVINCES = [];
let PROVINCE_NAMES = new Map();

try {
  const provincesResponse = await fetch("/api/provinces");
  ALL_PROVINCES = await provincesResponse.json();
  PROVINCE_NAMES = new Map(ALL_PROVINCES.map((p) => [p.id, p.name]));
  AVAILABLE_PROVINCES = ALL_PROVINCES; // cho chọn đủ 34 tỉnh, không phụ thuộc tiến độ ghép hình
} catch (err) {
  console.error("Could not load provinces:", err);
  AVAILABLE_PROVINCES = ALL_PROVINCES;
}

for (const q of QUESTIONS) form.appendChild(renderQuestion(q));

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

function validateProfile(p) {
  const errors = [];
  if (!p.startDate) errors.push("Q1: Vui lòng chọn ngày bắt đầu.");
  if (!Number.isInteger(p.days) || p.days < 1 || p.days > 14) errors.push("Q1: Số ngày phải từ 1 đến 14.");
  if (!(p.budgetVnd > 0)) errors.push("Q2: Ngân sách phải lớn hơn 0.");
  if (p.provinceIds.length === 0) errors.push("Q3: Vui lòng chọn ít nhất 1 tỉnh.");
  if (!Number.isInteger(p.headcount) || p.headcount < 1) errors.push("Q4: Số người phải ít nhất là 1.");
  if (p.interests.length < 1 || p.interests.length > 3) errors.push("Q5: Vui lòng chọn từ 1 đến 3 sở thích.");
  return errors;
}

const submitButton = el("button", "Tạo lịch trình", "planner-submit");
submitButton.type = "submit";
form.appendChild(submitButton);

const output = el("p", "", "planner-status");
output.setAttribute("role", "status");
output.setAttribute("aria-live", "polite");
root.appendChild(output);

const chartBox = el("div");
const resultBox = el("div");
root.append(chartBox, resultBox);

const explorerBox = el("div");
explorerBox.style.marginTop = "12px";
root.appendChild(explorerBox);

function toIds(value, key) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value[key])) return value[key];
  return [];
}

function renderExplorer() {
  explorerBox.replaceChildren();
  explorerBox.appendChild(el("h3", "Tiến độ mở khóa (Explorer)"));
  const completed = toIds(loadProgress(ALL_PROVINCES), "completedProvinceIds");
  const explored = toIds(loadExploredProgress(ALL_PROVINCES), "exploredProvinceIds");
  const unlocked = getUnlockedProvinceIds(ALL_PROVINCES, completed);
  let tripIds = [];
  try {
    tripIds = collectProfile().provinceIds || [];
  } catch {
    tripIds = [];
  }
  explorerBox.appendChild(buildExplorerTable(ALL_PROVINCES, completed, explored, unlocked, tripIds));
}

renderExplorer();
form.addEventListener("change", renderExplorer);

function setStatus(text, isError = false) {
  output.textContent = text;
  output.className = isError ? "planner-status is-error" : "planner-status";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const profile = collectProfile();
  const errors = validateProfile(profile);
  if (errors.length) {
    resultBox.replaceChildren();
    setStatus(errors.join("\n"), true);
    return;
  }

  chartBox.replaceChildren();
  setStatus("Đang lập lịch trình...");
  try {
    const res = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    const result = await res.json();
    window.lastResult = result;
    setDevData(profile, result);
    if (!res.ok || result.ok === false) {
      setStatus("");
      renderFailureAdvice(resultBox, result, {
        currentBudgetVnd: profile.budgetVnd,
        currentDays: profile.days,
        onApplyBudget: (val) => {
          const input = form.querySelector('input[name="budgetVnd"]');
          if (input) { input.value = String(val); input.focus(); }
        },
        onApplyDays: (val) => {
          const input = form.querySelector('input[name="days"]');
          if (input) { input.value = String(val); input.focus(); }
        },
      });
      return;
    }
    const warnCount = result.warnings?.length ?? 0;
    setStatus(warnCount > 0 ? `Hoàn tất với ${warnCount} lưu ý.` : "Đã tạo lịch trình thành công.");
    renderTripChart(chartBox, result.plan, () => toggleDevView(true));
    chartBox.scrollIntoView({ behavior: "smooth", block: "start" });
    renderScreen(resultBox, result, "group", { provinceNames: PROVINCE_NAMES });
    renderExplorer();
  } catch (err) {
    resultBox.replaceChildren();
    setStatus("Lỗi kết nối máy chủ: " + err.message, true);
  }
});
