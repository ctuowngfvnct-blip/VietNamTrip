import { loadProgress, loadExploredProgress } from "../src/VietNamTrip.Core/progress.js";
import { loadWishlist } from "../src/VietNamTrip.Core/wishlist.js";
import { playableProvinces } from "./provinceGame.js";
import { QUESTIONS } from "./plannerQuestions.js";
import { renderTripChart, resetTripChart } from "./tripChart.js";
import { buildTrip, describeChange, editProfile, planWithWishlist } from "./tripData.js";
import { setDevData, toggleDevView } from "./devView.js";
import { failureReason } from "./plannerViewFormatters.js";
import { el, SCREENS, renderScreen, renderFailureAdvice, attachMaxSelectGuard, buildExplorerTable } from "./plannerViews.js";

const root = document.getElementById("planner");
root.classList.add("planner-ui");

const topBar = el("div");
topBar.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;";
topBar.appendChild(el("strong", "Plan your trip"));
const devButton = el("button", "Backstage", "link-button");
devButton.type = "button";
devButton.hidden = true; // chỉ hiện sau khi mở bằng địa chỉ bí mật, xem cuối file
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
    countRow.append("People: ", makeInput("number", countField, { min: q.min, value: q.default }));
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
      box.appendChild(el("p", "Could not load the provinces. Please reload the page.", "field-hint"));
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
    wishlist: loadWishlist().sort(), // địa điểm đã đánh sao; lõi tự bỏ qua điểm ngoài các tỉnh đã chọn
  };
}

function validateProfile(p) {
  const errors = [];
  if (!p.startDate) errors.push("Q1: Please choose a start date.");
  if (!Number.isInteger(p.days) || p.days < 1 || p.days > 14) errors.push("Q1: The trip must be 1 to 14 days long.");
  if (!(p.budgetVnd > 0)) errors.push("Q2: The budget must be greater than 0.");
  if (p.provinceIds.length === 0) errors.push("Q3: Please choose at least 1 province.");
  if (!Number.isInteger(p.headcount) || p.headcount < 1) errors.push("Q4: There must be at least 1 person.");
  if (p.interests.length < 1 || p.interests.length > 3) errors.push("Q5: Please choose 1 to 3 interests.");
  return errors;
}

const submitButton = el("button", "Create itinerary", "planner-submit");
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
  explorerBox.appendChild(el("h3", "Unlocked provinces"));
  const playable = playableProvinces(ALL_PROVINCES);
  const completed = toIds(loadProgress(playable), "completedProvinceIds");
  const explored = toIds(loadExploredProgress(playable), "exploredProvinceIds");
  let tripIds = [];
  try {
    tripIds = collectProfile().provinceIds || [];
  } catch {
    tripIds = [];
  }
  explorerBox.appendChild(buildExplorerTable(ALL_PROVINCES, completed, explored, tripIds));
}

renderExplorer();
form.addEventListener("change", renderExplorer);
window.addEventListener("province-progress", renderExplorer); // map.js báo khi có tỉnh vừa giải xong

function setStatus(text, isError = false) {
  output.textContent = text;
  output.className = isError ? "planner-status is-error" : "planner-status";
}

async function requestPlan(profile) {
  const res = await fetch("/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  const result = await res.json();
  return { result, ok: res.ok && result.ok !== false };
}

let teamMode = false; // true thì hiện các lối vào hậu trường
let trip = null; // chuyến đang xem: { profile, result }
let history = []; // các bản trước, để hoàn tác khi chỉnh trên biểu đồ

function showTrip(note = "") {
  const { profile, result } = trip;
  window.lastResult = result;
  setDevData(profile, result);
  // Tính lại thì giữ nguyên tab đang mở
  const openTab = resultBox.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
  const tab = Object.keys(SCREENS).find((k) => SCREENS[k].label === openTab) ?? "group";
  renderTripChart(chartBox, { profile, result, provinceNames: PROVINCE_NAMES, note, canUndo: history.length > 0 }, {
    onEdit: editTrip,
    onUndo: () => { trip = history.pop(); syncForm(); showTrip("Went back to the previous version."); },
    onOpenDev: teamMode ? (id) => toggleDevView(true, id) : null,
  });
  renderScreen(resultBox, result, tab, { provinceNames: PROVINCE_NAMES });
  document.body.classList.add("has-trip");
}

// Số ngày, nhịp độ, ngân sách chỉnh trên biểu đồ thì biểu mẫu phía trên đổi theo
function syncForm() {
  for (const field of ["days", "budgetVnd", "pace"]) form.elements[field].value = trip.profile[field];
}

async function editTrip(action) {
  chartBox.inert = true; // đang tính thì khoá nút, tránh bấm chồng
  const before = trip;
  const edited = editProfile(before.profile, action);
  let note;
  try {
    const { result, ok, profile, note: starNote } = await planWithWishlist(requestPlan, edited);
    if (trip !== before) return; // người dùng đã tạo chuyến khác trong lúc chờ
    if (ok) {
      history.push(before);
      trip = { profile, result };
      syncForm();
      note = starNote + describeChange(buildTrip(before.result), buildTrip(result));
      if (action.type === "keep") note = `Pinned. Future changes will try to keep this place. ${note}`;
    } else {
      const min = result.budgetAdvice?.minBudgetVnd;
      note = `That change does not work: ${failureReason(result, PROVINCE_NAMES)}.${min ? ` Food and lodging alone need at least ${min.toLocaleString("en-US")} VND.` : ""} Your previous plan is unchanged.`;
    }
  } catch {
    note = "Could not reach the server. Your previous plan is unchanged.";
  } finally {
    chartBox.inert = false;
  }
  showTrip(note);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const asked = collectProfile();
  const errors = validateProfile(asked);
  if (errors.length) {
    resultBox.replaceChildren();
    setStatus(errors.join("\n"), true);
    return;
  }

  chartBox.replaceChildren();
  setStatus("Planning your trip...");
  try {
    const { result, ok, profile, note } = await planWithWishlist(requestPlan, asked);
    trip = null;
    history = [];
    if (!ok) {
      window.lastResult = result;
      setDevData(profile, result);
      setStatus("");
      renderFailureAdvice(resultBox, result, {
        provinceNames: PROVINCE_NAMES,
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
    setStatus(warnCount > 0 ? `Itinerary ready. Notes to check: ${warnCount}.` : "Your itinerary is ready.");
    trip = { profile, result };
    resetTripChart(profile);
    showTrip(note);
    chartBox.scrollIntoView({ behavior: "smooth", block: "start" });
    renderExplorer();
  } catch (err) {
    resultBox.replaceChildren();
    setStatus("Could not reach the server: " + err.message, true);
  }
});

// Lối vào hậu trường cho nhóm: thêm #backstage vào cuối địa chỉ trang, ví dụ http://localhost:3000/#backstage
// Đây là giấu đi cho gọn, không phải khoá: ai đọc mã nguồn vẫn tìm ra.
function openBackstageFromUrl() {
  if (location.hash !== "#backstage") return;
  window.history.replaceState(null, "", location.pathname + location.search); // xoá dấu vết trên thanh địa chỉ
  teamMode = true;
  devButton.hidden = false;
  if (trip) showTrip();
  toggleDevView(true);
}
window.addEventListener("hashchange", openBackstageFromUrl);
openBackstageFromUrl();
