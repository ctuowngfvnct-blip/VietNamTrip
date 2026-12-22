// Pace parameters shared across Select, Group, Schedule, and Validate (docs/spec.md, section 7).

export const PACE_RULES = Object.freeze({
    relaxed: Object.freeze({
        poisPerDay: Object.freeze([2, 3]),
        bufferRatio: 0.25,
        maxActiveHours: 7,
        maxTravelMinutes: 120,
        eveningBackBy: 21 * 60 + 30 // đi chơi tối thì về khách sạn trước giờ này (evening.js)
    }),
    balanced: Object.freeze({
        poisPerDay: Object.freeze([3, 4]),
        bufferRatio: 0.20,
        maxActiveHours: 9,
        maxTravelMinutes: 180,
        eveningBackBy: 22 * 60 + 30
    }),
    packed: Object.freeze({
        poisPerDay: Object.freeze([5, 6]),
        bufferRatio: 0.15,
        maxActiveHours: 11,
        maxTravelMinutes: 240,
        eveningBackBy: 23 * 60 + 30
    })
});

export const PACE_HOURS_PER_DAY = Object.freeze(
    Object.fromEntries(
        Object.entries(PACE_RULES).map(([pace, rule]) => [pace, rule.maxActiveHours])
    )
);

/**
 * Resolve pace rule object or throw RangeError on unknown pace.
 * @param {string} [pace]
 */
export function getPaceRule(pace = "balanced") {
    const key = pace ?? "balanced";
    const rule = PACE_RULES[key];
    if (!rule) {
        throw new RangeError(
            `pace must be one of ${Object.keys(PACE_RULES).join(", ")}: ${pace}`
        );
    }
    return rule;
}

/**
 * Số phút hoạt động thật sự dùng được trong một ngày: trừ sẵn phần đệm (bufferRatio) cho kẹt xe, mệt, lạc đường.
 * Select, Group, Schedule và Validate đều hỏi hàm này, nên không thể có hai "trần giờ" khác nhau.
 * @param {string} [pace]
 */
export function effectiveActiveMinutes(pace) {
    const rule = getPaceRule(pace);
    return Math.round(rule.maxActiveHours * 60 * (1 - rule.bufferRatio));
}

/**
 * Sức chứa một ngày của bài toán knapsack.
 * Ngày có kMax điểm thì có kMax + 1 chặng (chặng cuối là về khách sạn), mỗi chặng được chia legMinutes phút.
 * Chặng về không thuộc điểm nào nên trừ thẳng khỏi ngày; phần còn lại chia cho kMax là "trọng lượng sàn" của một điểm.
 * @param {string} [pace]
 * @returns {{ kMax: number, legMinutes: number, dayMinutes: number, floorMinutes: number }}
 */
export function dayCapacity(pace) {
    const rule = getPaceRule(pace);
    const kMax = rule.poisPerDay[1];
    const legMinutes = rule.maxTravelMinutes / (kMax + 1);
    const dayMinutes = effectiveActiveMinutes(pace) - legMinutes;
    return { kMax, legMinutes, dayMinutes, floorMinutes: dayMinutes / kMax };
}
