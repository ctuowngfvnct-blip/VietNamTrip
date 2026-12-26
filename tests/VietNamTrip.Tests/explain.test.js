import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";
import { contributions, topTwo, buildExplainReason } from "../../src/VietNamTrip.Core/explain.js";

const W = { wi: 0.3, wg: 0.15, ws: 0.15, wr: 0.15 };

describe("topTwo", () => {
  it("chọn S và R cho Vườn hoa Đà Lạt", () => {
    const list = contributions({ I: 1 / 3, G: 0, S: 0.9, R: 0.82 }, W);
    expect(topTwo(list)).toEqual(["S", "R"]);
  });

  it("hai giá trị bằng nhau thì ưu tiên I trước G", () => {
    const list = contributions({ I: 0.5, G: 1, S: 0, R: 0 }, W);
    expect(topTwo(list)).toEqual(["I", "G"]);
  });

  it("bỏ thành phần bằng 0", () => {
    const list = contributions({ I: 0, G: 0, S: 0, R: 0 }, W);
    expect(topTwo(list)).toEqual([]);
  });
});

const poi = { id: "cho_chu", tags: ["local-food", "street-food", "culture", "shopping", "market", "outdoor"], type: "experience" };
const stop = { date: "2026-12-15", weekday: "tue", arrive: "08:55" };
const profile = { interests: ["culture"], groupTypes: ["friends"], landmarks: "few" };
const base = { I: 1, G: 0, S: 0.9, R: 0.78, U: 0, C: 0.1, stale: false, pinned: false };

describe("buildExplainReason", () => {
  it("câu thường: 2 thành phần lớn nhất và giờ mở cửa", () => {
    expect(buildExplainReason(poi, base, stop, profile)).toBe(
      "Chosen for your interest in culture and the December season, open Tuesday at 08:55"
    );
  });

  it("điểm đã đánh sao thì mở đầu bằng 'You starred this'", () => {
    const text = buildExplainReason(poi, { ...base, pinned: true }, stop, profile);
    expect(text.startsWith("You starred this")).toBe(true);
  });

  it("dữ liệu cũ thì có ghi chú", () => {
    const text = buildExplainReason(poi, { ...base, stale: true }, stop, profile);
    expect(text.endsWith("(details may have changed)")).toBe(true);
  });

  it("không có detail thì dùng câu mặc định", () => {
    expect(buildExplainReason(poi, undefined, stop, profile)).toBe("Chosen for its overall score");
  });

  it("chỉ G đóng góp thì chỉ nêu nhóm", () => {
    const d = { ...base, I: 0, G: 1, S: 0, R: 0 };
    expect(buildExplainReason(poi, d, stop, profile)).toBe("Chosen for its appeal to friends, open Tuesday at 08:55");
  });

  it("không quá 120 ký tự", () => {
    const text = buildExplainReason(poi, { ...base, pinned: true, stale: true }, stop, profile);
    expect(text.length).toBeLessThanOrEqual(120);
  });

  it("cùng input thì ra cùng câu", () => {
    expect(buildExplainReason(poi, base, stop, profile)).toBe(buildExplainReason(poi, base, stop, profile));
  });
});

describe("explainReason trong lịch trình thật (attach.js gọi buildExplainReason)", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const questionnaire = JSON.parse(fs.readFileSync(path.join(root, "data", "questionnaire.json"), "utf8"));
  const facade = new TripPlannerFacade();
  const profile = buildDefaultProfile(questionnaire, {
    provinceIds: ["ha_noi", "quang_ninh", "lam_dong", "da_nang", "ho_chi_minh_city"],
    days: 7, startDate: "2026-12-25", budgetVnd: 50000000, interests: ["nature", "culture", "food"],
  });

  it("5 tỉnh × 7 ngày: không phải mọi điểm cùng một câu, mọi câu ≤ 120 ký tự", () => {
    const res = planWithRelaxation((p) => facade.plan(p), profile, { pois: facade.poiRepo.findAll() });
    expect(res.ok).toBe(true);
    const reasons = res.plan.activities.flatMap((d) => d.stops.map((s) => s.explainReason));
    for (const r of reasons) expect(r.length).toBeLessThanOrEqual(120);
    // Bỏ phần giờ mở cửa để chắc là lý do thật sự khác nhau, không chỉ khác giờ.
    const whyOnly = new Set(reasons.map((r) => r.split(", open")[0]));
    expect(whyOnly.size).toBeGreaterThanOrEqual(3);
  });
});
