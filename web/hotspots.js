// Hotspot địa điểm (POI) trên bản đồ + khung thông tin + danh sách "Muốn đi" (wishlist).
// File này chỉ hiển thị. Thêm/bỏ sao, giới hạn 30 và lưu trữ đều do wishlist.js trong Core quyết định.
import { loadWishlist, toggleStar, isStarred, subscribeWishlist } from "../src/VietNamTrip.Core/wishlist.js";

const ZOOM_HIEN_GHIM = 8; // nhỏ hơn mức này thì hotspot chỉ là chấm sáng, đỡ che kín bản đồ

// Mỗi loại POI: tên hiển thị, màu ghim, nét vẽ icon (khung 24x24)
export const LOAI_POI = {
    attraction: { ten: "Sights", mau: "#2f9e5b", icon: "M3 19 L9.5 7 L13 13 L15.5 9.5 L21 19 Z" },
    experience: { ten: "Experiences", mau: "#7b68e0", icon: "M5 6 H19 V10 A2 2 0 0 0 19 14 V18 H5 V14 A2 2 0 0 0 5 10 Z" },
    restaurant: { ten: "Food", mau: "#dd6b20", icon: "M6 3 V9 A2.5 2.5 0 0 0 7.5 11 V21 H9.5 V11 A2.5 2.5 0 0 0 11 9 V3 H9.6 V8 H9.2 V3 H7.8 V8 H7.4 V3 Z M15 3 C13 5 13 10 14.5 13 V21 H17 V3 Z" },
    lodging: { ten: "Stays", mau: "#3b7dd8", icon: "M3 6 H5 V13 H11 V9 H18 A3 3 0 0 1 21 12 V19 H19 V16 H5 V19 H3 Z" },
    shop: { ten: "Shopping", mau: "#d0488a", icon: "M5 8 H8 A4 4 0 0 1 16 8 H19 L20 20 H4 Z M10 8 H14 A2 2 0 0 0 10 8 Z" },
    transport_hub: { ten: "Stations & airports", mau: "#5d6f7e", icon: "M5 5 H19 V17 H17.5 V19.5 H15 V17 H9 V19.5 H6.5 V17 H5 Z M7 7.5 V12 H17 V7.5 Z" },
    hospital: { ten: "Hospitals", mau: "#d23c3c", icon: "M10 4 H14 V10 H20 V14 H14 V20 H10 V14 H4 V10 H10 Z" },
    pharmacy: { ten: "Pharmacies", mau: "#1796a0", icon: "M7 4 H17 V7 H7 Z M6 8.5 H18 V20 H6 Z M11 11 V13 H9 V15.5 H11 V17.5 H13 V15.5 H15 V13 H13 V11 Z" }
};

const THU = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const DO_KHO = { easy: "Easy", moderate: "Moderate", hard: "Hard" };

// Gộp các ngày liền nhau có cùng giờ mở cửa: 7 ngày giống nhau thì còn đúng 1 dòng
export function gopGioMoCua(gio = {}) {
    const nhom = [];
    for (const [khoa, ten] of THU) {
        const giaTri = gio?.[khoa] ?? "unknown";
        const cuoi = nhom.at(-1);
        if (cuoi && cuoi.giaTri === giaTri) cuoi.den = ten;
        else nhom.push({ tu: ten, den: ten, giaTri });
    }
    return nhom.map(({ tu, den, giaTri }) => {
        const ngay = nhom.length === 1 ? "Every day" : tu === den ? tu : `${tu}–${den}`;
        const chu = giaTri === "closed" ? "closed" : giaTri === "00:00-24:00" ? "open 24 hours" : giaTri.replaceAll(",", ", ");
        return `${ngay}: ${chu}`;
    });
}

