import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createApp } from "../../src/VietNamTrip.Api/app.js";
import { loadDataStore } from "../../src/VietNamTrip.Api/dataStore.js";

const DAILY_HOURS = Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "07:00-18:00"])
);

// Dữ liệu giả, để test không hỏng mỗi khi nhóm sửa dữ liệu thật.
const store = {
    provinces: [{ id: "lam_dong" }, { id: "ninh_binh" }],
    pois: [
        {
            id: "a",
            name: "Điểm A",
            province_id: "lam_dong",
            type: "attraction",
            lat: 11.9,
            lon: 108.4,
            opening_hours: DAILY_HOURS,
            visit_minutes: { short: 60, long: 90 },
            price_vnd: 50000,
            tags: ["nature", "outdoor"],
            difficulty: "easy",
            popularity: 0.8,
            last_verified: "2026-11-20"
        },
        { id: "b", province_id: "lam_dong", type: "lodging" },
        {
            id: "quan", name: "Quán ăn", province_id: "lam_dong", type: "restaurant", lat: 11.9, lon: 108.4,
            opening_hours: Object.fromEntries(Object.keys(DAILY_HOURS).map((d) => [d, "06:00-22:00"])),
            price_vnd: 30000, tags: ["local-food"], difficulty: null, popularity: 0.6, last_verified: "2026-11-20"
        },
        { id: "c", province_id: "ninh_binh", type: "attraction" }
    ],
    edges: [{ from: "a", to: "b", minutes: 10, km: 5, cost_vnd: 0 }],
    context: [
        { province_id: "lam_dong", month: 1 },
        { province_id: "lam_dong", month: 2 },
        { province_id: "ninh_binh", month: 1 }
    ],
    boundaries: [{ type: "FeatureCollection", features: [] }],
    questionnaire: [{ id: "Q1", step: 1, title: "Số ngày", type: "trip_dates", required: true, profile_field: ["days", "startDate"] }]
};

let server;
let base;

beforeAll(async () => {
    // Cổng 0 = để máy tự chọn một cổng đang trống.
    await new Promise((resolve) => {
        server = createApp(store).listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(
    () =>
        new Promise((resolve) => {
            server.close(resolve);
            // Vài test chỉ xem mã trạng thái, không đọc hết nội dung, nên kết nối
            // có thể còn mở. Ngắt luôn, nếu không close() sẽ đứng chờ.
            server.closeAllConnections();
        })
);

const get = (url) => fetch(base + url);
const getJson = async (url) => (await get(url)).json();
const ids = async (url) => (await getJson(url)).map((x) => x.id);

describe("API", () => {
    it.each([
        ["/api/health", { ok: true }],
        ["/api/provinces", store.provinces],
        ["/api/provinces/lam_dong", { id: "lam_dong" }],
        ["/api/edges", store.edges],
        ["/api/boundaries", store.boundaries],
        ["/api/questionnaire", store.questionnaire]
    ])("GET %s", async (url, expected) => {
        expect(await getJson(url)).toEqual(expected);
    });

    it("lọc POI theo tỉnh và loại", async () => {
        expect(await ids("/api/pois")).toEqual(["a", "b", "quan", "c"]);
        expect(await ids("/api/pois?province=lam_dong")).toEqual(["a", "b", "quan"]);
        expect(await ids("/api/pois?type=attraction")).toEqual(["a", "c"]);
        expect(await ids("/api/pois?province=lam_dong&type=lodging")).toEqual(["b"]);
    });

    it("lọc nhiều tỉnh", async () => {
        expect(await ids("/api/pois?province=lam_dong,ninh_binh")).toHaveLength(4);
        expect(await ids("/api/pois?province=lam_dong&province=ninh_binh")).toHaveLength(4);
    });

    it("lọc context theo tỉnh và tháng", async () => {
        expect(await getJson("/api/context?province=lam_dong&month=2")).toEqual([store.context[1]]);
        expect(await getJson("/api/context?month=1")).toHaveLength(2);
    });

    it.each([
        ["/api/provinces/lam-dong", 404],
        ["/api/pois?province=lam-dong", 404],
        ["/api/context?province=khong_co", 404],
        ["/api/pois?type=cafe", 400],
        ["/api/context?month=13", 400],
        ["/api/context?month=abc", 400],
        ["/api/khong_co", 404]
    ])("đầu vào sai %s trả %i kèm thông báo", async (url, status) => {
        const res = await get(url);
        expect(res.status).toBe(status);
        expect((await res.json()).error).toBeTruthy();
    });
});

describe("file tĩnh", () => {
    // Các đường mà trang web đang cần.
    it.each([
        "/",
        "/planner.js",
        "/map.js",
        "/data/boundaries.geojson",
        "/picture/hanoi.webp",
        "/src/VietNamTrip.Core/game.js",
        "/src/VietNamTrip.Core/puzzle.js",
        "/src/VietNamTrip.Core/progress.js"
    ])("tải được %s", async (url) => {
        expect((await get(url)).status).toBe(200);
    });

    // Những thứ KHÔNG được lộ ra ngoài.
    it.each([
        "/package.json",
        "/.gitignore",
        "/.env.example",
        "/src/VietNamTrip.Api/server.js",
        "/data/..%2Fpackage.json",
        "/picture/%2e%2e%2fpackage.json"
    ])("không tải được %s", async (url) => {
        expect((await get(url)).ok).toBe(false);
    });
    it("POST /api/plan chạy pipeline và kiểm tra đầu vào", async () => {
        const okRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                days: 1,
                startDate: "2026-12-10",
                budgetVnd: 1000000,
                provinceIds: ["lam_dong"],
                interests: ["nature"],
                groupTypes: ["friends"],
                headcount: 2,
                pace: "balanced"
            })
        });
        expect(okRes.status).toBe(200);
        const body = await okRes.json();
        expect(body.ok).toBe(true);
        expect(body.selected.map((p) => p.id)).toEqual(["a"]);
        expect(body.scores.a).toBeGreaterThan(0);

        const badRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ provinceIds: [] })
        });
        expect(badRes.status).toBe(400);

        const unknownRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ provinceIds: ["khong_co"] })
        });
        expect(unknownRes.status).toBe(404);

        const arrayBodyRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([])
        });
        expect(arrayBodyRes.status).toBe(400);

        const badDateRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                days: 1,
                startDate: "invalid-date",
                budgetVnd: 1000000,
                provinceIds: ["lam_dong"]
            })
        });
        expect(badDateRes.status).toBe(400);
        expect((await badDateRes.json()).error).toBeTypeOf("string");

        const noFeasibleRes = await fetch(base + "/api/plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                days: 1,
                startDate: "2026-12-10",
                budgetVnd: 1000000,
                provinceIds: ["lam_dong"],
                mustAvoid: ["a"]
            })
        });
        expect(noFeasibleRes.status).toBe(200);
        const noFeasibleBody = await noFeasibleRes.json();
        expect(noFeasibleBody.ok).toBe(false);
        expect(noFeasibleBody.error).toBe("NO_FEASIBLE_SET");
    });
});

describe("loadDataStore", () => {
    it("báo rõ file nào không đọc được", () => {
        expect(() => loadDataStore("thu_muc_khong_co")).toThrow(/provinces\.json/);
    });
});