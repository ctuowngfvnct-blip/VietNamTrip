// Pace parameters shared across Select, Group, Schedule, and Validate (docs/spec.md, section 7).

export const PACE_RULES = Object.freeze({
    relaxed: Object.freeze({
        poisPerDay: Object.freeze([2, 3]),
        bufferRatio: 0.25,
        maxActiveHours: 7,
        maxTravelMinutes: 120
    }),
    balanced: Object.freeze({
        poisPerDay: Object.freeze([3, 4]),
        bufferRatio: 0.20,
        maxActiveHours: 9,
        maxTravelMinutes: 180
    }),
    packed: Object.freeze({
        poisPerDay: Object.freeze([5, 6]),
        bufferRatio: 0.15,
        maxActiveHours: 11,
        maxTravelMinutes: 240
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
