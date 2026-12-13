// Dời toạ độ một (hoặc vài) POI và tính lại các cạnh nối với nó trong data/edges.json.
//
// Chạy:   node scripts/move-poi.js <poi_id> <lat> <lon> [<poi_id> <lat> <lon> ...] [--write]
// Ví dụ:  node scripts/move-poi.js hang_mua 20.2310 105.9378
//
// Mặc định chỉ IN RA bảng cũ -> mới, không ghi gì. Thêm --write mới ghi vào pois.json và edges.json.
// Chỉ đụng tới đúng dòng lat/lon của POI và đúng các cạnh nối với nó; phần còn lại giữ nguyên từng byte.
//
// Cách tính lại một cạnh (A, B) khi A dời chỗ:
//   km mới thì phải đi qua đường bộ, mà ở đây không có bản đồ đường, chỉ có đường chim bay (haversine).
//   Ta dùng "hệ số đường vòng" k = km đường bộ / km chim bay.
//   - A dời ít so với độ dài cạnh (<= 300 m, hoặc <= 15% quãng chim bay cũ): con đường gần như không đổi,
//     nên giữ k, tốc độ và giá/km của CHÍNH cạnh đó, chỉ co giãn theo tỉ lệ chim bay mới / chim bay cũ.
//     (Dời 1,7 km thì cạnh đi Hà Nội vẫn là con đường cũ; cạnh đi quán bên cạnh thì không.)
//   - A dời nhiều so với độ dài cạnh: đường cũ hết ý nghĩa, nên ước lượng lại như cách các cạnh
//     giai đoạn 4 được tạo: km = chim bay × k trung vị của tỉnh; phút = km × số phút/km trung vị của
//     các cạnh cùng tỉnh có độ dài na ná (chuyến ngắn trong phố chậm hơn chuyến dài trên quốc lộ);
//     tiền = km × giá taxi mỗi km.
// Kết quả là ước lượng; muốn số liệu đường bộ thật thì cần dịch vụ chỉ đường (OSRM, Google).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { haversineMeters } from "../src/VietNamTrip.Core/dataValidator.js";

const SMALL_MOVE_METERS = 300;
const SMALL_MOVE_SHARE = 0.15; // dời <= 15% quãng chim bay cũ thì coi là "ít" với cạnh đó
const MIN_TRUSTED_KM = 0.2; // cạnh quá ngắn thì tỉ lệ co giãn nhảy loạn, coi như dời xa
const TAXI_VND_PER_KM = 12000; // giá đa số cạnh trong edges.json đang dùng

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const poisPath = path.join(root, "data/pois.json");
const edgesPath = path.join(root, "data/edges.json");

