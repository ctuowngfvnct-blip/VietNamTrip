
import { loadProgress } from "../src/VietNamTrip.Core/progress.js";
import { playMove } from "../src/VietNamTrip.Core/game.js";
import { playableProvinces, quickSolve, resetProgress, startProvince } from "./provinceGame.js";
import { taoHotspot } from "./hotspots.js";

// Nút giải nhanh để nhóm test. Đổi thành false trước khi nộp bài là nút biến mất.
const HIEN_NUT_GIAI_NHANH = true;

// Mỗi lần mở hoặc tải lại trang là chơi lại từ đầu: 34 tỉnh đều xám. Danh sách Wishlist vẫn giữ.
resetProgress();

const map = L.map("map").setView([16.0, 106.0], 6);

const MAU_MAC_DINH = "#DED6C5";

let gameState = null;
let tinhDangChoi = null;
let tatCaTinh = [];
let hotspot = null;
let lopBanDo = null;
let lopTheoId = new Map();
let tinhDangHover = null;

function traLaiMauTinh(province) {
    if (!province) return;
    const xong = loadProgress(tatCaTinh).includes(province.id);
    lopTheoId.get(province.id)?.setStyle({
        fillColor: (xong && province.map_color) || MAU_MAC_DINH,
        fillOpacity: 1,
        color: xong ? "#2F3A31" : "#FCFAF5",
        weight: xong ? 1.5 : 1
    });
}

function boHoverHienTai() {
    if (!tinhDangHover) return;
    const cu = tinhDangHover;
    tinhDangHover = null;
    traLaiMauTinh(cu);
}


// Load province data and map boundaries
async function khoiTaoBanDo() {
    try {
        const [provinceResponse, boundaryResponse, poiResponse] = await Promise.all([
            fetch("/api/provinces"),
            fetch("../data/boundaries.geojson"),
            fetch("/api/pois")
        ]);

        if (!provinceResponse.ok || !boundaryResponse.ok || !poiResponse.ok) {
            throw new Error("Could not load the map data.");
        }

        const allProvinces = await provinceResponse.json();
        const boundaryData = await boundaryResponse.json();

        tatCaTinh = playableProvinces(allProvinces);

        const features = Array.isArray(boundaryData)
            ? boundaryData.flatMap(fc => fc.features)
            : boundaryData.features;

        lopBanDo = L.geoJSON(features, {
            style: feature => ({
                fillColor: MAU_MAC_DINH,
                fillOpacity: 1,
                color: "#FCFAF5",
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

                    layer.on("click", () => {
                        boHoverHienTai();
                        bamTinh(province);
                    });
                    layer.on("mouseover", () => {
                        if (tinhDangHover && tinhDangHover.id !== province.id) {
                            traLaiMauTinh(tinhDangHover);
                        }
                        tinhDangHover = province;
                        layer.setStyle({
                            color: "#2D5A3D",
                            weight: 2.2,
                            fillOpacity: 0.92
                        });
                    });
                    layer.on("mouseout", () => {
                        if (tinhDangHover?.id === province.id) {
                            boHoverHienTai();
                        }
                    });
                }
            }
        }).addTo(map);

        map.fitBounds(lopBanDo.getBounds());
        map.on("mouseout", boHoverHienTai);

        hotspot = taoHotspot(map, {
            pois: await poiResponse.json(),
            tenTinh: new Map(allProvinces.map(p => [p.id, p.name]))
        });

        capNhatMauBanDo();

    } catch (error) {
        console.error("Map setup failed:", error);
        alert("Could not load the map. Please check that the server is running, then reload.");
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


// Tô màu các tỉnh đã giải xong, còn lại để xám
function capNhatMauBanDo() {
    const completed = loadProgress(tatCaTinh);

    hotspot.hienTinh(completed);

    for (const province of tatCaTinh) {
        const xong = completed.includes(province.id);

        lopTheoId.get(province.id)?.setStyle({
            fillColor: (xong && province.map_color) || MAU_MAC_DINH,
            fillOpacity: 1,
            color: xong ? "#2F3A31" : "#FCFAF5",
            weight: xong ? 1.5 : 1
        });
    }

    // Báo cho bảng tiến độ bên planner.js vẽ lại
    window.dispatchEvent(new Event("province-progress"));
}


// Tỉnh đã giải xong: bay vào xem hotspot. Chưa xong: chơi ghép hình.
function bamTinh(province) {
    if (loadProgress(tatCaTinh).includes(province.id)) {
        hotspot.bayDenTinh(province.id);
    } else {
        moGame(province);
    }
}


// Start puzzle for any province
function moGame(province) {
    gameState = startProvince(tatCaTinh, province.id, seedNgauNhien());

    tinhDangChoi = {
        province,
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


const nutGiaiNhanh = document.getElementById("nut-giai-nhanh");
nutGiaiNhanh.hidden = !HIEN_NUT_GIAI_NHANH;
nutGiaiNhanh.onclick = () => {
    if (!gameState || gameState.isSolved) return;

    capNhatVanChoi(quickSolve(gameState));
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

    capNhatVanChoi(playMove(gameState, viTri));
}


// Redraw after a move; celebrate when the puzzle is solved
function capNhatVanChoi(vanMoi) {
    gameState = vanMoi;

    veManhGhep();

    if (gameState.isSolved) {
        capNhatMauBanDo();

        // Nhớ tên tỉnh ngay lúc thắng: trong 0,3 giây chờ, người chơi có thể đã mở tỉnh khác
        const tenTinh = tinhDangChoi.province.name;

        setTimeout(() => {
            alert(`Congratulations! You unlocked ${tenTinh}!`);

            // Chỉ đóng khung nếu vẫn là ván vừa thắng, để không đóng nhầm ván mới
            if (gameState === vanMoi) document.getElementById("cua-so").classList.add("an");
        }, 300);
    }
}


// Initialize the map
khoiTaoBanDo();
