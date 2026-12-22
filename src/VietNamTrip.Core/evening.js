// Buổi tối: một suất riêng, nằm ngoài quỹ giờ ban ngày.
//
// Ban ngày kết thúc khoảng 16 giờ, chợ đêm 17 giờ mới mở. Nếu xếp chợ đêm như một điểm bình thường thì khách phải chờ
// hàng tiếng, và số giờ chờ đó bị tính vào quỹ hoạt động, nên Validate luôn bỏ nó. Thực tế thì người ta về nghỉ,
// ăn tối, rồi mới ra phố. File này giữ đúng một luật đó, và Select, Group, Schedule cùng hỏi nó.
//
//   về khách sạn -> ăn tối (sớm nhất 18:00, 60 phút) -> đi chơi một chỗ -> về trước giờ giới hạn của nhịp độ
//
// Mỗi đêm có ngủ lại thì có một suất, nên đêm cuối (hoặc chuyến một ngày) không có buổi tối.

import { parseOpeningRanges } from "./openingHours.js";
import { getPaceRule } from "./paceConfig.js";

const DINNER_START = 18 * 60;
const DINNER_MINUTES = 60;
const NIGHT_OPENS_FROM = 15 * 60;
// Ăn tối xong không ai muốn ngồi xe quá nửa tiếng.
export const EVENING_MAX_LEG_MINUTES = 30;
const VISITABLE = new Set(["attraction", "experience"]);

/** Chỉ mở từ chiều muộn trở đi, nên không thể xếp vào ban ngày. O(1), tối đa 7 ngày trong tuần. */
export function isNightOnly(poi) {
    if (!VISITABLE.has(poi?.type)) return false;
    const ranges = Object.values(poi.opening_hours ?? {}).flatMap((text) => parseOpeningRanges(text) ?? []);
    return ranges.length > 0 && ranges.every((r) => r.start >= NIGHT_OPENS_FROM);
}

/** Chỗ hợp để đi buổi tối: chỉ mở tối, hoặc mở cả ngày nhưng có tag nightlife (Bùi Viện, Tạ Hiện...). */
export function isNightPlace(poi) {
    return isNightOnly(poi) || (VISITABLE.has(poi?.type) && (poi.tags ?? []).includes("nightlife"));
}

/**
 * Đồng hồ của một buổi tối, O(1).
 * @param {object} poi
 * @param {string} weekday - "mon".."sun"
 * @param {{ legMinutes: number, dayReturnMinutes?: number, pace?: string }} night - legMinutes: khách sạn tới chỗ chơi, một lượt
 * @returns {{ dinnerStart: number, dinnerEnd: number, leave: number, arrive: number, wait: number, visit: number, depart: number, back: number, fits: boolean, reason: string|null }}
 */
export function planEvening(poi, weekday, { legMinutes, dayReturnMinutes = 0, pace }) {
    const dinnerStart = Math.max(DINNER_START, dayReturnMinutes);
    const leave = dinnerStart + DINNER_MINUTES;
    const arrive = leave + legMinutes;
    const visit = poi.visit_minutes?.short ?? 60;
    const open = (parseOpeningRanges(poi.opening_hours?.[weekday]) ?? []).find((r) => Math.max(arrive, r.start) + visit <= r.end);
    const wait = open ? Math.max(0, open.start - arrive) : 0;
    const depart = arrive + wait + visit;
    const back = depart + legMinutes;
    const tooLate = back > getPaceRule(pace).eveningBackBy;
    const reason = legMinutes > EVENING_MAX_LEG_MINUTES ? "EVENING_TOO_FAR"
        : tooLate ? "EVENING_TOO_LATE"
            : !open ? "EVENING_CLOSED" : null;
    return { dinnerStart, dinnerEnd: leave, leave, arrive, wait, visit, depart, back, fits: reason === null, reason };
}

/** Tách một danh sách điểm thành phần ban ngày và phần buổi tối. `eveningIds` do Select chốt. */
export function splitEvening(pois, eveningIds = []) {
    const ids = new Set(eveningIds ?? []);
    return { daytime: pois.filter((p) => !ids.has(p.id)), evening: pois.filter((p) => ids.has(p.id)) };
}
