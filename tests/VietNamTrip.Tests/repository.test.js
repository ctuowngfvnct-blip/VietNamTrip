import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
    IProvinceRepository,
    IPoiRepository,
    IEdgeRepository,
    JsonProvinceRepository,
    JsonPoiRepository,
    JsonContextRepository,
    JsonEdgeRepository,
    createRepositories
} from "../../src/VietNamTrip.Core/repository.js";

describe("Repository interfaces", () => {
    it("báo lỗi rõ ràng khi chưa cài đặt method trên interface", () => {
        const prov = new IProvinceRepository();
        const poi = new IPoiRepository();
        const edge = new IEdgeRepository();

        expect(() => prov.findAll()).toThrow(/findAll/);
        expect(() => prov.findById("lam_dong")).toThrow(/findById/);
        expect(() => poi.findAll()).toThrow(/findAll/);
        expect(() => poi.findByProvinces(["lam_dong"])).toThrow(/findByProvinces/);
        expect(() => edge.findAll()).toThrow(/findAll/);
        expect(() => edge.findByPoiIds(["p1"])).toThrow(/findByPoiIds/);
    });
});

describe("Json repositories với dữ liệu in-memory", () => {
    const provinces = [
        { id: "lam_dong", name: "Lâm Đồng" },
        { id: "ninh_binh", name: "Ninh Bình" }
    ];
    const pois = [
        { id: "p1", province_id: "lam_dong", type: "attraction" },
        { id: "p2", province_id: "lam_dong", type: "restaurant" },
        { id: "p3", province_id: "ninh_binh", type: "attraction" }
    ];
    const contexts = [
        { province_id: "lam_dong", month: 1, rain_mm: 15 },
        { province_id: "ninh_binh", month: 2, rain_mm: 20 }
    ];

    it("JsonProvinceRepository trả đủ tỉnh và tìm đúng theo id", () => {
        const repo = new JsonProvinceRepository(provinces);
        expect(repo).toBeInstanceOf(IProvinceRepository);
        expect(repo.findAll()).toHaveLength(2);
        expect(repo.findById("lam_dong")).toEqual({ id: "lam_dong", name: "Lâm Đồng" });
        expect(repo.findById("khong_co")).toBeNull();
    });

    it("JsonPoiRepository lọc đúng theo danh sách tỉnh", () => {
        const repo = new JsonPoiRepository(pois);
        expect(repo).toBeInstanceOf(IPoiRepository);
        expect(repo.findAll()).toHaveLength(3);
        expect(repo.findByProvinces(["lam_dong"]).map((p) => p.id)).toEqual(["p1", "p2"]);
        expect(repo.findByProvinces(["lam_dong", "ninh_binh"])).toHaveLength(3);
        expect(repo.findByProvinces([])).toEqual([]);
    });

    it("JsonContextRepository lọc context theo danh sách tỉnh", () => {
        const repo = new JsonContextRepository(contexts);
        expect(repo.findAll()).toHaveLength(2);
        expect(repo.findContextByProvinces(["ninh_binh"])).toEqual([contexts[1]]);
        expect(repo.findContextByProvinces([])).toEqual([]);
    });

    it("JsonEdgeRepository lọc cạnh theo tập POI", () => {
        const repo = new JsonEdgeRepository([
            { from: "p1", to: "p2", minutes: 10, km: 5, cost_vnd: 0 },
            { from: "p2", to: "p3", minutes: 20, km: 10, cost_vnd: 0 }
        ]);
        expect(repo).toBeInstanceOf(IEdgeRepository);
        expect(repo.findAll()).toHaveLength(2);
        expect(repo.findByPoiIds(["p1", "p2"])).toHaveLength(1);
        expect(repo.findByPoiIds([])).toEqual([]);
    });

    it("trả về bản sao mảng ở findAll để tránh sửa nhầm cache", () => {
        const repo = new JsonProvinceRepository(provinces);
        const list = repo.findAll();
        list.push({ id: "gia_lai", name: "Gia Lai" });
        expect(repo.findAll()).toHaveLength(2);
    });
});

describe("Json repositories đọc từ file", () => {
    it("createRepositories đọc được các file JSON thật trong data/", () => {
        const { provinceRepo, poiRepo, contextRepo, edgeRepo } = createRepositories();
        expect(provinceRepo.findAll().length).toBeGreaterThan(0);
        expect(poiRepo.findAll().length).toBeGreaterThan(0);
        expect(contextRepo.findAll().length).toBeGreaterThan(0);
        expect(edgeRepo.findAll().length).toBeGreaterThan(0);
    });

    it("báo lỗi rõ khi file không tồn tại hoặc không phải mảng JSON", () => {
        const badRepo = new JsonPoiRepository("khong_ton_tai/pois.json");
        expect(() => badRepo.findAll()).toThrow(/Không đọc được/);

        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vnt-repo-"));
        const objFile = path.join(tmpDir, "pois.json");
        fs.writeFileSync(objFile, '{"not":"array"}', "utf8");
        try {
            const objRepo = new JsonPoiRepository(objFile);
            expect(() => objRepo.findAll()).toThrow(/một mảng JSON/);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
