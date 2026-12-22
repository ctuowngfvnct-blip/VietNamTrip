
import {
    startGame,
    playMove
} from "../src/VietNamTrip.Core/game.js";

import {
    loadProgress,
    loadExploredProgress,
    getUnlockedProvinceIds
} from "../src/VietNamTrip.Core/progress.js";

import { taoHotspot } from "./hotspots.js";

// TẠM THỜI để test hotspot + wishlist: coi như cả 34 tỉnh đã mở khoá.
// Đổi thành false là quay lại luật game (giải ghép hình mới mở). Không ghi gì vào tiến độ đã lưu.
const MO_KHOA_TAT_CA = true;

const map = L.map("map").setView([16.0, 106.0], 6);

const MAU_MAC_DINH = "#bdbdbd";

let gameState = null;
let tinhDangChoi = null;
let danhSachTinh = [];
let tatCaTinh = [];
let hotspot = null;
let lopBanDo = null;
let lopTheoId = new Map();


// Load province data and map boundaries
async function khoiTaoBanDo() {
    try {
        const [provinceResponse, boundaryResponse, poiResponse] = await Promise.all([
            fetch("/api/provinces"),
            fetch("../data/boundaries.geojson"),
            fetch("/api/pois")
        ]);

        if (!provinceResponse.ok || !boundaryResponse.ok || !poiResponse.ok) {
            throw new Error("Không thể tải dữ liệu bản đồ.");
        }

        const allProvinces = await provinceResponse.json();
        const boundaryData = await boundaryResponse.json();

        // Only use the 5 demo provinces, preserving their order
        danhSachTinh = allProvinces.filter(p => p.is_demo);
        tatCaTinh = MO_KHOA_TAT_CA ? allProvinces : danhSachTinh;

        const features = Array.isArray(boundaryData)
            ? boundaryData.flatMap(fc => fc.features)
            : boundaryData.features;

        const demoIds = new Set(danhSachTinh.map(p => p.id));

        const demoFeatures = features.filter(
            feature => demoIds.has(feature.properties.id)
        );

        const featureById = new Map(
            demoFeatures.map(feature => [
                feature.properties.id,
                feature
            ])
        );

        lopBanDo = L.geoJSON(features, {
            style: feature => ({
                fillColor: MAU_MAC_DINH,
                fillOpacity: 1,
                color: "#ffffff",
                weight: 1
            }),

            onEachFeature: (feature, layer) => {
                const id = feature.properties.id;
                const province = tatCaTinh.find(p => p.id === id);

                if (province) {
                    lopTheoId.set(id, layer);

                    L.marker(viTriTenTinh(feature), {
                        icon: L.divIcon({
                            className: "nhan-tinh",
                            html: province.name
                        }),
                        interactive: false
                    }).addTo(map);

                    layer.on("click", () => bamTinh(province));
                }
            }
        }).addTo(map);

        map.fitBounds(lopBanDo.getBounds());

        hotspot = taoHotspot(map, {
            pois: await poiResponse.json(),
            tenTinh: new Map(allProvinces.map(p => [p.id, p.name]))
        });

        capNhatMauBanDo();

    } catch (error) {
        console.error("Lỗi khởi tạo bản đồ:", error);
        alert("Không thể tải bản đồ. Vui lòng kiểm tra dữ liệu.");
    }
}


// Find a suitable position for province labels
function viTriTenTinh(feature) {
    let vung = feature;

    if (feature.geometry.type === "MultiPolygon") {
        let lonNhat = null;
        let dienTichMax = 0;

        for (const toaDo of feature.geometry.coordinates) {
            const manh = turf.polygon(toaDo);
            const dienTich = turf.area(manh);

            if (dienTich > dienTichMax) {
                dienTichMax = dienTich;
                lonNhat = manh;
            }
        }

        vung = lonNhat;
    }

    const [lng, lat] = turf.pointOnFeature(vung).geometry.coordinates;
    return [lat, lng];
}


