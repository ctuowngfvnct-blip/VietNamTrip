// Biểu đồ chi phí cho người dùng và danh mục thuật toán của trang hậu trường, chạy trên dữ liệu thật.
import fs from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { ALGORITHMS, buildFunnel, runMeasure } from "../../web/devAlgorithms.js";
import { buildDayCosts } from "../../web/tripChart.js";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"));
const profile = {
  startDate: "2026-12-25", days: 3, budgetVnd: 20_000_000, provinceIds: ["lam_dong"], groupTypes: ["friends"],
  headcount: 2, interests: ["nature", "culture"], pace: "balanced",
};
let ctx;

beforeAll(() => {
  const raw = new TripPlannerFacade().plan(profile);
  // Giống những gì trình duyệt nhận được qua /api/plan
  const result = { ...raw, scores: Object.fromEntries(raw.scores), relaxations: [] };
  ctx = { profile, result, pois: read("data/pois.json"), edges: read("data/edges.json") };
});

describe("biểu đồ chi phí", () => {
  it("mỗi ngày một vạch, ngày tốn nhất dài 100%, số tiền đúng như lõi trả về", () => {
    const days = buildDayCosts(ctx.result.plan);
    expect(days).toHaveLength(3);
    expect(Math.max(...days.map((d) => d.percent))).toBe(100);
    expect(days[0].total).toBe(`${ctx.result.plan.budget.perDay[0].totalVnd.toLocaleString("vi-VN")} đ`);
  });
  it("không có plan thì không có vạch nào", () => expect(buildDayCosts(null)).toEqual([]));
});

describe("hậu trường", () => {
  it("phễu chỉ giảm dần", () => {
    const v = buildFunnel(ctx.result).map((r) => r.value);
    expect(v).toEqual([...v].sort((a, b) => b - a));
    expect(buildFunnel({ ok: false })).toEqual([]);
  });
  it.each(ALGORITHMS.map((a) => [a.id, a]))("%s: file có thật, đủ phần giải thích, chạy được", (_, a) => {
    for (const f of a.file.split(", ")) expect(fs.existsSync(new URL(`../../src/VietNamTrip.Core/${f}`, import.meta.url)), f).toBe(true);
    for (const k of ["problem", "how", "structure", "time", "space", "why"]) expect(a[k], k).toBeTruthy();
    for (const f of a.facts(ctx)) expect(f).not.toMatch(/undefined|NaN/);
    expect(() => a.facts({ ...ctx, result: null })).not.toThrow();
    if (!a.measure) return expect(a.noMeasure).toBeTruthy();
    const m = runMeasure(a, ctx, (fn) => { fn(); return 1; }); // đồng hồ giả: chỉ kiểm tra là chạy được
    expect(m.sizes.length).toBeGreaterThan(2);
  });
});
