import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    validateData,
    formatReport,
    normalizeName,
    haversineMeters,
    pointInPolygon,
    findClosePairs,
    ESSENTIAL_POIS
} from "../../src/VietNamTrip.Core/dataValidator.js";

const TODAY = new Date("2026-11-20T00:00:00Z");

// Hàm chứ không phải hằng: test hay sửa giờ của một POI, không được lây sang POI khác.
const hours = () => Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "07:00-17:00"])
);

// POI "lót" cho đủ nhóm thiết yếu BR-11.1 (10 POI, 2 lodging, 3 restaurant, 1 hospital).
// Đặt thẳng hàng, cách nhau ~1 km để không dính kiểm tra trùng toạ độ.
const FILLER_TYPES = ["lodging", "lodging", "restaurant", "restaurant", "hospital", "attraction", "attraction", "attraction"];
function fillerPois() {
    return FILLER_TYPES.map((type, i) => ({
        id: `filler_${i}`,
        name: `Điểm lót ${i}`,
        province_id: "lam_dong",
        type,
        lat: 11.8,
        lon: 108.0 + i * 0.01,
        opening_hours: hours(),
        visit_minutes: { short: 60, long: 90 },
        price_vnd: 100000,
        tags: ["outdoor"],
        difficulty: "easy",
        popularity: 0.5,
        source: "https://example.com",
        last_verified: "2026-10-18"
    }));
}

// Bộ dữ liệu nhỏ, hợp lệ hoàn toàn. Mỗi test sửa đúng một chỗ.
// pois[0] và pois[1] là hai POI chính để test sửa; phía sau là POI lót.
function makeData() {
    return {
        provinces: [
            {
                id: "lam_dong",
                name: "Lâm Đồng",
                terrain_primary: "mountain",
                terrain_secondary: "forest",
                map_color: "#708090",
                center: [11.69, 107.98],
                bbox: [107.2, 10.48, 108.96, 12.81],
                puzzle_image: "picture/lamdong.webp",
                is_demo: true,
                source: "https://example.com",
                last_verified: "2026-10-18"
            }
        ],
        pois: [
            {
                id: "puppy_farm",
                name: "Puppy Farm",
                province_id: "lam_dong",
                type: "attraction",
                lat: 11.9,
                lon: 108.4,
                opening_hours: hours(),
                visit_minutes: { short: 60, long: 120 },
                price_vnd: 120000,
                tags: ["outdoor"],
                difficulty: "easy",
                popularity: 0.5,
                source: "https://example.com",
                last_verified: "2026-10-18"
            },
            {
                id: "nam_nuong",
                name: "Nậm Nướng Đà Lạt",
                province_id: "lam_dong",
                type: "restaurant",
                lat: 11.95,
                lon: 108.45,
                opening_hours: hours(),
                visit_minutes: { short: 60, long: 90 },
                price_vnd: 90000,
                tags: ["restaurant"],
                difficulty: null,
                popularity: null,
                source: "https://example.com",
                last_verified: "2026-10-18"
            },
            ...fillerPois()
        ],
        edges: [{ from: "puppy_farm", to: "nam_nuong", minutes: 16, km: 7.4, cost_vnd: 0 }],
        context: [
            {
                province_id: "lam_dong",
                month: 1,
                avg_temp_c: 17.5,
                rain_mm: 15,
                season: "dry",
                storm_flood_risk: "low",
                crowd_level: "high",
                price_level: "peak"
            }
        ],
        boundaries: [
            {
                type: "FeatureCollection",
                features: [
                    {
                        type: "Feature",
                        properties: { id: "lam_dong" },
                        // Trùng khung bbox của tỉnh, để mọi POI hợp lệ đều nằm trong.
                        geometry: {
                            type: "Polygon",
                            coordinates: [[[107.2, 10.48], [108.96, 10.48], [108.96, 12.81], [107.2, 12.81], [107.2, 10.48]]]
                        }
                    }
                ]
            }
        ]
    };
}

const run = (data, options = {}) => validateData(data, { today: TODAY, ...options });
const codes = (list) => list.map((x) => x.code);

