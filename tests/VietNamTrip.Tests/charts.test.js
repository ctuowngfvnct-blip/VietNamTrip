// Biểu đồ chuyến đi cho người dùng và danh mục thuật toán của trang hậu trường, chạy trên dữ liệu thật.
import fs from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { frozenRepositories } from "../fixtures/frozen.js";
import { ALGORITHMS, buildPipeline, runMeasure } from "../../web/devAlgorithms.js";
import { buildTrip, describeChange, editProfile, planWithWishlist } from "../../web/tripData.js";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"));
const profile = {
  startDate: "2026-12-25", days: 3, budgetVnd: 20_000_000, provinceIds: ["lam_dong"], groupTypes: ["friends"],
  headcount: 2, interests: ["nature", "culture"], pace: "balanced",
};
let ctx;
let facade;

beforeAll(() => {
  const raw = (facade = new TripPlannerFacade(frozenRepositories())).plan(profile);
  // Giống những gì trình duyệt nhận được qua /api/plan
  const result = { ...raw, scores: Object.fromEntries(raw.scores), scoreDetails: Object.fromEntries(raw.scoreDetails), relaxations: [] };
  ctx = { profile, result, pois: read("tests/fixtures/data-2026-12/pois.json"), edges: read("tests/fixtures/data-2026-12/edges.json") };
});

describe("biểu đồ chuyến đi", () => {
  it("mỗi ngày một hàng, đủ giờ, bữa ăn, tiền, đường đi đúng như lõi trả về", () => {
    const t = buildTrip(ctx.result, new Map([["lam_dong", "Lâm Đồng"]]));
    expect(t.days).toHaveLength(3);
    expect(t.total).toBe(ctx.result.plan.budget.totalVnd);
    expect(t.days[0].date).toBe("Fri 25 Dec");
    expect(t.days[0].weather[0]).toContain("Lâm Đồng");
    expect(t.days.map((d) => d.money.totalVnd)).toEqual(ctx.result.plan.budget.perDay.map((d) => d.totalVnd));
    for (const d of t.days) {
      expect(d.meals.length).toBeGreaterThan(0);
      for (const s of d.stops) expect(s.end).toBeGreaterThan(s.start);
    }
    expect(JSON.stringify(t)).not.toMatch(/undefined|NaN/);
  });
  it("bỏ một điểm rồi tính lại: điểm đó biến mất và câu tóm tắt có nhắc tên", () => {
    const before = buildTrip(ctx.result), gone = before.days[0].stops[0];
    const after = buildTrip(facade.plan(editProfile(profile, { type: "remove", id: gone.id })));
    expect(after.days.flatMap((d) => d.stops.map((s) => s.id))).not.toContain(gone.id);
    expect(describeChange(before, after)).toContain(gone.name);
    expect(describeChange(before, before)).toBe("Plan recalculated, nothing changed.");
  });
  it("Wishlist làm chuyến không xếp được thì xếp lại không có nó và báo cho người dùng", async () => {
    const seen = [];
    const send = (okWhen) => async (p) => { seen.push(p.wishlist); return { ok: okWhen(p), result: {} }; };
    const stars = { ...profile, wishlist: ["a"] };

    const fits = await planWithWishlist(send(() => true), stars);
    expect([fits.profile.wishlist, fits.note, seen]).toEqual([["a"], "", [["a"]]]);

    const retried = await planWithWishlist(send((p) => p.wishlist.length === 0), stars);
    expect(retried).toMatchObject({ ok: true, profile: { wishlist: [] } });
    expect(retried.note).toContain("starred places");
    expect(stars.wishlist).toEqual(["a"]); // không sửa yêu cầu gốc

    expect(await planWithWishlist(send(() => false), stars)).toMatchObject({ ok: false, note: "" });
  });
  it("sửa yêu cầu không làm hỏng bản cũ, và giữ với bỏ không mâu thuẫn nhau", () => {
    const kept = editProfile(profile, { type: "keep", id: "a" });
    expect(profile.mustVisit).toBeUndefined();
    expect(editProfile(kept, { type: "remove", id: "a" })).toMatchObject({ mustVisit: [], mustAvoid: ["a"] });
    expect(editProfile(kept, { type: "swap", id: "a", to: "b" })).toMatchObject({ mustVisit: ["b"], mustAvoid: ["a"] });
    expect(editProfile(profile, { type: "set", field: "days", value: 5 }).days).toBe(5);
  });
});

describe("hậu trường", () => {
  it("đủ tám bước, số địa điểm chỉ giảm dần, lời kể khớp với kết quả của Validate", () => {
    const rows = buildPipeline(ctx.result), v = rows.map((r) => r.value);
    expect(rows).toHaveLength(8);
    expect(v).toEqual([...v].sort((a, b) => b - a));
    expect(rows[7].text).toContain(`dropped ${ctx.result.validation.prunedPoiIds.length}`);
    expect(buildPipeline({ ok: false })).toEqual([]);
  });
  it.each(ALGORITHMS.map((a) => [a.id, a]))("%s: file có thật, đủ phần giải thích, chạy được", (_, a) => {
    for (const f of a.file.split(", ")) expect(fs.existsSync(new URL(`../../src/VietNamTrip.Core/${f}`, import.meta.url)), f).toBe(true);
    for (const k of ["problem", "how", "structure", "time", "space", "why"]) expect(a[k], k).toBeTruthy();
    for (const f of a.facts(ctx)) expect(f).not.toMatch(/undefined|NaN/);
    expect(() => a.facts({ ...ctx, result: null })).not.toThrow();
    if (/^[1-8]\. /.test(a.name)) { // tám bước: phải nói được cái gì quyết định, và vì sao chuyến này ra kết quả đó
      expect(a.decides).toBeTruthy();
      const why = a.because(ctx).filter(Boolean);
      expect(why.length).toBeGreaterThan(0);
      expect(why.join(" ")).not.toMatch(/undefined|NaN|null/);
      expect(() => a.because({ ...ctx, result: null })).not.toThrow();
    }
    if (!a.measure) return expect(a.noMeasure).toBeTruthy();
    const m = runMeasure(a, ctx, (fn) => { fn(); return 1; }); // đồng hồ giả: chỉ kiểm tra là chạy được
    expect(m.sizes.length).toBeGreaterThan(2);
  });
});
