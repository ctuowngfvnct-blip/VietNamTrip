// Tính chặng di chuyển liên tỉnh giữa các ngày đổi tỉnh (Lỗi #5).
// Dùng Haversine tất định: <= 500 km đi đường bộ (road), > 500 km đi máy bay (flight).

import { haversineKm } from "./travelGraph.js";

const FLIGHT_THRESHOLD_KM = 500;
const ROAD_DETOUR_FACTOR = 1.25;
const ROAD_AVG_SPEED_KMH = 60;
const ROAD_BUFFER_MINUTES = 15;
const ROAD_VND_PER_KM = 12000;
const FLIGHT_AVG_SPEED_KMH = 700;
const FLIGHT_AIRPORT_BUFFER_MINUTES = 120;
const FLIGHT_VND_PER_KM = 2500;
const DEFAULT_DEPART_MINUTES = 8 * 60;

/**
 * Tìm điểm neo đại diện (tọa độ & tỉnh) của một ngày trong lịch trình.
 * @param {Object|null} orderedDay
 * @param {Object[]} [scheduledStops]
 * @param {boolean} [preferEnd]
 */
export function resolveDayAnchor(orderedDay, scheduledStops = [], preferEnd = false) {
    if (orderedDay?.lodging?.province_id) return orderedDay.lodging;
    const stops = Array.isArray(orderedDay?.stops) && orderedDay.stops.length > 0
        ? orderedDay.stops
        : (Array.isArray(scheduledStops) ? scheduledStops.map((s) => s?.poi).filter(Boolean) : []);
    if (stops.length === 0) return null;
    return preferEnd ? stops[stops.length - 1] : stops[0];
}

/**
 * Ước lượng chặng trung chuyển liên tỉnh khi 2 ngày liên tiếp thuộc 2 tỉnh khác nhau.
 * Chi phí trả về theo đơn vị 1 vehicle để đồng bộ công thức `totalCostVnd * vehicles`.
 * @param {Object|null} fromPoi
 * @param {Object|null} toPoi
 * @param {number} [departMinutes]
 */
export function estimateInterProvinceTransfer(fromPoi, toPoi, departMinutes = DEFAULT_DEPART_MINUTES) {
    if (!fromPoi || !toPoi) return null;
    const fromProv = fromPoi.province_id;
    const toProv = toPoi.province_id;
    if (!fromProv || !toProv || fromProv === toProv) return null;

    const directKm = haversineKm(fromPoi, toPoi);
    const isFlight = directKm > FLIGHT_THRESHOLD_KM;
    const km = isFlight ? Number(directKm.toFixed(2)) : Number((directKm * ROAD_DETOUR_FACTOR).toFixed(2));
    const minutes = isFlight
        ? Math.max(90, Math.round((directKm / FLIGHT_AVG_SPEED_KMH) * 60 + FLIGHT_AIRPORT_BUFFER_MINUTES))
        : Math.max(30, Math.round((km / ROAD_AVG_SPEED_KMH) * 60 + ROAD_BUFFER_MINUTES));
    const costVnd = isFlight
        ? Math.max(1500000, Math.round((directKm * FLIGHT_VND_PER_KM) / 10000) * 10000)
        : Math.max(100000, Math.round((km * ROAD_VND_PER_KM) / 1000) * 1000);

    return {
        isInterProvince: true,
        from: fromPoi.id,
        to: toPoi.id,
        fromProvinceId: fromProv,
        toProvinceId: toProv,
        mode: isFlight ? "flight" : "road",
        km,
        minutes,
        costVnd,
        estimated: true,
        departMinutes,
        arriveMinutes: departMinutes + minutes
    };
}
