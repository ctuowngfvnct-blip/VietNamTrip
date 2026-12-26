// Luật chơi trên bản đồ: bấm tỉnh nào cũng chơi được, giải nhanh được lưu như thắng thật, tải lại trang thì về 0.
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadProgress } from "../../src/VietNamTrip.Core/progress.js";
import { playableProvinces, quickSolve, resetProgress, startProvince } from "../../web/provinceGame.js";
import { failureReason, isBudgetRelatedFailure } from "../../web/plannerViewFormatters.js";

const provinces = JSON.parse(fs.readFileSync(new URL("../../data/provinces.json", import.meta.url), "utf8"));
const solved = () => loadProgress(playableProvinces(provinces));

beforeEach(() => {
    const box = new Map();
    vi.stubGlobal("localStorage", { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) });
});

describe("provinceGame", () => {
    it("cả 34 tỉnh đều chơi được ngay, không cần theo thứ tự", () => {
        expect(provinces).toHaveLength(34);
        for (const p of provinces) expect(startProvince(provinces, p.id, 7), p.id).toMatchObject({ provinceId: p.id, isSolved: false });
    });

    it("giải nhanh từng tỉnh thì cộng dồn, không làm mất tỉnh đã mở trước đó", () => {
        expect(quickSolve(startProvince(provinces, "ca_mau", 7)).isSolved).toBe(true);
        quickSolve(startProvince(provinces, "ha_noi", 9));
        expect(solved().sort()).toEqual(["ca_mau", "ha_noi"]);
    });

    it("reset thì không còn tỉnh nào mở, và không sửa dữ liệu tỉnh gốc", () => {
        quickSolve(startProvince(provinces, "ca_mau", 7));
        resetProgress();
        expect(solved()).toEqual([]);
        expect(provinces.filter((p) => p.is_demo)).toHaveLength(5);
    });
});

describe("failureReason", () => {
    it("dựng câu tiếng Anh từ mã lỗi, mã lạ thì có câu chung", () => {
        const fail = (v) => failureReason({ validation: { violations: [v] } }, new Map([["hue", "Huế"]]));
        expect(fail({ code: "PROVINCES_EXCEED_DAYS", provinces: 5, days: 3 })).toBe("5 provinces need at least 5 days, but this trip has 3");
        expect(fail({ code: "PROVINCE_DROPPED", provinceId: "hue" })).toContain("Huế");
        // Lõi chỉ biết giá của bản lịch vừa thử, không chứng minh được đó là bản rẻ nhất
        expect(fail({ code: "BUDGET_EXCEEDED", totalVnd: 2882000, budgetVnd: 2000000 })).toBe("this plan would cost 2,882,000 VND, over your budget of 2,000,000 VND");
        expect(failureReason({ error: "???" })).toBe("no plan fits these choices");
    });

    it("báo rõ lý do thiếu chỗ ở / quán ăn pet-friendly và giữ câu cũ khi không liên quan đến pets", () => {
        const petRejected = [{ poiId: "h1", reasons: [{ code: "PET_UNFRIENDLY" }] }];
        expect(failureReason({
            validation: { violations: [{ code: "NIGHT_WITHOUT_LODGING", day: 1 }] },
            rejected: petRejected,
        })).toContain("no pet-friendly lodging");
        expect(failureReason({
            validation: { violations: [{ code: "MEAL_MISSING", day: 2, meal: "dinner" }] },
            rejected: petRejected,
        })).toContain("no pet-friendly restaurant");
        expect(failureReason({
            error: "NO_FEASIBLE_SET",
            validPois: [],
            rejected: petRejected,
        })).toContain("no pet-friendly lodging or restaurant");
        expect(failureReason({
            validation: { violations: [{ code: "NIGHT_WITHOUT_LODGING", day: 1 }] },
            rejected: [],
        })).toBe("there is no suitable place to stay on night 1");
    });

    it("isBudgetRelatedFailure chỉ trả true khi lỗi liên quan ngân sách hoặc budget < minBudgetVnd", () => {
        const advice = { minBudgetVnd: 1450000 };
        expect(isBudgetRelatedFailure({
            error: "NO_FEASIBLE_SET",
            validation: { violations: [{ code: "NIGHT_WITHOUT_LODGING", day: 1 }] },
        }, advice, 125000000)).toBe(false);
        expect(isBudgetRelatedFailure({
            error: "BUDGET_EXCEEDED",
            validation: { violations: [{ code: "BUDGET_EXCEEDED", totalVnd: 2000000, budgetVnd: 1500000 }] },
        }, advice, 125000000)).toBe(true);
        expect(isBudgetRelatedFailure({
            error: "NO_FEASIBLE_SET",
            validation: { violations: [{ code: "EMPTY_DAY", day: 1 }] },
        }, advice, 1000000)).toBe(true);
        expect(isBudgetRelatedFailure({ error: "BUDGET_EXCEEDED" }, null, 1000000)).toBe(false);
    });
});