describe("validateData: dữ liệu hợp lệ", () => {
    it("không có lỗi và không có cảnh báo", () => {
        const result = run(makeData(), { fileExists: () => true });
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
    });

    it("chấp nhận boundaries là một FeatureCollection đơn", () => {
        const data = makeData();
        data.boundaries = data.boundaries[0];
        expect(run(data).errors).toEqual([]);
    });
});

describe("validateData: toạ độ (BR-11.3)", () => {
    it("báo lỗi khi toạ độ nằm ngoài bbox của tỉnh", () => {
        const data = makeData();
        data.pois[0].lat = 21.0;
        const result = run(data);
        expect(codes(result.errors)).toContain("OUT_OF_BBOX");
    });

    it("chấp nhận toạ độ nằm đúng trên biên bbox", () => {
        const data = makeData();
        data.pois[0].lon = 107.2;
        expect(run(data).errors).toEqual([]);
    });

    it("chỉ cảnh báo khi chưa có toạ độ", () => {
        const data = makeData();
        data.pois[0].lat = null;
        data.pois[0].lon = null;
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("NULL_VALUE");
    });

    it("báo lỗi khi chỉ có lat mà thiếu lon", () => {
        const data = makeData();
        data.pois[0].lon = null;
        expect(codes(run(data).errors)).toContain("BAD_COORD");
    });
});

describe("validateData: giá (BR-11.3)", () => {
    it.each([0, -5000, "120000", NaN])("báo lỗi khi price_vnd = %s", (value) => {
        const data = makeData();
        data.pois[0].price_vnd = value;
        expect(codes(run(data).errors)).toContain("BAD_PRICE");
    });

    it("chỉ cảnh báo khi chưa có giá", () => {
        const data = makeData();
        data.pois[0].price_vnd = null;
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("NULL_VALUE");
    });

    it("báo lỗi khi popularity ngoài khoảng 0 đến 1", () => {
        const data = makeData();
        data.pois[0].popularity = 1.5;
        expect(codes(run(data).errors)).toContain("BAD_POPULARITY");
    });
});

describe("validateData: POI trùng (BR-11.3)", () => {
    it("báo lỗi khi cùng tên (khác dấu, khác hoa thường) và cách nhau dưới 100 m", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[0], id: "puppy_farm_2", name: "PUPPY FARM", lat: 11.9003 });
        expect(codes(run(data).errors)).toContain("DUPLICATE_POI");
    });

    it("không báo lỗi khi cùng tên nhưng cách xa nhau", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[0], id: "puppy_farm_2", lat: 12.5 });
        expect(codes(run(data).errors)).not.toContain("DUPLICATE_POI");
    });

    it("báo lỗi khi cùng tên và chưa có toạ độ để phân biệt", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[0], id: "puppy_farm_2", lat: null, lon: null });
        data.pois[0].lat = null;
        data.pois[0].lon = null;
        expect(codes(run(data).errors)).toContain("DUPLICATE_POI");
    });

    it("báo lỗi khi id POI bị trùng", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[1], name: "Quán khác" });
        expect(codes(run(data).errors)).toContain("DUPLICATE_ID");
    });
});

describe("validateData: tham chiếu giữa các file", () => {
    it("báo lỗi khi province_id của POI không tồn tại", () => {
        const data = makeData();
        data.pois[0].province_id = "khong_co";
        expect(codes(run(data).errors)).toContain("UNKNOWN_PROVINCE");
    });

    it("báo lỗi khi cạnh trỏ tới POI không có", () => {
        const data = makeData();
        data.edges[0].to = "ma_khong_co";
        expect(codes(run(data).errors)).toContain("UNKNOWN_POI");
    });

    it("báo lỗi khi context trỏ tới tỉnh không có hoặc tháng sai", () => {
        const data = makeData();
        data.context[0].province_id = "khong_co";
        data.context[0].month = 13;
        const found = codes(run(data).errors);
        expect(found).toContain("UNKNOWN_PROVINCE");
        expect(found).toContain("BAD_MONTH");
    });

    it("báo lỗi khi id ranh giới không khớp tỉnh", () => {
        const data = makeData();
        data.boundaries[0].features[0].properties.id = "lam-dong";
        const found = run(data).errors;
        expect(codes(found)).toContain("BOUNDARY_ID_MISMATCH");
        // Báo cả hai chiều: id lạ trong ranh giới, và tỉnh thiếu ranh giới.
        expect(found.filter((e) => e.code === "BOUNDARY_ID_MISMATCH")).toHaveLength(2);
    });

    it("báo lỗi khi id tỉnh dùng gạch ngang thay vì gạch dưới", () => {
        const data = makeData();
        data.provinces[0].id = "lam-dong";
        expect(codes(run(data).errors)).toContain("BAD_ID");
    });
});

