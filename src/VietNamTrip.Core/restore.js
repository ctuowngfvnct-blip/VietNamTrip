// Lượt "thêm lại" của bước 8 Validate (docs/spec.md, mục 8).
// Lượt tỉa bỏ từng điểm một và không nhìn lại: bỏ A rồi bỏ B, có khi lúc đó A lại vừa. Hàm này thử đưa các điểm
// đã bỏ trở về, điểm Score cao trước, và chỉ nhận khi cả lịch vẫn không phạm luật nào.
// Tham lam một lượt: O(r · d) lần xếp thử, r là số điểm đã bỏ, d là số ngày.

// Trần số lần xếp thử, để chuyến rất lớn không bị chậm. Mỗi lần thử phải quét lại mọi địa điểm, nên càng nhiều
// địa điểm thì càng ít lần thử. Đếm số lần chứ không đo bằng đồng hồ, để cùng input luôn ra cùng lịch (BR 8.3.4).
const MAX_ATTEMPTS = 400;
const MAX_POI_SCANS = 60_000;
export function restoreAttemptLimit(poiCount) {
    return Math.min(MAX_ATTEMPTS, Math.floor(MAX_POI_SCANS / Math.max(1, poiCount)));
}

/**
 * @param {Object} state - lịch đã hợp lệ, có `days: Poi[][]`
 * @param {Object[]} prunedPois - các điểm đã bỏ, xếp theo thứ tự ưu tiên thêm lại
 * @param {Object} rules
 * @param {number} rules.maxPerDay - số điểm tối đa mỗi ngày theo nhịp độ
 * @param {(days: Object[][]) => Object|null} rules.tryDays - xếp thử; trả về lịch mới nếu hợp lệ, null nếu phạm luật
 * @param {(poi: Object, dayIndex: number) => boolean} [rules.fitsDay] - ngày này có nhận điểm này không (đúng tỉnh)
 * @param {(poi: Object, stops: Object[]) => boolean} [rules.hasRoom] - ngày này còn chỗ không; mặc định là chưa đủ maxPerDay điểm
 * @param {number} rules.maxAttempts
 * @returns {{ state: Object, restored: Array<{ poiId: string, day: number }>, attempts: number }}
 */
export function restorePrunedPois(state, prunedPois, { maxPerDay, tryDays, maxAttempts, fitsDay = () => true, hasRoom = (_, stops) => stops.length < maxPerDay }) {
    let current = state;
    let attempts = 0;
    const restored = [];
    for (const poi of prunedPois) {
        // Ngày đang ít điểm nhất được thử trước, nhờ vậy ngày trống có cơ hội được lấp; bằng nhau thì ngày sớm hơn.
        const dayOrder = current.days
            .map((stops, index) => ({ index, count: stops.length }))
            .filter((d) => hasRoom(poi, current.days[d.index]) && fitsDay(poi, d.index))
            .sort((a, b) => a.count - b.count || a.index - b.index);
        for (const { index } of dayOrder) {
            if (attempts >= maxAttempts) return { state: current, restored, attempts };
            attempts++;
            const next = tryDays(current.days.map((stops, i) => (i === index ? [...stops, poi] : stops)));
            if (next) {
                current = next;
                restored.push({ poiId: poi.id, day: index + 1 });
                break;
            }
        }
    }
    return { state: current, restored, attempts };
}