// Update province colors using map_color
function capNhatMauBanDo() {
    const completed = loadProgress(danhSachTinh);
    const unlocked = MO_KHOA_TAT_CA
        ? tatCaTinh.map(p => p.id)
        : getUnlockedProvinceIds(danhSachTinh, completed);
    const explored = loadExploredProgress(danhSachTinh);

    hotspot.hienTinh(unlocked);

    for (const province of tatCaTinh) {
        const layer = lopTheoId.get(province.id);

        if (!layer) continue;

        if (unlocked.includes(province.id)) {
            layer.setStyle({
                fillColor: province.map_color || MAU_MAC_DINH,
                fillOpacity: 1,
                color: explored.includes(province.id)
                    ? "#333333"
                    : "#ffffff",
                weight: explored.includes(province.id) ? 2 : 1
            });
        } else {
            layer.setStyle({
                fillColor: MAU_MAC_DINH,
                fillOpacity: 1,
                color: "#ffffff",
                weight: 1
            });
        }
    }
}


// Get unlocked provinces
function getUnlockedIds(completed) {
    const unlocked = [];

    if (danhSachTinh.length === 0) return unlocked;

    unlocked.push(danhSachTinh[0].id);

    for (let i = 1; i < danhSachTinh.length; i++) {
        if (completed.includes(danhSachTinh[i - 1].id)) {
            unlocked.push(danhSachTinh[i].id);
        } else {
            break;
        }
    }

    return unlocked;
}


// Tỉnh đã xong (hoặc đang mở hết để test): bay vào xem hotspot. Chưa xong: chơi ghép hình.
function bamTinh(province) {
    if (MO_KHOA_TAT_CA || loadProgress(danhSachTinh).includes(province.id)) {
        hotspot.bayDenTinh(province.id);
    } else {
        moGame(province);
    }
}


// Start puzzle for an unlocked province
function moGame(province) {
    const id = province.id;

    gameState = startGame(
        danhSachTinh,
        id,
        seedNgauNhien()
    );

    if (!gameState) {
        alert("Tỉnh này chưa được mở khóa. Hãy hoàn thành puzzle tỉnh trước đó nhé!");
        return;
    }

    tinhDangChoi = {
        id,
        province,
        layer: lopTheoId.get(id),
        anh: `../${province.puzzle_image}`
    };

    capNhatMauBanDo();

    document.getElementById("tieu-de").textContent = province.name;

    veManhGhep();

    document.getElementById("cua-so").classList.remove("an");
}


// Generate a random puzzle seed
function seedNgauNhien() {
    return Math.floor(Math.random() * 2147483645) + 1;
}


// Close puzzle modal
document.getElementById("nut-dong").onclick = () => {
    document.getElementById("cua-so").classList.add("an");
};


// Draw puzzle tiles
function veManhGhep() {
    const khu = document.getElementById("khu-ghep");
    khu.innerHTML = "";

    gameState.puzzle.forEach((giaTri, viTri) => {
        const o = document.createElement("div");
        o.className = "manh";

        if (giaTri === 0) {
            o.classList.add("trong");
        } else {
            const hang = Math.floor((giaTri - 1) / 3);
            const cot = (giaTri - 1) % 3;

            o.style.backgroundImage = `url("${tinhDangChoi.anh}")`;
            o.style.backgroundPosition =
                `${cot * 50}% ${hang * 50}%`;
        }

        o.onclick = () => bamManh(viTri);
        khu.appendChild(o);
    });
}


// Handle tile movement
function bamManh(viTri) {
    if (!gameState || gameState.isSolved) return;

    gameState = playMove(gameState, viTri);

    veManhGhep();

    if (gameState.isSolved) {
        capNhatMauBanDo();

        setTimeout(() => {
            alert(
                `Chúc mừng! Bạn đã hoàn thành ${tinhDangChoi.province.name}!`
            );

            document.getElementById("cua-so").classList.add("an");
        }, 300);
    }
}


// Initialize the map
khoiTaoBanDo();