describe("validateData: cạnh (edges)", () => {
    it("báo lỗi khi cạnh bị lặp cùng chiều", () => {
        const data = makeData();
        data.edges.push({ ...data.edges[0] });
        expect(codes(run(data).errors)).toContain("EDGE_DUPLICATE");
    });

    it("chỉ cảnh báo khi cạnh lưu hai chiều với số liệu giống nhau", () => {
        const data = makeData();
        data.edges.push({ from: "nam_nuong", to: "puppy_farm", minutes: 16, km: 7.4, cost_vnd: 0 });
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("EDGE_BOTH_DIRECTIONS");
    });

    it("báo lỗi khi hai chiều có số liệu khác nhau", () => {
        const data = makeData();
        data.edges.push({ from: "nam_nuong", to: "puppy_farm", minutes: 30, km: 7.4, cost_vnd: 0 });
        expect(codes(run(data).errors)).toContain("EDGE_CONFLICT");
    });

    it("báo lỗi khi cạnh nối POI với chính nó hoặc có số âm", () => {
        const data = makeData();
        data.edges.push({ from: "puppy_farm", to: "puppy_farm", minutes: -1, km: 1, cost_vnd: 0 });
        const found = codes(run(data).errors);
        expect(found).toContain("SELF_EDGE");
        expect(found).toContain("BAD_VALUE");
    });
});

describe("validateData: giờ mở cửa", () => {
    it("chấp nhận nhiều khoảng giờ, 'closed' và 24:00", () => {
        const data = makeData();
        data.pois[0].opening_hours.mon = "11:00-14:00,17:00-22:00";
        data.pois[0].opening_hours.tue = "closed";
        data.pois[0].opening_hours.wed = "00:00-24:00";
        expect(run(data).errors).toEqual([]);
    });

    it.each(["7h-17h", "17:00-07:00", "09:00-09:00", "25:00-26:00"])(
        "báo lỗi khi giờ là %s", (value) => {
            const data = makeData();
            data.pois[0].opening_hours.mon = value;
            expect(codes(run(data).errors)).toContain("BAD_HOURS");
        }
    );

    it("báo lỗi khi thiếu một ngày trong tuần", () => {
        const data = makeData();
        delete data.pois[0].opening_hours.sun;
        expect(codes(run(data).errors)).toContain("BAD_HOURS");
    });

    it("chỉ cảnh báo khi giờ còn null", () => {
        const data = makeData();
        data.pois[0].opening_hours.mon = null;
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("NULL_VALUE");
    });
});

describe("validateData: cấu trúc và schema", () => {
    it("báo lỗi khi POI thiếu hẳn một trường bắt buộc", () => {
        const data = makeData();
        delete data.pois[0].source;
        expect(codes(run(data).errors)).toContain("MISSING_FIELD");
    });

    it("báo lỗi khi type không hợp lệ", () => {
        const data = makeData();
        data.pois[0].type = "cinema";
        expect(codes(run(data).errors)).toContain("BAD_TYPE");
    });

    it("báo lỗi khi bbox sai thứ tự", () => {
        const data = makeData();
        data.provinces[0].bbox = [108.9, 12.8, 107.2, 10.4];
        expect(codes(run(data).errors)).toContain("BAD_BBOX");
    });

    it("báo lỗi khi map_color sai dạng", () => {
        const data = makeData();
        data.provinces[0].map_color = "xanh";
        expect(codes(run(data).errors)).toContain("BAD_COLOR");
    });

    it("báo lỗi khi điểm tham quan có visit_minutes short lớn hơn long", () => {
        const data = makeData();
        data.pois[0].visit_minutes = { short: 200, long: 100 };
        expect(codes(run(data).errors)).toContain("BAD_VISIT");
    });

    it("chỉ cảnh báo khi tên địa hình ngoài danh sách của schema", () => {
        const data = makeData();
        data.provinces[0].terrain_primary = "plains";
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("TERRAIN_UNKNOWN");
    });

    it("chỉ cảnh báo khi ảnh puzzle không tồn tại", () => {
        const result = run(makeData(), { fileExists: () => false });
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("IMAGE_MISSING");
    });
});

