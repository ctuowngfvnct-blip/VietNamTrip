// Task D2: lịch trình không qua Validate thì không trả ra (BR 8.3.1); thất bại thì nới lỏng trước (BR 8.3.2).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { TripPlannerFacade } from "../../src/VietNamTrip.Core/facade.js";
import { planWithRelaxation } from "../../src/VietNamTrip.Core/relaxation.js";
import { createApp } from "../../src/VietNamTrip.Api/app.js";
import { buildDefaultProfile } from "../../scripts/run-e2e.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const questionnaire = JSON.parse(fs.readFileSync(path.join(root, "data", "questionnaire.json"), "utf8"));
const PLAN_FIELDS = ["plan", "days", "orderedDays", "scheduledDays", "selected"];

const facade = new TripPlannerFacade();
const pois = facade.poiRepo.findAll();
const planFn = (p) => facade.plan(p);

// Hà Nội 3 ngày với 1.000.000đ: thấp hơn cận dưới ngân sách nên chắc chắn vô nghiệm.
const HA_NOI_CHEAP = buildDefaultProfile(questionnaire, { provinceIds: ["ha_noi"], days: 3, budgetVnd: 1000000 });
// Lâm Đồng 3 ngày nhịp packed 2.500.000đ (headcount=2): hỏng ở Validate, nới xuống relaxed thì qua.
const LAM_DONG_PACKED = buildDefaultProfile(questionnaire, {
    provinceIds: ["lam_dong"],
    days: 3,
    pace: "packed",
    budgetVnd: 2500000,
    interests: ["nature", "culture", "food"]
});

describe("Facade không trả lịch trình lỗi (BR 8.3.1)", () => {
    it("thất bại thì chỉ có thông tin chẩn đoán, không có plan hay điểm đã chọn", () => {
        const res = facade.plan(HA_NOI_CHEAP);
        expect(res.ok).toBe(false);
        for (const field of PLAN_FIELDS) expect(res, field).not.toHaveProperty(field);
        expect(res.error).toBeTypeOf("string");
        expect(res.reason).toBeTypeOf("string");
        expect(res.failedAt).toBe("ValidateStep");
        expect(Object.keys(res.validation).sort()).toEqual(["ok", "violations"]);
        expect(res.validation.ok).toBe(false);
    });

    it("thành công thì vẫn trả đủ plan như cũ", () => {
        const res = facade.plan(buildDefaultProfile(questionnaire, { provinceIds: ["lam_dong"] }));
        expect(res.ok).toBe(true);
        for (const field of PLAN_FIELDS) expect(res, field).toHaveProperty(field);
    });
});

describe("Nối planWithRelaxation (A1) vào luồng lập lịch", () => {
    it("Hà Nội 3 ngày 1.000.000đ: không có plan, có budgetAdvice.minBudgetVnd lớn hơn ngân sách", () => {
        const res = planWithRelaxation(planFn, HA_NOI_CHEAP, { pois });
        expect(res.ok).toBe(false);
        for (const field of PLAN_FIELDS) expect(res, field).not.toHaveProperty(field);
        expect(res.budgetAdvice.minBudgetVnd).toBeGreaterThan(1000000);
    });

    it("bộ câu trả lời cần nới lỏng thì thành công với relaxations không rỗng", () => {
        expect(facade.plan(LAM_DONG_PACKED).ok).toBe(false); // lần đầu hỏng
        const res = planWithRelaxation(planFn, LAM_DONG_PACKED, { pois });
        expect(res.ok).toBe(true);
        expect(res.relaxations.length).toBeGreaterThan(0);
        expect(res.relaxations).toContainEqual({ rule: "pace", from: "packed", to: "balanced" });
        expect(res.plan).toBeDefined();
    });
});

describe("POST /api/plan dùng nới lỏng và không lộ lịch trình lỗi", () => {
    let server;
    let base;
    beforeAll(async () => {
        await new Promise((resolve) => {
            server = createApp().listen(0, resolve);
        });
        base = `http://127.0.0.1:${server.address().port}`;
    });
    afterAll(() => new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
    }));

    const post = async (profile) => {
        const res = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(profile)
        });
        expect(res.status).toBe(200);
        return res.json();
    };

    it("Hà Nội 3 ngày 1.000.000đ trả lỗi kèm budgetAdvice, không có plan", async () => {
        const body = await post(HA_NOI_CHEAP);
        expect(body.ok).toBe(false);
        expect(body.plan).toBeUndefined();
        expect(body.selected).toBeUndefined();
        expect(body.budgetAdvice.minBudgetVnd).toBeGreaterThan(1000000);
    });

    it("Lâm Đồng packed được nới lỏng và trả plan", async () => {
        const body = await post(LAM_DONG_PACKED);
        expect(body.ok).toBe(true);
        expect(body.relaxations.length).toBeGreaterThan(0);
        expect(body.plan).toBeDefined();
    });
});
