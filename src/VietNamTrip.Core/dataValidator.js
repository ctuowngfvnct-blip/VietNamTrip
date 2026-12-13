// Kiểm tra dữ liệu theo docs/schema.md và BR-11.3.
// Hàm thuần: nhận dữ liệu đã đọc sẵn, trả về danh sách lỗi và cảnh báo.
// Không đọc file, không gọi mạng, để test được dễ.

import { validateScoreConfig } from "./scoreConfig.js";

const POI_TYPES = [
    "attraction", "restaurant", "lodging", "hospital",
    "pharmacy", "transport_hub", "shop", "experience"
];
const TERRAINS = ["forest", "coast", "island", "delta", "mountain", "urban", "karst"];
const DIFFICULTIES = ["easy", "moderate", "hard"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const QUESTIONNAIRE_TYPES = [
    "trip_dates", "number", "province_select", "group_count", "multi_select", "single_select"
];
const PROFILE_FIELDS = [
    "days", "startDate", "budgetVnd", "provinceIds", "groupTypes", "headcount", "interests", "pace"
];
const QUESTIONNAIRE_REQUIRED = ["id", "step", "title", "type", "required", "profile_field"];

const PROVINCE_REQUIRED = [
    "id", "name", "terrain_primary", "map_color", "center", "bbox",
    "puzzle_image", "is_demo", "source", "last_verified"
];
const POI_REQUIRED = [
    "id", "name", "province_id", "type", "lat", "lon",
    "opening_hours", "price_vnd", "tags", "source", "last_verified"
];

const ID_PATTERN = /^[a-z0-9_]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RANGES_PATTERN = /^\d{2}:\d{2}-\d{2}:\d{2}(,\d{2}:\d{2}-\d{2}:\d{2})*$/;

const DUPLICATE_POI_METERS = 100;
const STALE_DAYS = 365;

// BR-11.1: mỗi tỉnh cần tối thiểu bấy nhiêu POI mỗi nhóm để chạy hết luồng lập kế hoạch.
// Tỉnh demo (is_demo) thiếu là lỗi; tỉnh khác thiếu là cảnh báo soft (strict thành lỗi).
export const ESSENTIAL_POIS = { total: 10, lodging: 2, restaurant: 3, hospital: 1 };

// Ranh giới trong boundaries.geojson đã được làm đơn giản (bớt đỉnh), nên đường biên
// lệch thật vài trăm mét. Điểm nằm ngoài polygon nhưng cách biên không quá mức này thì bỏ qua.
export const POLYGON_TOLERANCE_METERS = 500;

// ---------- hàm phụ ----------

export function normalizeName(text) {
    return String(text)
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isStr = (v) => typeof v === "string" && v.trim() !== "";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function parseDate(text) {
    if (!DATE_PATTERN.test(text)) return null;
    const d = new Date(`${text}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
}

function toMinutes(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
}

// ---------- hình học: điểm trong đa giác (ray casting) ----------

// Bắn một tia từ điểm sang phải (hướng đông) và đếm số lần tia cắt cạnh của vòng.
// Lẻ = ở trong, chẵn = ở ngoài. Mỗi vòng tốn O(số đỉnh).
// ring: mảng [lon, lat] theo chuẩn GeoJSON (kinh độ trước).
export function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        // Cạnh (j, i) có vắt qua đường ngang y = lat không? Nếu có, giao điểm nằm bên phải điểm không?
        const crosses = (yi > lat) !== (yj > lat);
        if (crosses && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

// Polygon GeoJSON = [vòng ngoài, lỗ 1, lỗ 2, ...]. Trong vòng ngoài và không rơi vào lỗ nào.
export function pointInPolygon(lon, lat, polygon) {
    if (!Array.isArray(polygon) || polygon.length === 0) return false;
    if (!pointInRing(lon, lat, polygon[0])) return false;
    for (let h = 1; h < polygon.length; h++) {
        if (pointInRing(lon, lat, polygon[h])) return false;
    }
    return true;
}

// Gói geometry (Polygon hoặc MultiPolygon) thành danh sách mảnh, mỗi mảnh kèm khung bao
// để loại nhanh: điểm ngoài khung thì khỏi chạy ray casting.
function toShape(geometry) {
    const polygons =
        geometry?.type === "Polygon" ? [geometry.coordinates]
            : geometry?.type === "MultiPolygon" ? geometry.coordinates
                : [];
    return polygons
        .filter((poly) => Array.isArray(poly?.[0]) && poly[0].length >= 3)
        .map((poly) => {
            let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
            for (const [x, y] of poly[0]) {
                if (x < minLon) minLon = x;
                if (x > maxLon) maxLon = x;
                if (y < minLat) minLat = y;
                if (y > maxLat) maxLat = y;
            }
            return { poly, minLon, minLat, maxLon, maxLat };
        });
}

function shapeContains(shape, lon, lat) {
    return shape.some((part) =>
        lon >= part.minLon && lon <= part.maxLon && lat >= part.minLat && lat <= part.maxLat &&
        pointInPolygon(lon, lat, part.poly));
}

// Khoảng cách (mét) từ điểm tới đường biên gần nhất. Ở quy mô vài km, coi mặt đất là phẳng
// (nhân kinh độ với cos vĩ độ) là đủ chính xác. Chỉ gọi cho điểm đã nằm ngoài, nên ít khi chạy.
function metersToShapeEdge(shape, lon, lat) {
    const kx = Math.cos((lat * Math.PI) / 180) * 111320;
    const ky = 110540;
    const px = lon * kx;
    const py = lat * ky;
    let best = Infinity;
    for (const { poly } of shape) {
        for (const ring of poly) {
            for (let i = 1; i < ring.length; i++) {
                const ax = ring[i - 1][0] * kx, ay = ring[i - 1][1] * ky;
                const dx = ring[i][0] * kx - ax, dy = ring[i][1] * ky - ay;
                const len2 = dx * dx + dy * dy;
                const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
                const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
                if (d < best) best = d;
            }
        }
    }
    return best;
}

// ---------- lưới ô vuông: tìm cặp điểm gần nhau trong O(n) ----------

// So mọi cặp là O(n²): 1.000 POI thì ~500.000 phép tính, 100.000 POI thì 5 tỉ.
// Thay vào đó chia bản đồ thành ô cạnh >= `meters`. Hai điểm cách nhau <= meters
// chắc chắn nằm cùng ô hoặc ô kề, nên mỗi điểm chỉ cần nhìn 9 ô quanh nó.
// Mỗi ô chỉ có vài điểm, nên tổng chi phí ~ O(n) (cộng số cặp tìm được).
export function findClosePairs(points, meters) {
    const cellLat = meters / 110540;
    // Ô theo kinh độ phải rộng >= meters ở mọi vĩ độ đang có. Kinh độ co lại theo cos(vĩ độ),
    // nên lấy cos ở vĩ độ xa xích đạo nhất để ô không bao giờ hẹp hơn meters.
    const maxAbsLat = points.reduce((m, p) => Math.max(m, Math.abs(p.lat)), 0);
    const cellLon = meters / (111320 * Math.max(Math.cos((maxAbsLat * Math.PI) / 180), 0.01));
    const cellOf = (p) => [Math.floor(p.lat / cellLat), Math.floor(p.lon / cellLon)];

    const grid = new Map();
    points.forEach((p, index) => {
        const [r, c] = cellOf(p);
        const key = `${r},${c}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(index);
    });

    const pairs = [];
    points.forEach((p, i) => {
        const [r, c] = cellOf(p);
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                for (const j of grid.get(`${r + dr},${c + dc}`) ?? []) {
                    if (j <= i) continue; // mỗi cặp chỉ xét một lần
                    const q = points[j];
                    const d = haversineMeters(p.lat, p.lon, q.lat, q.lon);
                    if (d <= meters) pairs.push([i, j, d]);
                }
            }
        }
    });
    return pairs;
}