describe("validateData: dữ liệu cũ (BR 11.2)", () => {
    it("gắn cờ khi last_verified cũ hơn 12 tháng, không làm đỏ", () => {
        const data = makeData();
        data.pois[0].last_verified = "2025-01-01";
        const result = run(data);
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("STALE");
    });

    it("không gắn cờ khi vừa đủ trong 12 tháng", () => {
        const data = makeData();
        data.pois[0].last_verified = "2025-11-21";
        expect(codes(run(data).warnings)).not.toContain("STALE");
    });

    it("báo lỗi khi last_verified sai dạng ngày", () => {
        const data = makeData();
        data.pois[0].last_verified = "20/11/2026";
        expect(codes(run(data).errors)).toContain("BAD_DATE");
    });
});

describe("validateData: file thiếu và chế độ strict", () => {
    it("file thiếu chỉ là cảnh báo, các file còn lại vẫn được kiểm", () => {
        const data = makeData();
        data.edges = null;
        data.pois[0].price_vnd = -1;
        const result = run(data);
        expect(codes(result.warnings)).toContain("FILE_MISSING");
        expect(codes(result.errors)).toEqual(["BAD_PRICE"]);
    });

    it("strict biến cảnh báo thiếu dữ liệu thành lỗi", () => {
        const data = makeData();
        data.edges = null;
        data.pois[0].price_vnd = null;
        const result = run(data, { strict: true });
        expect(codes(result.errors)).toEqual(expect.arrayContaining(["FILE_MISSING", "NULL_VALUE"]));
    });

    it("strict không biến cảnh báo dữ liệu cũ thành lỗi", () => {
        const data = makeData();
        data.pois[0].last_verified = "2024-01-01";
        const result = run(data, { strict: true });
        expect(result.errors).toEqual([]);
        expect(codes(result.warnings)).toContain("STALE");
    });
});

describe("validateData: nhóm POI thiết yếu mỗi tỉnh (BR-11.1)", () => {
    const dropLodging = (data) => {
        data.pois = data.pois.filter((p) => p.type !== "lodging");
        return data;
    };

    it("tỉnh demo thiếu lodging là lỗi, ghi rõ thiếu bao nhiêu", () => {
        const result = run(dropLodging(makeData()));
        const issue = result.errors.find((e) => e.code === "ESSENTIAL_POI_MISSING");
        expect(issue.where).toBe("provinces (lam_dong)");
        expect(issue.message).toContain(`lodging 0/${ESSENTIAL_POIS.lodging}`);
    });

    it("tỉnh không demo thiếu chỉ là cảnh báo, strict thì thành lỗi", () => {
        const data = dropLodging(makeData());
        data.provinces[0].is_demo = false;
        expect(codes(run(data).errors)).not.toContain("ESSENTIAL_POI_MISSING");
        expect(codes(run(data).warnings)).toContain("ESSENTIAL_POI_MISSING");
        expect(codes(run(data, { strict: true }).errors)).toContain("ESSENTIAL_POI_MISSING");
    });

    it("đếm cả tổng số POI tối thiểu", () => {
        const data = makeData();
        data.pois = data.pois.filter((p) => p.id !== "filler_7");
        const issue = run(data).errors.find((e) => e.code === "ESSENTIAL_POI_MISSING");
        expect(issue.message).toContain(`total 9/${ESSENTIAL_POIS.total}`);
    });
});