// Các dòng thông tin của một POI; field nào dữ liệu để trống thì bỏ qua, không đoán
export function thongTinPoi(poi) {
    const dong = [["Opening hours", gopGioMoCua(poi.opening_hours).join("\n")]];
    if (poi.visit_minutes) dong.push(["Visit time", `${poi.visit_minutes.short}–${poi.visit_minutes.long} min`]);
    if (typeof poi.price_vnd === "number") dong.push(["Approx. price", `${poi.price_vnd.toLocaleString("en-US")} VND`]);
    if (DO_KHO[poi.difficulty]) dong.push(["Difficulty", DO_KHO[poi.difficulty]]);
    if (typeof poi.popularity === "number") dong.push(["Popularity", `${Math.round(poi.popularity * 100)}/100`]);
    return dong;
}

function the(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

function svgIcon(loai) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${loai.icon}"/></svg>`;
}

export function taoHotspot(map, { pois, tenTinh }) {
    const poiTheoId = new Map(pois.map((p) => [p.id, p]));
    const markerTheoId = new Map(); // chỉ chứa POI của tỉnh đã mở khoá
    const loaiDangAn = new Set();
    const khung = document.getElementById("khung-poi");
    const nutMuonDi = document.getElementById("nut-muon-di");
    let dangXem = null; // id POI đang xem, "wishlist", hoặc null khi khung đóng

    function taoMarker(poi) {
        const loai = LOAI_POI[poi.type] ?? LOAI_POI.attraction;
        const marker = L.marker([poi.lat, poi.lon], {
            title: poi.name,
            riseOnHover: true,
            icon: L.divIcon({
                className: "hotspot",
                iconSize: [0, 0],
                html: `<span class="ghim" style="--mau:${loai.mau}">${svgIcon(loai)}</span>`
            })
        });
        marker.on("click", () => moPoi(poi.id));
        return marker;
    }

    function capNhatMarker(id) {
        const el = markerTheoId.get(id)?.getElement();
        if (!el) return;
        const coSao = isStarred(id);
        el.classList.toggle("co-sao", coSao);
        el.classList.toggle("dang-xem", id === dangXem);
        markerTheoId.get(id).setZIndexOffset(id === dangXem ? 2000 : coSao ? 1000 : 0);
    }

    // Gọi lại mỗi khi có tỉnh mới mở khoá: chỉ thêm POI chưa có trên bản đồ
    function hienTinh(idTinhDaMo) {
        const daMo = new Set(idTinhDaMo);
        for (const poi of pois) {
            if (!daMo.has(poi.province_id) || markerTheoId.has(poi.id)) continue;
            const marker = taoMarker(poi);
            markerTheoId.set(poi.id, marker);
            if (!loaiDangAn.has(poi.type)) marker.addTo(map);
            capNhatMarker(poi.id);
        }
    }

    function bayDenTinh(idTinh) {
        const toaDo = pois.filter((p) => p.province_id === idTinh).map((p) => [p.lat, p.lon]);
        if (toaDo.length === 0) return;
        const vung = L.latLngBounds(toaDo);
        const zoom = Math.max(ZOOM_HIEN_GHIM, Math.min(12, map.getBoundsZoom(vung, false, L.point(60, 60))));
        map.flyTo(vung.getCenter(), zoom, { duration: 0.8 });
    }

    function datKhung(moi, ...noiDung) {
        const cu = dangXem;
        dangXem = moi;
        capNhatMarker(cu);
        capNhatMarker(moi);
        const dong = the("button", "dong-khung", "×");
        dong.setAttribute("aria-label", "Close panel");
        dong.onclick = () => datKhung(null);
        khung.replaceChildren(dong, ...noiDung);
        khung.hidden = moi === null;
        nutMuonDi.setAttribute("aria-expanded", String(moi === "wishlist"));
    }

    function moPoi(id) {
        const poi = poiTheoId.get(id);
        const loai = LOAI_POI[poi.type] ?? LOAI_POI.attraction;
        const nhan = the("p", "loai-poi", `${loai.ten} · ${tenTinh.get(poi.province_id) ?? ""}`);
        nhan.style.setProperty("--mau", loai.mau);
        const bang = the("dl");
        for (const [ten, giaTri] of thongTinPoi(poi)) bang.append(the("dt", "", ten), the("dd", "", giaTri));

        const coSao = isStarred(id);
        const nutSao = the("button", "nut-sao", coSao ? "★ In your wishlist" : "☆ Add to wishlist");
        nutSao.setAttribute("aria-pressed", String(coSao));
        const loi = the("p", "loi-sao");
        loi.setAttribute("role", "status");
        nutSao.onclick = () => {
            toggleStar(id); // thành công thì subscribeWishlist bên dưới vẽ lại khung
            if (isStarred(id) === coSao) loi.textContent = "Your wishlist is full (30 places). Remove one, then try again.";
            else khung.querySelector(".nut-sao")?.focus();
        };

        const nguon = the("a", "nguon-poi", "View source");
        nguon.href = /^https?:\/\//.test(poi.source) ? poi.source : "#";
        nguon.target = "_blank";
        nguon.rel = "noopener noreferrer";
        datKhung(id, nhan, the("h2", "", poi.name), nutSao, loi, bang, nguon);
    }

    function moWishlist() {
        const ds = loadWishlist().map((id) => poiTheoId.get(id)).filter(Boolean);
        const ul = the("ul", "ds-muon-di");
        for (const poi of ds) {
            const li = the("li");
            const xem = the("button", "xem-poi", poi.name);
            xem.append(the("small", "", `${LOAI_POI[poi.type]?.ten ?? ""} · ${tenTinh.get(poi.province_id) ?? ""}`));
            xem.onclick = () => {
                map.flyTo([poi.lat, poi.lon], Math.max(map.getZoom(), 12), { duration: 0.8 });
                moPoi(poi.id);
            };
            const bo = the("button", "bo-sao", "★");
            bo.setAttribute("aria-label", `Remove ${poi.name} from wishlist`);
            bo.onclick = () => toggleStar(poi.id);
            li.append(xem, bo);
            ul.append(li);
        }
        const trong = the("p", "", "Nothing here yet. Unlock a province, zoom in, click a place, then add it to your wishlist.");
        datKhung("wishlist", the("h2", "", "Wishlist"), ds.length ? ul : trong);
    }

    function veSoSao() {
        nutMuonDi.textContent = `★ Wishlist (${loadWishlist().length})`;
    }

    // Chú thích màu, bấm vào thì ẩn/hiện loại đó
    function veChuThich() {
        const hop = document.getElementById("chu-thich");
        for (const [type, loai] of Object.entries(LOAI_POI)) {
            const nut = the("button");
            nut.innerHTML = `<i style="--mau:${loai.mau}">${svgIcon(loai)}</i>${loai.ten}`;
            nut.setAttribute("aria-pressed", "true");
            nut.onclick = () => {
                const an = !loaiDangAn.has(type);
                an ? loaiDangAn.add(type) : loaiDangAn.delete(type);
                nut.setAttribute("aria-pressed", String(!an));
                for (const [id, marker] of markerTheoId) {
                    if (poiTheoId.get(id).type !== type) continue;
                    an ? marker.remove() : marker.addTo(map);
                    capNhatMarker(id);
                }
            };
            hop.append(nut);
        }
    }

    const doiKieu = () => map.getContainer().classList.toggle("hien-ghim", map.getZoom() >= ZOOM_HIEN_GHIM);
    map.on("zoomend", doiKieu);
    nutMuonDi.onclick = () => (dangXem === "wishlist" ? datKhung(null) : moWishlist());
    subscribeWishlist(() => {
        veSoSao();
        for (const id of markerTheoId.keys()) capNhatMarker(id);
        if (dangXem === "wishlist") moWishlist();
        else if (dangXem) moPoi(dangXem);
    });
    doiKieu();
    veSoSao();
    veChuThich();

    return { hienTinh, bayDenTinh };
}
