// Hotspot trên bản đồ: phần chữ trong khung thông tin và độ phủ loại POI của dữ liệu thật.
import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { LOAI_POI, gopGioMoCua, thongTinPoi } from "../../web/hotspots.js";

const pois = JSON.parse(fs.readFileSync(new URL("../../data/pois.json", import.meta.url), "utf8"));
const tuan = (gio, khac = {}) => ({ mon: gio, tue: gio, wed: gio, thu: gio, fri: gio, sat: gio, sun: gio, ...khac });

describe("hotspots", () => {
    it("mọi POI đều có toạ độ và loại đã khai báo icon", () => {
        for (const p of pois) {
            expect(LOAI_POI[p.type], p.id).toBeDefined();
            expect(Number.isFinite(p.lat) && Number.isFinite(p.lon), p.id).toBe(true);
        }
    });

    it("7 ngày cùng giờ thì gộp còn 1 dòng", () => {
        expect(gopGioMoCua(tuan("07:30-17:30"))).toEqual(["Every day: 07:30-17:30"]);
        expect(gopGioMoCua(tuan("00:00-24:00"))).toEqual(["Every day: open 24 hours"]);
    });

    it("ngày đóng cửa tách riêng, chỉ gộp các ngày liền nhau", () => {
        expect(gopGioMoCua(tuan("08:00-17:00", { wed: "closed" }))).toEqual([
            "Mon–Tue: 08:00-17:00", "Wed: closed", "Thu–Sun: 08:00-17:00"
        ]);
    });

    it("field trống thì bỏ qua, không hiện null", () => {
        const dong = thongTinPoi({ opening_hours: tuan("closed"), visit_minutes: null, difficulty: null, price_vnd: 50000 });
        expect(dong.map(([ten]) => ten)).toEqual(["Opening hours", "Approx. price"]);
    });
});