describe("validateData: POI khác tên nhưng trùng toạ độ", () => {
    it("gắn cờ review khi hai POI khác tên cách nhau dưới 100 m, strict cũng không thành lỗi", () => {
        const data = makeData();
        // ~55 m về phía bắc puppy_farm
        data.pois.push({ ...data.pois[0], id: "nong_trai_cun", name: "Nông trại cún", lat: 11.9005 });
        const result = run(data, { strict: true });
        expect(codes(result.errors)).not.toContain("NEAR_DUPLICATE_POI");
        const issue = result.warnings.find((w) => w.code === "NEAR_DUPLICATE_POI");
        expect(issue.where).toBe("pois (puppy_farm, nong_trai_cun)");
    });

    it("không gắn cờ khi cách nhau hơn 100 m", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[0], id: "nong_trai_cun", name: "Nông trại cún", lat: 11.902 });
        expect(codes(run(data).warnings)).not.toContain("NEAR_DUPLICATE_POI");
    });

    it("cùng tên thì để DUPLICATE_POI báo, không báo trùng hai lần", () => {
        const data = makeData();
        data.pois.push({ ...data.pois[0], id: "puppy_farm_2", lat: 11.9003 });
        const result = run(data);
        expect(codes(result.errors)).toContain("DUPLICATE_POI");
        expect(codes(result.warnings)).not.toContain("NEAR_DUPLICATE_POI");
    });

    it("findClosePairs (lưới ô) ra đúng kết quả như so mọi cặp", () => {
        // 400 điểm ngẫu nhiên (có hạt giống cố định) trong một ô ~3 km, ở vĩ độ miền Bắc.
        let seed = 7;
        const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
        const points = Array.from({ length: 400 }, () => ({ lat: 21 + rand() * 0.03, lon: 105.8 + rand() * 0.03 }));
        const brute = [];
        for (let i = 0; i < points.length; i++) {
            for (let j = i + 1; j < points.length; j++) {
                const d = haversineMeters(points[i].lat, points[i].lon, points[j].lat, points[j].lon);
                if (d <= 100) brute.push(`${i}-${j}`);
            }
        }
        const grid = findClosePairs(points, 100).map(([i, j]) => `${i}-${j}`);
        expect(brute.length).toBeGreaterThan(0);
        expect(grid.sort()).toEqual(brute.sort());
    });
});

describe("validateData: POI nằm trong ranh giới tỉnh (polygon)", () => {
    // Tỉnh hình chữ L: khung bbox chứa cả góc trên-phải, nhưng polygon thì không.
    const L_SHAPE = [[[107.2, 10.48], [108.96, 10.48], [108.96, 11.5], [108.0, 11.5], [108.0, 12.81], [107.2, 12.81], [107.2, 10.48]]];

    it("pointInPolygon: trong, ngoài, và trong lỗ", () => {
        const square = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]];
        expect(pointInPolygon(1, 1, square)).toBe(true);
        expect(pointInPolygon(11, 1, square)).toBe(false);
        expect(pointInPolygon(5, 5, square)).toBe(false); // rơi vào lỗ
    });

    it("bỏ qua điểm ngoài polygon nhưng sát biên (biên đã làm đơn giản)", () => {
        const data = makeData();
        data.boundaries[0].features[0].geometry.coordinates = L_SHAPE;
        data.pois = data.pois.filter((p) => p.lon <= 108.0); // bỏ POI ở góc bị khoét
        data.pois.push({ ...fillerPois()[0], id: "sat_bien", name: "Sát biên", lat: 12.0, lon: 108.003 }); // ~330 m ngoài biên
        data.pois.push(...fillerPois().slice(0, 4).map((p, i) => ({ ...p, id: `bu_${i}`, name: `Bù ${i}`, lon: 107.5 + i * 0.01 })));
        const result = run(data);
        expect(codes(result.errors)).not.toContain("OUT_OF_PROVINCE");
        expect(codes(result.warnings)).not.toContain("OUTSIDE_BOUNDARY");
    });

    it("gắn cờ review khi điểm ở góc khung bbox nhưng ngoài mọi polygon (bbox không bắt được)", () => {
        const data = makeData();
        data.boundaries[0].features[0].geometry.coordinates = L_SHAPE;
        // puppy_farm (11.9, 108.4) nằm trong bbox nhưng ở phần bị khoét của chữ L
        const result = run(data);
        expect(codes(result.errors)).not.toContain("OUT_OF_BBOX");
        const issue = result.warnings.find((w) => w.code === "OUTSIDE_BOUNDARY" && w.where === "pois (puppy_farm)");
        expect(issue).toBeDefined();
    });

    it("báo lỗi khi điểm lọt hẳn vào polygon của tỉnh khác", () => {
        const data = makeData();
        data.boundaries[0].features[0].geometry.coordinates = L_SHAPE;
        data.provinces.push({ ...data.provinces[0], id: "tinh_ben", name: "Tỉnh bên", is_demo: false });
        data.boundaries[0].features.push({
            type: "Feature",
            properties: { id: "tinh_ben" },
            geometry: { type: "Polygon", coordinates: [[[108.0, 11.5], [108.96, 11.5], [108.96, 12.81], [108.0, 12.81], [108.0, 11.5]]] }
        });
        const issue = run(data).errors.find((e) => e.code === "OUT_OF_PROVINCE" && e.where === "pois (puppy_farm)");
        expect(issue.message).toContain("tinh_ben");
    });
});

