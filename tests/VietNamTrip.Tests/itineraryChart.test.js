// Biểu đồ chuyến đi: số trên biểu đồ phải đúng là số lõi đã tính, không tự cộng lại.
import { describe, it, expect } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { buildTripChartData } from "../../web/itineraryChart.js";

const facade = new TripPlannerFacade();
const res = facade.plan({
  provinceIds: ["lam_dong"], days: 3, startDate: "2026-12-25", budgetVnd: 20000000,
  groupTypes: ["friends"], headcount: 2, interests: ["nature", "culture", "food"], pace: "balanced",
});

describe("buildTripChartData", () => {
  it("chi phí: mỗi ngày một cột, đủ 4 loại, tổng lấy từ budget.perDay", () => {
    expect(res.ok).toBe(true);
    const { cost } = buildTripChartData(res.plan);
    expect(cost.series.map((s) => s.label)).toEqual(["Tham quan", "Ăn uống", "Lưu trú", "Đi lại"]);
    expect(cost.days).toHaveLength(res.plan.budget.perDay.length);
    cost.days.forEach((d, i) => {
      const src = res.plan.budget.perDay[i];
      expect(d.total).toBe(src.totalVnd);
      expect(d.values.foodVnd).toBe(src.foodVnd);
    });
  });

  it("di chuyển: số phút mỗi ngày đúng bằng transport.totalMinutes", () => {
    const { travel } = buildTripChartData(res.plan);
    expect(travel.days.map((d) => d.total)).toEqual(res.plan.transport.map((t) => t.totalMinutes));
  });

  it("thiếu dữ liệu thì không lỗi, trả mảng rỗng", () => {
    const data = buildTripChartData({});
    expect(data.cost.days).toEqual([]);
    expect(data.travel.days).toEqual([]);
  });
});