// ---------- hàm chính ----------

/**
 * @param {{provinces, pois, edges, context, boundaries, questionnaire?, scoreConfig?}} data
 *        (mỗi phần có thể là null nếu file chưa có; questionnaire và scoreConfig không truyền thì bỏ qua)
 * @param {{today?: Date, fileExists?: (path:string)=>boolean, strict?: boolean}} options
 * @returns {{errors: Issue[], warnings: Issue[]}}
 *
 * Lỗi (error): làm CI đỏ.
 * Cảnh báo "soft": thiếu dữ liệu hoặc lệch chuẩn; chế độ strict biến thành lỗi.
 * Cảnh báo "stale": dữ liệu cũ hơn 12 tháng (BR 11.2); chỉ gắn cờ, không bao giờ thành lỗi.
 * Cảnh báo "review": máy nghi nhưng chỉ người mới phán được (hai POI khác tên đứng sát nhau,
 *   điểm ngoài biển); cũng không bao giờ thành lỗi.
 */
export function validateData(data, options = {}) {
    const today = options.today ?? new Date();
    const issues = [];

    const error = (code, where, message) =>
        issues.push({ level: "error", code, where, message });
    const soft = (code, where, message) =>
        issues.push({ level: "warning", soft: true, code, where, message });
    const stale = (where, message) =>
        issues.push({ level: "warning", soft: false, code: "STALE", where, message });
    const review = (code, where, message) =>
        issues.push({ level: "warning", soft: false, code, where, message });

    const provinces = data.provinces ?? null;
    const pois = data.pois ?? null;
    const edges = data.edges ?? null;
    const context = data.context ?? null;
    const boundaries = data.boundaries ?? null;

    for (const [name, value] of Object.entries({ provinces, pois, edges, context, boundaries })) {
        if (value === null) {
            soft("FILE_MISSING", name, `Chưa có dữ liệu "${name}" nên bỏ qua phần kiểm tra này.`);
        } else if (name !== "boundaries" && !Array.isArray(value)) {
            error("NOT_ARRAY", name, `"${name}" phải là một mảng.`);
        }
    }

    const provinceById = new Map();
    const poiById = new Map();

    // Kiểm tra ngày xác minh, dùng chung cho tỉnh và POI.
    const checkVerified = (where, value) => {
        if (value === null) {
            soft("NULL_VALUE", where, "last_verified chưa điền.");
            return;
        }
        const date = typeof value === "string" ? parseDate(value) : null;
        if (!date) {
            error("BAD_DATE", where, `last_verified "${value}" không đúng dạng YYYY-MM-DD.`);
            return;
        }
        const ageDays = (today.getTime() - date.getTime()) / 86400000;
        if (ageDays > STALE_DAYS) {
            stale(where, `Dữ liệu xác minh từ ${value}, cũ hơn 12 tháng, cần kiểm lại.`);
        }
    };

    // ---------- provinces ----------
    if (Array.isArray(provinces)) {
        provinces.forEach((p, i) => {
            const where = `provinces[${i}]${isStr(p?.id) ? ` (${p.id})` : ""}`;
            if (!isObj(p)) {
                error("NOT_OBJECT", where, "Phần tử phải là object.");
                return;
            }
            for (const field of PROVINCE_REQUIRED) {
                if (!(field in p)) error("MISSING_FIELD", where, `Thiếu trường bắt buộc "${field}".`);
            }
            if (!isStr(p.id) || !ID_PATTERN.test(p.id)) {
                error("BAD_ID", where, `id "${p.id}" phải là chữ thường không dấu, nối bằng gạch dưới.`);
            } else if (provinceById.has(p.id)) {
                error("DUPLICATE_ID", where, `id tỉnh "${p.id}" bị trùng.`);
            } else {
                provinceById.set(p.id, p);
            }
            if ("name" in p && !isStr(p.name)) error("BAD_VALUE", where, "name phải là chuỗi không rỗng.");

            for (const field of ["terrain_primary", "terrain_secondary"]) {
                const v = p[field];
                if (v != null && !TERRAINS.includes(v)) {
                    soft("TERRAIN_UNKNOWN", where,
                        `${field} "${v}" không nằm trong danh sách của schema (${TERRAINS.join(", ")}).`);
                }
            }
            if ("map_color" in p && !(typeof p.map_color === "string" && /^#[0-9a-fA-F]{6}$/.test(p.map_color))) {
                error("BAD_COLOR", where, `map_color "${p.map_color}" phải có dạng #RRGGBB.`);
            }
            if ("center" in p) {
                const ok = Array.isArray(p.center) && p.center.length === 2 && p.center.every(isNum);
                if (!ok) error("BAD_VALUE", where, "center phải là [vĩ độ, kinh độ].");
            }
            if ("bbox" in p) {
                const b = p.bbox;
                const ok =
                    Array.isArray(b) && b.length === 4 && b.every(isNum) && b[0] < b[2] && b[1] < b[3];
                if (!ok) error("BAD_BBOX", where, "bbox phải là [minLon, minLat, maxLon, maxLat] với min nhỏ hơn max.");
            }
            if ("is_demo" in p && typeof p.is_demo !== "boolean") {
                error("BAD_VALUE", where, "is_demo phải là true hoặc false.");
            }
            if (isStr(p.puzzle_image) && options.fileExists && !options.fileExists(p.puzzle_image)) {
                soft("IMAGE_MISSING", where, `Không thấy ảnh puzzle "${p.puzzle_image}".`);
            }
            if ("source" in p && !isStr(p.source)) soft("NULL_VALUE", where, "source chưa điền.");
            if ("last_verified" in p) checkVerified(where, p.last_verified);
        });
    }

    // ---------- pois ----------
    if (Array.isArray(pois)) {
        pois.forEach((p, i) => {
            const where = `pois[${i}]${isStr(p?.id) ? ` (${p.id})` : ""}`;
            if (!isObj(p)) {
                error("NOT_OBJECT", where, "Phần tử phải là object.");
                return;
            }
            for (const field of POI_REQUIRED) {
                if (!(field in p)) error("MISSING_FIELD", where, `Thiếu trường bắt buộc "${field}".`);
            }
            if (!isStr(p.id)) {
                error("BAD_ID", where, "id phải là chuỗi không rỗng.");
            } else if (poiById.has(p.id)) {
                error("DUPLICATE_ID", where, `id POI "${p.id}" bị trùng.`);
            } else {
                poiById.set(p.id, p);
            }
            if ("name" in p && !isStr(p.name)) error("BAD_VALUE", where, "name phải là chuỗi không rỗng.");

            const province = provinceById.get(p.province_id);
            if ("province_id" in p) {
                if (Array.isArray(provinces) && !province) {
                    error("UNKNOWN_PROVINCE", where, `province_id "${p.province_id}" không có trong provinces.json.`);
                }
            }
            if ("type" in p && !POI_TYPES.includes(p.type)) {
                error("BAD_TYPE", where, `type "${p.type}" không hợp lệ (${POI_TYPES.join(", ")}).`);
            }
            if ("tags" in p && !(Array.isArray(p.tags) && p.tags.every((t) => typeof t === "string"))) {
                error("BAD_VALUE", where, "tags phải là mảng chuỗi.");
            }

            // Toạ độ: BR-11.3, phải nằm trong khung của tỉnh.
            if ("lat" in p && "lon" in p) {
                if (p.lat === null && p.lon === null) {
                    soft("NULL_VALUE", where, "Chưa có toạ độ (lat, lon).");
                } else if (!isNum(p.lat) || !isNum(p.lon)) {
                    error("BAD_COORD", where, "lat và lon phải cùng là số (hoặc cùng để null).");
                } else if (province && Array.isArray(province.bbox) && province.bbox.length === 4) {
                    const [minLon, minLat, maxLon, maxLat] = province.bbox;
                    const inside = p.lon >= minLon && p.lon <= maxLon && p.lat >= minLat && p.lat <= maxLat;
                    if (!inside) {
                        error("OUT_OF_BBOX", where,
                            `Toạ độ (${p.lat}, ${p.lon}) nằm ngoài khung của tỉnh ${p.province_id}.`);
                    }
                }
            }

            // Giá: BR-11.3, số dương.
            if ("price_vnd" in p) {
                if (p.price_vnd === null) soft("NULL_VALUE", where, "Chưa có giá (price_vnd).");
                else if (!isNum(p.price_vnd) || p.price_vnd <= 0) {
                    error("BAD_PRICE", where, `price_vnd "${p.price_vnd}" phải là số dương (VND).`);
                }
            }

            if (p.popularity != null && !(isNum(p.popularity) && p.popularity >= 0 && p.popularity <= 1)) {
                error("BAD_POPULARITY", where, `popularity "${p.popularity}" phải nằm trong khoảng 0 đến 1.`);
            }

            // Giờ mở cửa: BR-11.3, phải nhất quán.
            if ("opening_hours" in p) {
                if (p.opening_hours === null) {
                    soft("NULL_VALUE", where, "Chưa có giờ mở cửa.");
                } else if (!isObj(p.opening_hours)) {
                    error("BAD_HOURS", where, "opening_hours phải là object theo thứ (mon..sun).");
                } else {
                    let anyNull = false;
                    for (const day of DAYS) {
                        const v = p.opening_hours[day];
                        if (v === undefined) {
                            error("BAD_HOURS", where, `opening_hours thiếu ngày "${day}".`);
                        } else if (v === null) {
                            anyNull = true;
                        } else if (v !== "closed") {
                            if (typeof v !== "string" || !TIME_RANGES_PATTERN.test(v)) {
                                error("BAD_HOURS", where, `Giờ ${day} "${v}" sai dạng (ví dụ 07:00-17:00).`);
                            } else {
                                for (const range of v.split(",")) {
                                    const [from, to] = range.split("-");
                                    const f = toMinutes(from);
                                    const t = toMinutes(to);
                                    if (f >= t || t > 24 * 60 || f < 0) {
                                        error("BAD_HOURS", where, `Giờ ${day} "${range}" có giờ đóng không sau giờ mở.`);
                                    }
                                }
                            }
                        }
                    }
                    if (anyNull) soft("NULL_VALUE", where, "Giờ mở cửa còn ô chưa điền.");
                }
            }

            if (p.type === "attraction") {
                const vm = p.visit_minutes;
                if (vm == null) {
                    soft("NULL_VALUE", where, "Điểm tham quan chưa có visit_minutes.");
                } else if (!(isObj(vm) && isNum(vm.short) && isNum(vm.long) && vm.short > 0 && vm.short <= vm.long)) {
                    error("BAD_VISIT", where, "visit_minutes phải có short và long là số dương, short không lớn hơn long.");
                }
                if (p.difficulty == null) soft("NULL_VALUE", where, "Điểm tham quan chưa có difficulty.");
            }
            if (p.difficulty != null && !DIFFICULTIES.includes(p.difficulty)) {
                error("BAD_VALUE", where, `difficulty "${p.difficulty}" phải là easy, moderate hoặc hard.`);
            }

            if ("source" in p && !isStr(p.source)) soft("NULL_VALUE", where, "source chưa điền.");
            if ("last_verified" in p) checkVerified(where, p.last_verified);
        });

        // POI trùng: cùng tên (bỏ dấu) trong cùng tỉnh, và gần nhau hoặc chưa có toạ độ.
        const seen = new Map();
        for (const p of poiById.values()) {
            if (!isStr(p.name)) continue;
            const key = `${p.province_id}|${normalizeName(p.name)}`;
            if (!seen.has(key)) seen.set(key, []);
            seen.get(key).push(p);
        }
        for (const group of seen.values()) {
            for (let a = 0; a < group.length; a++) {
                for (let b = a + 1; b < group.length; b++) {
                    const x = group[a];
                    const y = group[b];
                    const hasCoords = isNum(x.lat) && isNum(x.lon) && isNum(y.lat) && isNum(y.lon);
                    const meters = hasCoords ? haversineMeters(x.lat, x.lon, y.lat, y.lon) : null;
                    if (meters === null || meters <= DUPLICATE_POI_METERS) {
                        error("DUPLICATE_POI", `pois (${x.id}, ${y.id})`,
                            `Hai POI trùng nhau: "${x.name}"${meters === null ? " (chưa có toạ độ để phân biệt)" : ` cách nhau ${Math.round(meters)} m`}.`);
                    }
                }
            }
        }

        // POI khác tên nhưng đứng sát nhau (<= 100 m): có thể là một nơi bị nhập hai lần dưới hai tên
        // (tên tiếng Anh và tiếng Việt), hoặc chỉ là hai quán cạnh nhau. Máy không phân biệt được,
        // nên chỉ gắn cờ "review". Dùng lưới ô vuông thay vì so mọi cặp (xem findClosePairs).
        const located = [...poiById.values()].filter((p) => isNum(p.lat) && isNum(p.lon) && isStr(p.name));
        for (const [a, b, meters] of findClosePairs(located, DUPLICATE_POI_METERS)) {
            const x = located[a];
            const y = located[b];
            if (x.province_id === y.province_id && normalizeName(x.name) === normalizeName(y.name)) continue; // DUPLICATE_POI đã báo
            review("NEAR_DUPLICATE_POI", `pois (${x.id}, ${y.id})`,
                `"${x.name}" (${x.type}) và "${y.name}" (${y.type}) khác tên nhưng cách nhau ${Math.round(meters)} m. ` +
                "Nếu là một nơi thì gộp lại; nếu là hai nơi thật thì kiểm lại toạ độ.");
        }

        // BR-11.1: mỗi tỉnh phải đủ nhóm POI thiết yếu, không thì bước Attach không gắn được
        // chỗ ngủ, bữa ăn hay bệnh viện gần nhất cho lịch trình.
        if (Array.isArray(provinces)) {
            const counts = new Map([...provinceById.keys()].map((id) => [id, { total: 0 }]));
            for (const p of poiById.values()) {
                const c = counts.get(p.province_id);
                if (!c) continue;
                c.total += 1;
                c[p.type] = (c[p.type] ?? 0) + 1;
            }
            for (const [id, c] of counts) {
                const missing = Object.entries(ESSENTIAL_POIS)
                    .filter(([group, need]) => (c[group] ?? 0) < need)
                    .map(([group, need]) => `${group} ${c[group] ?? 0}/${need}`);
                if (missing.length === 0) continue;
                const message = `Thiếu POI thiết yếu (BR-11.1): ${missing.join(", ")}.`;
                if (provinceById.get(id).is_demo === true) error("ESSENTIAL_POI_MISSING", `provinces (${id})`, message);
                else soft("ESSENTIAL_POI_MISSING", `provinces (${id})`, message);
            }
        }
    }

    // ---------- edges ----------
    if (Array.isArray(edges)) {
        const directed = new Map();
        edges.forEach((e, i) => {
            const where = `edges[${i}]`;
            if (!isObj(e)) {
                error("NOT_OBJECT", where, "Phần tử phải là object.");
                return;
            }
            for (const field of ["from", "to", "minutes", "km", "cost_vnd"]) {
                if (!(field in e)) error("MISSING_FIELD", where, `Thiếu trường "${field}".`);
            }
            if (Array.isArray(pois)) {
                for (const end of ["from", "to"]) {
                    if (e[end] !== undefined && !poiById.has(e[end])) {
                        error("UNKNOWN_POI", where, `"${end}" = "${e[end]}" không có trong pois.json.`);
                    }
                }
            }
            if (e.from !== undefined && e.from === e.to) {
                error("SELF_EDGE", where, `Cạnh nối "${e.from}" với chính nó.`);
            }
            for (const field of ["minutes", "km", "cost_vnd"]) {
                if (field in e && !(isNum(e[field]) && e[field] >= 0)) {
                    error("BAD_VALUE", where, `${field} "${e[field]}" phải là số không âm.`);
                }
            }
            const key = `${e.from}>${e.to}`;
            if (directed.has(key)) {
                error("EDGE_DUPLICATE", where, `Cạnh ${e.from} → ${e.to} bị lặp.`);
            } else {
                directed.set(key, e);
            }
        });

        const reported = new Set();
        for (const [key, e] of directed) {
            const reverse = directed.get(`${e.to}>${e.from}`);
            if (!reverse) continue;
            const pairKey = [e.from, e.to].sort().join("|");
            if (reported.has(pairKey)) continue;
            reported.add(pairKey);
            const same = reverse.minutes === e.minutes && reverse.km === e.km && reverse.cost_vnd === e.cost_vnd;
            if (!same) {
                error("EDGE_CONFLICT", `edges (${e.from}, ${e.to})`,
                    "Hai chiều của cùng một cạnh có số liệu khác nhau.");
            } else {
                soft("EDGE_BOTH_DIRECTIONS", `edges (${e.from}, ${e.to})`,
                    "Cạnh vô hướng đang lưu hai lần (schema yêu cầu lưu một lần).");
            }
        }
    }

    // ---------- context ----------
    if (Array.isArray(context)) {
        const seenContext = new Set();
        context.forEach((c, i) => {
            const where = `context[${i}]`;
            if (!isObj(c)) {
                error("NOT_OBJECT", where, "Phần tử phải là object.");
                return;
            }
            if (Array.isArray(provinces) && !provinceById.has(c.province_id)) {
                error("UNKNOWN_PROVINCE", where, `province_id "${c.province_id}" không có trong provinces.json.`);
            }
            if (!(Number.isInteger(c.month) && c.month >= 1 && c.month <= 12)) {
                error("BAD_MONTH", where, `month "${c.month}" phải là số nguyên từ 1 đến 12.`);
            }
            const key = `${c.province_id}|${c.month}`;
            if (seenContext.has(key)) error("DUPLICATE_ID", where, `Tỉnh ${c.province_id} tháng ${c.month} bị lặp.`);
            seenContext.add(key);
            if (c.avg_temp_c != null && !isNum(c.avg_temp_c)) error("BAD_VALUE", where, "avg_temp_c phải là số.");
            if (c.rain_mm != null && !(isNum(c.rain_mm) && c.rain_mm >= 0)) {
                error("BAD_VALUE", where, "rain_mm phải là số không âm.");
            }
            const empty = ["season", "storm_flood_risk", "crowd_level", "price_level"].filter((f) => c[f] == null);
            if (empty.length) soft("NULL_VALUE", where, `Chưa điền: ${empty.join(", ")}.`);
        });
    }

    // ---------- boundaries ----------
    if (boundaries !== null) {
        const collections = Array.isArray(boundaries) ? boundaries : [boundaries];
        const features = collections.flatMap((fc) => (isObj(fc) && Array.isArray(fc.features) ? fc.features : []));
        if (features.length === 0) {
            error("BAD_GEOJSON", "boundaries", "Không tìm thấy feature nào trong boundaries.geojson.");
        }
        const featureIds = new Set();
        features.forEach((f, i) => {
            const where = `boundaries[${i}]`;
            const id = f?.properties?.id;
            if (!isStr(id)) {
                error("BAD_GEOJSON", where, "Feature thiếu properties.id.");
                return;
            }
            if (featureIds.has(id)) error("DUPLICATE_ID", where, `properties.id "${id}" bị lặp.`);
            featureIds.add(id);
            const type = f?.geometry?.type;
            if (type !== "Polygon" && type !== "MultiPolygon") {
                error("BAD_GEOJSON", where, `geometry của "${id}" phải là Polygon hoặc MultiPolygon.`);
            }
            if (Array.isArray(provinces) && !provinceById.has(id)) {
                error("BOUNDARY_ID_MISMATCH", where, `properties.id "${id}" không khớp tỉnh nào trong provinces.json.`);
            }
        });
        if (Array.isArray(provinces)) {
            for (const id of provinceById.keys()) {
                if (!featureIds.has(id)) {
                    error("BOUNDARY_ID_MISMATCH", "boundaries", `Tỉnh "${id}" không có ranh giới trong boundaries.geojson.`);
                }
            }
        }
    }

    // ---------- POI nằm trong ranh giới tỉnh (BR-11.3) ----------
    // bbox chỉ là hình chữ nhật bao quanh tỉnh nên lọt nhiều điểm sai (góc khung thường là tỉnh bên cạnh).
    // Ở đây kiểm bằng polygon thật. Ngoài polygon nhưng sát biên thì bỏ qua (biên đã bị làm đơn giản).
    // Lọt hẳn vào polygon tỉnh khác là lỗi; không thuộc tỉnh nào (thường là ngoài biển) thì gắn cờ "review".
    if (boundaries !== null && Array.isArray(pois)) {
        const collections = Array.isArray(boundaries) ? boundaries : [boundaries];
        const shapes = new Map();
        for (const fc of collections) {
            for (const f of isObj(fc) && Array.isArray(fc.features) ? fc.features : []) {
                if (isStr(f?.properties?.id)) shapes.set(f.properties.id, toShape(f.geometry));
            }
        }
        for (const p of poiById.values()) {
            const shape = shapes.get(p.province_id);
            if (!shape || shape.length === 0 || !isNum(p.lat) || !isNum(p.lon)) continue;
            if (shapeContains(shape, p.lon, p.lat)) continue;
            const meters = metersToShapeEdge(shape, p.lon, p.lat);
            if (meters <= POLYGON_TOLERANCE_METERS) continue;
            const where = `pois (${p.id})`;
            const owner = [...shapes].find(([id, other]) => id !== p.province_id && shapeContains(other, p.lon, p.lat));
            if (owner) {
                error("OUT_OF_PROVINCE", where,
                    `Toạ độ (${p.lat}, ${p.lon}) nằm trong ranh giới tỉnh ${owner[0]}, không phải ${p.province_id} ` +
                    `(cách biên ${p.province_id} ${Math.round(meters)} m).`);
            } else {
                review("OUTSIDE_BOUNDARY", where,
                    `Toạ độ (${p.lat}, ${p.lon}) không thuộc tỉnh nào, cách biên ${p.province_id} ${Math.round(meters)} m ` +
                    "(thường là điểm trên biển, vịnh, đảo nhỏ). Kiểm lại nếu đây là điểm trên đất liền.");
            }
        }
    }

    // ---------- questionnaire ----------
    if ("questionnaire" in data && data.questionnaire !== undefined) {
        const questionnaire = data.questionnaire;
        if (questionnaire === null) {
            soft("FILE_MISSING", "questionnaire", 'Chưa có dữ liệu "questionnaire" nên bỏ qua phần kiểm tra này.');
        } else if (!Array.isArray(questionnaire)) {
            error("NOT_ARRAY", "questionnaire", '"questionnaire" phải là một mảng.');
        } else {
            const seenQuestions = new Set();
            questionnaire.forEach((q, i) => {
                const where = `questionnaire[${i}]${isStr(q?.id) ? ` (${q.id})` : ""}`;
                if (!isObj(q)) {
                    error("NOT_OBJECT", where, "Phần tử phải là object.");
                    return;
                }
                for (const field of QUESTIONNAIRE_REQUIRED) {
                    if (!(field in q)) error("MISSING_FIELD", where, `Thiếu trường bắt buộc "${field}".`);
                }
                if ("id" in q) {
                    if (!isStr(q.id)) {
                        error("BAD_ID", where, "id câu hỏi phải là chuỗi không rỗng.");
                    } else if (seenQuestions.has(q.id)) {
                        error("DUPLICATE_ID", where, `id câu hỏi "${q.id}" bị trùng.`);
                    } else {
                        seenQuestions.add(q.id);
                    }
                }
                if ("step" in q && !(Number.isInteger(q.step) && q.step >= 1)) {
                    error("BAD_VALUE", where, "step phải là số nguyên dương.");
                }
                if ("title" in q && !isStr(q.title)) {
                    error("BAD_VALUE", where, "title phải là chuỗi không rỗng.");
                }
                if ("type" in q && !QUESTIONNAIRE_TYPES.includes(q.type)) {
                    error("BAD_TYPE", where, `type "${q.type}" không hợp lệ (${QUESTIONNAIRE_TYPES.join(", ")}).`);
                }
                if ("required" in q && typeof q.required !== "boolean") {
                    error("BAD_VALUE", where, "required phải là true hoặc false.");
                }
                if ("profile_field" in q) {
                    const fields = Array.isArray(q.profile_field) ? q.profile_field : [q.profile_field];
                    const ok = fields.length > 0 && fields.every((f) => isStr(f) && PROFILE_FIELDS.includes(f));
                    if (!ok) {
                        error("BAD_VALUE", where, `profile_field phải thuộc danh sách: ${PROFILE_FIELDS.join(", ")}.`);
                    }
                }
                if (isNum(q.min) && isNum(q.max) && q.min > q.max) {
                    error("BAD_VALUE", where, "min không được lớn hơn max.");
                }
                if (["single_select", "multi_select", "group_count"].includes(q.type)) {
                    const optsOk =
                        Array.isArray(q.options) &&
                        q.options.length > 0 &&
                        q.options.every((o) => isObj(o) && isStr(o.value) && isStr(o.label));
                    if (!optsOk) {
                        error("BAD_VALUE", where, "options phải là mảng { value, label } không rỗng.");
                    }
                }
            });
        }
    }

    // ---------- config/score.json ----------
    // Lỗi cấu hình làm app không khởi động được (validateScoreConfig ném lỗi lúc tải),
    // nên bắt ở đây trước cho rõ. Thêm vài kiểm tra chéo với dữ liệu mà app không tự làm.
    if ("scoreConfig" in data && data.scoreConfig !== undefined) {
        const config = data.scoreConfig;
        if (config === null) {
            soft("FILE_MISSING", "scoreConfig", 'Chưa có "config/score.json" nên bỏ qua phần kiểm tra này.');
        } else {
            try {
                validateScoreConfig(config);
            } catch (err) {
                error("SCORE_CONFIG_INVALID", "config/score.json", err.message);
            }
            if (isObj(config)) checkScoreConfig(config);
        }
    }

    function checkScoreConfig(config) {
        const where = "config/score.json";
        const unit = (path, v) => {
            if (v !== undefined && !(isNum(v) && v >= 0 && v <= 1)) {
                error("SCORE_CONFIG_INVALID", where, `${path} = ${JSON.stringify(v)} phải là số trong khoảng 0 đến 1.`);
            }
        };
        const pace = config.poisPerDay ?? {};
        if (isNum(pace.relaxed) && isNum(pace.balanced) && isNum(pace.packed) &&
            !(pace.relaxed <= pace.balanced && pace.balanced <= pace.packed)) {
            error("SCORE_CONFIG_INVALID", where, "poisPerDay phải tăng dần: relaxed <= balanced <= packed.");
        }
        for (const [k, v] of Object.entries(isObj(config.neutral) ? config.neutral : {})) unit(`neutral.${k}`, v);
        if (isObj(config.stale)) {
            if (!(isNum(config.stale.months) && config.stale.months > 0)) {
                error("SCORE_CONFIG_INVALID", where, "stale.months phải là số dương.");
            }
            unit("stale.penalty", config.stale.penalty);
        }
        const w = isObj(config.weather) ? config.weather : {};
        if (isNum(w.rainGoodMm) && isNum(w.rainBadMm) && w.rainGoodMm >= w.rainBadMm) {
            error("SCORE_CONFIG_INVALID", where, "weather.rainGoodMm phải nhỏ hơn rainBadMm.");
        }
        if (isNum(w.heatGoodC) && isNum(w.heatBadC) && w.heatGoodC >= w.heatBadC) {
            error("SCORE_CONFIG_INVALID", where, "weather.heatGoodC phải nhỏ hơn heatBadC.");
        }
        unit("weather.rainMinFactor", w.rainMinFactor);
        unit("weather.heatMinFactor", w.heatMinFactor);
        for (const table of ["stormFactor", "crowdFactor"]) {
            for (const [k, v] of Object.entries(isObj(w[table]) ? w[table] : {})) unit(`weather.${table}.${k}`, v);
        }

        // Bảng tag: phải là mảng chuỗi. Tag mà không POI nào mang thì không bao giờ khớp,
        // điểm của nhóm đó lặng lẽ bằng 0 (thường do gõ sai, hoặc nhầm một trường thành tag).
        const poiTags = Array.isArray(pois) ? new Set([...poiById.values()].flatMap((p) => (Array.isArray(p.tags) ? p.tags : []))) : null;
        for (const section of ["interestTags", "groupTags"]) {
            for (const [key, tags] of Object.entries(isObj(config[section]) ? config[section] : {})) {
                if (!(Array.isArray(tags) && tags.every(isStr))) {
                    error("SCORE_CONFIG_INVALID", where, `${section}.${key} phải là mảng chuỗi.`);
                    continue;
                }
                const unused = poiTags ? tags.filter((t) => !poiTags.has(t)) : [];
                if (unused.length) {
                    soft("SCORE_TAG_UNUSED", where, `${section}.${key} có tag không POI nào mang: ${unused.join(", ")}.`);
                }
            }
        }
        for (const [key, types] of Object.entries(isObj(config.interestTypes) ? config.interestTypes : {})) {
            const bad = Array.isArray(types) ? types.filter((t) => !POI_TYPES.includes(t)) : [String(types)];
            if (bad.length) error("SCORE_CONFIG_INVALID", where, `interestTypes.${key} có type POI không tồn tại: ${bad.join(", ")}.`);
        }

        // Mỗi lựa chọn trong bảng hỏi phải có dòng tương ứng trong config, không thì người dùng
        // chọn mà điểm không đổi (Q5 sở thích, Q4 nhóm đi, Q6 nhịp độ).
        const questionnaire = Array.isArray(data.questionnaire) ? data.questionnaire : [];
        const needs = { interests: "interestTags", groupTypes: "groupTags", pace: "poisPerDay" };
        for (const q of questionnaire) {
            const fields = Array.isArray(q?.profile_field) ? q.profile_field : [q?.profile_field];
            for (const [field, section] of Object.entries(needs)) {
                if (!fields.includes(field) || !Array.isArray(q.options)) continue;
                const table = isObj(config[section]) ? config[section] : {};
                const missing = q.options.map((o) => o?.value).filter((v) => isStr(v) && !(v in table));
                if (missing.length) {
                    error("SCORE_CONFIG_INVALID", where,
                        `${section} thiếu lựa chọn của câu ${q.id}: ${missing.join(", ")}.`);
                }
            }
        }
    }

    // Chế độ strict: cảnh báo "soft" trở thành lỗi. Cảnh báo STALE thì không bao giờ.
    if (options.strict) {
        for (const issue of issues) {
            if (issue.level === "warning" && issue.soft) issue.level = "error";
        }
    }

    return {
        errors: issues.filter((x) => x.level === "error"),
        warnings: issues.filter((x) => x.level === "warning")
    };
}

// Gom các vấn đề cùng loại để báo cáo gọn.
export function formatReport(result, { verbose = false, perGroup = 3 } = {}) {
    const lines = [];
    const section = (title, list) => {
        if (list.length === 0) return;
        lines.push(`${title} (${list.length})`);
        const groups = new Map();
        for (const issue of list) {
            if (!groups.has(issue.code)) groups.set(issue.code, []);
            groups.get(issue.code).push(issue);
        }
        for (const [code, group] of groups) {
            lines.push(`  [${code}] ${group.length} chỗ`);
            const shown = verbose ? group : group.slice(0, perGroup);
            for (const issue of shown) lines.push(`    - ${issue.where}: ${issue.message}`);
            if (shown.length < group.length) {
                lines.push(`    ... và ${group.length - shown.length} chỗ nữa (thêm --verbose để xem hết)`);
            }
        }
    };
    section("LỖI", result.errors);
    section("CẢNH BÁO", result.warnings);
    if (lines.length === 0) lines.push("Dữ liệu hợp lệ, không có cảnh báo.");
    return lines.join("\n");
}