describe("validateData: config/score.json", () => {
    const realConfig = () => JSON.parse(fs.readFileSync(new URL("../../config/score.json", import.meta.url), "utf8"));
    const allTagsPoi = (config) => ({
        ...fillerPois()[5],
        id: "mang_moi_tag",
        name: "Mang mọi tag",
        lat: 11.7,
        tags: [...new Set(["interestTags", "groupTags"].flatMap((s) => Object.values(config[s]).flat()))]
    });
    const withConfig = (mutate = () => {}) => {
        const data = makeData();
        const config = realConfig();
        data.pois.push(allTagsPoi(config));
        mutate(config, data);
        return { ...data, scoreConfig: config };
    };

    it("chấp nhận config thật khi mọi tag đều có POI mang", () => {
        const result = run(withConfig(), { fileExists: () => true });
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
    });

    it("báo lỗi khi tổng trọng số khác 1 (cùng luật app dùng lúc tải)", () => {
        const result = run(withConfig((c) => { c.weights.wi = 0.5; }));
        const issue = result.errors.find((e) => e.code === "SCORE_CONFIG_INVALID");
        expect(issue.message).toContain("sum to 1");
    });

    it("báo lỗi khi nhịp độ không tăng dần hoặc ngưỡng thời tiết ngược", () => {
        const result = run(withConfig((c) => {
            c.poisPerDay.relaxed = 9;
            c.weather.heatGoodC = 40;
        }));
        const messages = result.errors.filter((e) => e.code === "SCORE_CONFIG_INVALID").map((e) => e.message).join(" | ");
        expect(messages).toContain("poisPerDay");
        expect(messages).toContain("heatGoodC");
    });

    it("cảnh báo tag trong config mà không POI nào mang (điểm nhóm đó luôn bằng 0)", () => {
        const result = run(withConfig((c) => { c.groupTags.family.push("tag-go-sai"); }));
        const issue = result.warnings.find((w) => w.code === "SCORE_TAG_UNUSED");
        expect(issue.message).toContain("tag-go-sai");
    });

    it("báo lỗi khi lựa chọn trong bảng hỏi không có dòng trong config", () => {
        const data = withConfig((c) => { delete c.interestTags.wellness; });
        data.questionnaire = [{
            id: "Q5", step: 5, title: "Sở thích?", type: "multi_select", required: false, profile_field: "interests",
            options: [{ value: "nature", label: "Thiên nhiên" }, { value: "wellness", label: "Chăm sóc bản thân" }]
        }];
        const issue = run(data).errors.find((e) => e.code === "SCORE_CONFIG_INVALID");
        expect(issue.message).toContain("Q5: wellness");
    });
});

