// Lượt thêm lại của bước 8 Validate.
import { describe, expect, it } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { frozenRepositories } from "../fixtures/frozen.js";
import { restoreAttemptLimit, restorePrunedPois } from "../../src/VietNamTrip.Core/restore.js";

const poi = (id) => ({ id });
const ids = (days) => days.map((d) => d.map((p) => p.id));

describe("restorePrunedPois", () => {
    const accept = (days) => ({ days });

    it("thêm vào ngày ít điểm nhất trước, không vượt trần số điểm mỗi ngày", () => {
        const out = restorePrunedPois({ days: [[poi("a"), poi("b")], []] }, [poi("x"), poi("y"), poi("z"), poi("t")],
            { maxPerDay: 2, maxAttempts: 100, tryDays: accept });
        expect(ids(out.state.days)).toEqual([["a", "b"], ["x", "y"]]);
        expect(out.restored).toEqual([{ poiId: "x", day: 2 }, { poiId: "y", day: 2 }]);
    });

    it("lịch xếp thử phạm luật thì giữ nguyên lịch cũ và thử ngày khác", () => {
        const start = { days: [[], [poi("a")]] };
        const onlyDay2 = (days) => (days[0].length === 0 ? { days } : null);
        expect(ids(restorePrunedPois(start, [poi("x")], { maxPerDay: 3, maxAttempts: 100, tryDays: onlyDay2 }).state.days)).toEqual([[], ["a", "x"]]);
        expect(restorePrunedPois(start, [poi("x")], { maxPerDay: 3, maxAttempts: 100, tryDays: () => null }).state).toBe(start);
    });

    it("dừng khi hết số lần thử; càng nhiều địa điểm càng ít lần thử", () => {
        const out = restorePrunedPois({ days: [[], [], []] }, [poi("x"), poi("y")], { maxPerDay: 3, maxAttempts: 4, tryDays: () => null });
        expect(out.attempts).toBe(4);
        expect(restoreAttemptLimit(100)).toBe(400);
        expect(restoreAttemptLimit(1000)).toBe(60);
    });
});

describe("Validate thêm lại điểm trên dữ liệu thật", () => {
    const profile = {
        // Đổi từ Ninh Bình 5tr: phố cổ Hoa Lư giờ đi buổi tối nên ban ngày rộng chỗ, không còn điểm nào phải bỏ rồi thêm lại.
        startDate: "2026-12-25", days: 3, budgetVnd: 4_000_000, provinceIds: ["quang_ninh"], groupTypes: ["friends"],
        headcount: 2, interests: ["nature", "culture"], pace: "balanced"
    };
    const facade = new TripPlannerFacade(frozenRepositories());

    it("Quảng Ninh 3 ngày: có điểm được thêm lại, lịch vẫn hợp lệ và không trùng điểm", () => {
        const r = facade.plan(profile);
        const restored = r.validation.repairActions.filter((a) => a.action === "RESTORED_POI");
        const inPlan = r.plan.activities.flatMap((d) => d.stops.map((s) => s.poiId));
        expect(r.ok).toBe(true);
        expect(restored.length).toBeGreaterThan(0);
        expect(r.plan.budget.withinBudget).toBe(true);
        for (const a of restored) {
            expect(r.plan.activities[a.day - 1].stops.map((s) => s.poiId)).toContain(a.poiId);
            expect(r.validation.prunedPoiIds).not.toContain(a.poiId);
        }
        expect(new Set(inPlan).size).toBe(inPlan.length);
        for (const d of r.plan.activities) expect(d.stops.filter((s) => !s.evening).length).toBeLessThanOrEqual(4);
        expect(r.selected.length).toBe(inPlan.length + r.validation.prunedPoiIds.length);
    });

    it("cùng input ra cùng lịch (BR 8.3.4)", () => {
        expect(JSON.stringify(facade.plan(profile).plan)).toBe(JSON.stringify(facade.plan(profile).plan));
    });
});
