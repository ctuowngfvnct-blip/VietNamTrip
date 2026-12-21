
import {
    startGame,
    playMove
} from "../src/VietNamTrip.Core/game.js";

import {
    loadProgress,
    loadExploredProgress,
    getUnlockedProvinceIds
} from "../src/VietNamTrip.Core/progress.js";

const map = L.map("map").setView([16.0, 106.0], 6);

const MAU_MAC_DINH = "#24392e"; // tỉnh chưa mở: xanh thông tối, như chìm trong đêm
const MAU_VIEN = "#3d5a49";

let gameState = null;
let tinhDangChoi = null;
let danhSachTinh = [];
let lopBanDo = null;
let lopTheoId = new Map();


// Load province data and map boundaries
async function khoiTaoBanDo() {
    try {
        const [provinceResponse, boundaryResponse] = await Promise.all([
            fetch("/api/provinces"),
            fetch("../data/boundaries.geojson")
        ]);

        if (!provinceResponse.ok || !boundaryResponse.ok) {
            throw new Error("Không thể tải dữ liệu bản đồ.");
        }

        const allProvinces = await provinceResponse.json();
        const boundaryData = await boundaryResponse.json();

        // Only use the 5 demo provinces, preserving their order
        danhSachTinh = allProvinces.filter(p => p.is_demo);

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
                color: MAU_VIEN,
                weight: 1
            }),

            onEachFeature: (feature, layer) => {
                const id = feature.properties.id;
                const province = danhSachTinh.find(p => p.id === id);

                if (province) {
                    lopTheoId.set(id, layer);

                    L.marker(viTriTenTinh(feature), {
                        icon: L.divIcon({
                            className: "nhan-tinh",
                            html: province.name
                        }),
                        interactive: false
                    }).addTo(map);

                    layer.on("click", () => moGame(province));
                }
            }
        }).addTo(map);

        map.fitBounds(lopBanDo.getBounds());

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
    const unlocked = getUnlockedProvinceIds(
        danhSachTinh,
        completed
    );
    const explored = loadExploredProgress(danhSachTinh);

    for (const province of danhSachTinh) {
        const layer = lopTheoId.get(province.id);

        if (!layer) continue;

        if (unlocked.includes(province.id)) {
            layer.setStyle({
                fillColor: province.map_color || MAU_MAC_DINH,
                fillOpacity: 1,
                color: explored.includes(province.id)
                    ? "#e0ad4a"
                    : MAU_VIEN,
                weight: explored.includes(province.id) ? 2 : 1
            });
        } else {
            layer.setStyle({
                fillColor: MAU_MAC_DINH,
                fillOpacity: 1,
                color: MAU_VIEN,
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
