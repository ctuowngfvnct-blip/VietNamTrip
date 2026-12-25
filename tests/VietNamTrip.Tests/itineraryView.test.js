// Task C2: view model của màn hình lịch trình 11 thành phần (chỉ test phần không đụng HTML).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { frozenRepositories } from "../fixtures/frozen.js";
import { planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";
import { buildItineraryViewModel, SECTION_ORDER } from "../../web/itinerary.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const questionnaire = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data-2026-12", "questionnaire.json"), "utf8"));
const facade = new TripPlannerFacade(frozenRepositories());
const planFn = (p) => planWithRelaxation((x) => facade.plan(x), p, { pois: facade.poiRepo.findAll() });

const okResult = planFn(buildDefaultProfile(questionnaire, {
  provinceIds: ["lam_dong", "quang_ninh"], days: 3, startDate: "2026-12-25", budgetVnd: 20000000,
  interests: ["nature", "culture", "food"],
}));
// Hà Nội 3 ngày 1.000.000đ: thấp hơn cận dưới ngân sách nên chắc chắn thất bại (giống noBadPlan.test.js).
const failResult = planFn(buildDefaultProfile(questionnaire, { provinceIds: ["ha_noi"], days: 3, budgetVnd: 1000000 }));

const EXPECTED_TITLES = [
  "Route", "Activities", "Food", "Lodging", "Transport", "Healthcare",
  "Budget", "Context", "Backup", "Practical guide", "Souvenirs",
];

describe("buildItineraryViewModel", () => {
  it("kết quả thật: đủ 11 mục, đúng thứ tự BR §7", () => {
    expect(okResult.ok).toBe(true);
    const vm = buildItineraryViewModel(okResult);
    expect(vm.kind).toBe("plan");
    expect(vm.sections.map((s) => s.title)).toEqual(EXPECTED_TITLES);
    expect(vm.sections.map((s) => s.key)).toEqual(SECTION_ORDER.map(([key]) => key));
  });

  it("kết quả thất bại: là lỗi, không có mục nào, có ngân sách tối thiểu", () => {
    expect(failResult.ok).toBe(false);
    const vm = buildItineraryViewModel(failResult);
    expect(vm.kind).toBe("error");
    expect(vm.sections).toBeUndefined();
    expect(vm.reason).toBeTypeOf("string");
    expect(vm.reason).not.toMatch(/vượt|Không|Ngày/); // câu lỗi phải là tiếng Anh
    expect(vm.minBudgetVnd).toBeGreaterThan(1000000);
  });

  it("mục rỗng vẫn có mặt và được đánh dấu empty", () => {
    const vm = buildItineraryViewModel({ ...okResult, plan: { ...okResult.plan, souvenirs: [], food: [] } });
    expect(vm.sections).toHaveLength(11);
    const byKey = Object.fromEntries(vm.sections.map((s) => [s.key, s]));
    expect(byKey.souvenirs.empty).toBe(true);
    expect(byKey.food.empty).toBe(true);
    expect(byKey.food.groups).toEqual([]);
  });

  it("Lộ trình ghi tên thuật toán TSP của từng ngày", () => {
    const route = buildItineraryViewModel(okResult).sections[0];
    route.groups.forEach((g, i) => {
      expect(okResult.orderedDays[i].algorithm).toMatch(/held-karp|nearest-neighbor-2opt/);
      expect(g.heading).toMatch(/Held-Karp|Nearest neighbor/);
    });
  });

  it("Di chuyển hiện đúng tổng lõi đã tính, không tự cộng lại; tiền theo en-US", () => {
    const transport = buildItineraryViewModel(okResult).sections.find((s) => s.key === "transport");
    transport.groups.forEach((g, i) => {
      const day = okResult.plan.transport[i];
      expect(g.lines).toHaveLength(day.segments.length + 1);
      expect(g.lines.at(-1)).toContain(`${day.totalMinutes} min`);
      expect(g.lines.at(-1)).toContain(day.totalCostVnd.toLocaleString("en-US"));
    });
  });

  it("không đưa warnings của bản nháp vào màn hình", () => {
    const vm = buildItineraryViewModel({ ...okResult, warnings: [{ code: "MAX_TRAVEL_EXCEEDED", day: 1 }] });
    expect(JSON.stringify(vm)).not.toContain("MAX_TRAVEL_EXCEEDED");
  });
});