const args = process.argv.slice(2);
const write = args.includes("--write");
const rest = args.filter((a) => a !== "--write");
if (rest.length === 0 || rest.length % 3 !== 0) {
    console.error("Cách dùng: node scripts/move-poi.js <poi_id> <lat> <lon> [...] [--write]");
    process.exit(1);
}
const moves = [];
for (let i = 0; i < rest.length; i += 3) {
    const lat = Number(rest[i + 1]);
    const lon = Number(rest[i + 2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        console.error(`Toạ độ của ${rest[i]} không phải số: ${rest[i + 1]}, ${rest[i + 2]}`);
        process.exit(1);
    }
    moves.push({ id: rest[i], lat, lon });
}

let poisText = fs.readFileSync(poisPath, "utf8");
let edgesText = fs.readFileSync(edgesPath, "utf8");
const pois = JSON.parse(poisText);
const edges = JSON.parse(edgesText);
const poiById = new Map(pois.map((p) => [p.id, p]));

const km = (a, b) => haversineMeters(a.lat, a.lon, b.lat, b.lon) / 1000;
const median = (xs) => {
    const s = [...xs].sort((x, y) => x - y);
    return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
};
const round1 = (x) => Math.max(0.1, Math.round(x * 10) / 10);

// Mô hình của một tỉnh, học từ chính các cạnh hiện có trong tỉnh đó (tính trước khi dời gì cả).
function provinceModel(provinceId) {
    const inside = edges.filter((e) => poiById.get(e.from)?.province_id === provinceId && e.km > 0);
    const ks = [];
    for (const e of inside) {
        const d = km(poiById.get(e.from), poiById.get(e.to));
        if (d >= MIN_TRUSTED_KM) ks.push(e.km / d);
    }
    // Số phút cho mỗi km, lấy trung vị trong các cạnh dài từ nửa tới gấp đôi quãng cần ước lượng.
    const minutesPerKm = (target) => {
        const near = inside.filter((e) => e.km >= target / 2 && e.km <= target * 2).map((e) => e.minutes / e.km);
        return near.length ? median(near) : median(inside.map((e) => e.minutes / e.km));
    };
    return { k: median(ks), minutesPerKm, edges: inside.length };
}

const models = new Map();
const changedEdges = new Map(); // edge object -> true
const report = [];

for (const move of moves) {
    const poi = poiById.get(move.id);
    if (!poi) {
        console.error(`Không có POI "${move.id}" trong pois.json.`);
        process.exit(1);
    }
    if (!models.has(poi.province_id)) models.set(poi.province_id, provinceModel(poi.province_id));
    const model = models.get(poi.province_id);

    const old = { lat: poi.lat, lon: poi.lon };
    const movedMeters = haversineMeters(old.lat, old.lon, move.lat, move.lon);
    console.log(`\n${move.id} (${poi.name}): (${old.lat}, ${old.lon}) -> (${move.lat}, ${move.lon}), dời ${Math.round(movedMeters)} m`);
    console.log(`  mô hình tỉnh ${poi.province_id}: k trung vị ${model.k.toFixed(2)}, học từ ${model.edges} cạnh trong tỉnh`);

    for (const e of edges) {
        if (e.from !== move.id && e.to !== move.id) continue;
        const other = poiById.get(e.from === move.id ? e.to : e.from);
        const before = { km: e.km, minutes: e.minutes, cost_vnd: e.cost_vnd };
        const dOld = km(old, other);
        const dNew = km(move, other);
        let method;
        const small = movedMeters <= SMALL_MOVE_METERS || movedMeters <= SMALL_MOVE_SHARE * dOld * 1000;
        if (small && dOld >= MIN_TRUSTED_KM && e.km > 0) {
            const scale = dNew / dOld;
            const rate = e.cost_vnd / e.km;
            e.km = round1(e.km * scale);
            e.minutes = Math.max(1, Math.round(e.minutes * scale));
            e.cost_vnd = Math.round(e.km * rate);
            method = `co giãn ×${scale.toFixed(3)}`;
        } else {
            e.km = round1(dNew * model.k);
            e.minutes = Math.max(1, Math.round(e.km * model.minutesPerKm(e.km)));
            e.cost_vnd = Math.round(e.km * TAXI_VND_PER_KM);
            method = "ước lượng lại";
        }
        changedEdges.set(e, true);
        report.push({ poi: move.id, other: other.id, dOld, dNew, before, after: { km: e.km, minutes: e.minutes, cost_vnd: e.cost_vnd }, method });
    }
    poi.lat = move.lat;
    poi.lon = move.lon;

    for (const r of report.filter((x) => x.poi === move.id)) {
        console.log(
            `  ${r.other.padEnd(42)} chim bay ${r.dOld.toFixed(2)} -> ${r.dNew.toFixed(2)} km | ` +
            `${r.before.km} km ${r.before.minutes}' -> ${r.after.km} km ${r.after.minutes}' (${r.method})`
        );
    }
}

if (!write) {
    console.log(`\nChưa ghi gì (${changedEdges.size} cạnh sẽ đổi). Thêm --write để ghi.`);
    process.exit(0);
}

// Ghi tại chỗ: chỉ thay đúng con số cần thay, để git diff chỉ hiện những dòng thật sự đổi.
const replaceOnce = (text, regex, replacement, label) => {
    const matches = text.match(new RegExp(regex.source, "g")) ?? [];
    if (matches.length !== 1) throw new Error(`Không tìm thấy đúng 1 chỗ cho ${label} (thấy ${matches.length}).`);
    return text.replace(regex, replacement);
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const move of moves) {
    poisText = replaceOnce(
        poisText,
        new RegExp(`("id": "${esc(move.id)}",[^{}]*?"lat": )[-0-9.eE]+(,\\s*"lon": )[-0-9.eE]+`),
        `$1${move.lat}$2${move.lon}`,
        `toạ độ ${move.id}`
    );
}
for (const e of changedEdges.keys()) {
    edgesText = replaceOnce(
        edgesText,
        new RegExp(`("from": "${esc(e.from)}",\\s*"to": "${esc(e.to)}",\\s*"minutes": )[-0-9.eE]+(,\\s*"km": )[-0-9.eE]+(,\\s*"cost_vnd": )[-0-9.eE]+`),
        `$1${e.minutes}$2${e.km}$3${e.cost_vnd}`,
        `cạnh ${e.from} -> ${e.to}`
    );
}

// Kiểm lại: đọc chuỗi vừa sửa và so với dữ liệu trong bộ nhớ, lệch là dừng, không ghi.
const check = (text, expected, label) => {
    if (JSON.stringify(JSON.parse(text)) !== JSON.stringify(expected)) {
        throw new Error(`${label}: nội dung sau khi sửa không khớp, không ghi file.`);
    }
};
check(poisText, pois, "pois.json");
check(edgesText, edges, "edges.json");
fs.writeFileSync(poisPath, poisText);
fs.writeFileSync(edgesPath, edgesText);
console.log(`\nĐã ghi: ${moves.length} POI, ${changedEdges.size} cạnh.`);