describe("hàm phụ", () => {
    it("normalizeName bỏ dấu, đổi đ, hạ chữ thường", () => {
        expect(normalizeName("  Đà   Lạt ")).toBe("da lat");
        expect(normalizeName("Nậm Nướng")).toBe("nam nuong");
    });

    it("haversineMeters ra khoảng cách hợp lý", () => {
        expect(haversineMeters(10, 106, 10, 106)).toBe(0);
        // 1 độ vĩ độ ≈ 111 km
        expect(haversineMeters(10, 106, 11, 106)).toBeGreaterThan(110000);
        expect(haversineMeters(10, 106, 11, 106)).toBeLessThan(112000);
    });

    it("formatReport gom theo loại và báo dữ liệu sạch", () => {
        expect(formatReport({ errors: [], warnings: [] })).toContain("hợp lệ");
        const text = formatReport({
            errors: [1, 2, 3, 4, 5].map((n) => ({ code: "BAD_PRICE", where: `pois[${n}]`, message: "x" })),
            warnings: []
        });
        expect(text).toContain("LỖI (5)");
        expect(text).toContain("và 2 chỗ nữa");
    });
});

describe("validateData: questionnaire.json", () => {
    function makeQuestion(overrides = {}) {
        return {
            id: "Q6",
            step: 6,
            title: "Nhịp độ chuyến đi?",
            type: "single_select",
            required: true,
            profile_field: "pace",
            default: "balanced",
            options: [
                { value: "relaxed", label: "Thong thả" },
                { value: "balanced", label: "Cân bằng" }
            ],
            ...overrides
        };
    }

    it("chấp nhận questionnaire hợp lệ", () => {
        const data = { ...makeData(), questionnaire: [makeQuestion()] };
        const result = run(data, { fileExists: () => true });
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
    });

    it("báo lỗi khi questionnaire sai type, thiếu options hoặc trùng id", () => {
        const data = {
            ...makeData(),
            questionnaire: [
                makeQuestion({ id: "Q1", type: "invalid_type", profile_field: "unknown_field" }),
                makeQuestion({ id: "Q1", type: "single_select", options: [] })
            ]
        };
        const result = run(data);
        expect(codes(result.errors)).toContain("BAD_TYPE");
        expect(codes(result.errors)).toContain("BAD_VALUE");
        expect(codes(result.errors)).toContain("DUPLICATE_ID");
    });
});

describe("dữ liệu thật trong data/", () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const read = (relative) => {
        const full = path.join(root, relative);
        return fs.existsSync(full) ? JSON.parse(fs.readFileSync(full, "utf8")) : null;
    };
    const realData = () => ({
        provinces: read("data/provinces.json"),
        pois: read("data/pois.json"),
        edges: read("data/edges.json"),
        context: read("data/context.json"),
        boundaries: read("data/boundaries.geojson"),
        questionnaire: read("data/questionnaire.json"),
        scoreConfig: read("config/score.json")
    });

    // Thiếu sót đã biết (13/12/2026), cần bổ sung dữ liệu chứ không phải sửa code.
    // Danh sách này là cái "chốt": thêm lỗi mới thì test đỏ; sửa xong một dòng thì test cũng đỏ,
    // nhắc xóa dòng đó đi. Nhờ vậy nó chỉ có thể ngắn lại.
    const KNOWN_GAPS = [
        "ESSENTIAL_POI_MISSING|provinces (lai_chau)", // 0/2 lodging
        "ESSENTIAL_POI_MISSING|provinces (phu_tho)", // 2/3 restaurant
        "ESSENTIAL_POI_MISSING|provinces (dong_nai)", // 1/3 restaurant
        "OUTSIDE_BOUNDARY|pois (vinh_ha_long)", // điểm giữa vịnh, ngoài đất liền là đúng
        "SCORE_TAG_UNUSED|config/score.json" // groupTags có tag chưa POI nào mang (solo, friends, family, children)
    ];

    it("không có lỗi ở chế độ thường", () => {
        const result = validateData(realData(), { today: new Date(), fileExists: (p) => fs.existsSync(path.join(root, p)) });
        expect(result.errors).toEqual([]);
    });

    it("ở chế độ strict chỉ còn đúng các thiếu sót đã biết", () => {
        const result = validateData(realData(), {
            today: new Date(),
            strict: true,
            fileExists: (p) => fs.existsSync(path.join(root, p))
        });
        const found = [...result.errors, ...result.warnings]
            .filter((x) => x.code !== "STALE") // phụ thuộc ngày chạy test
            .map((x) => `${x.code}|${x.where}`);
        expect([...new Set(found)].sort()).toEqual([...KNOWN_GAPS].sort());
    });
});
