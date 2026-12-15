export const LODGING_NIGHTS_MODES = Object.freeze({
    N_MINUS_1: "n_minus_1",
    N_NIGHTS: "n_nights",
});

/**
 * Derive passenger-based multipliers for tickets/meals, rooms, and vehicles.
 * @param {object} [profile]
 * @returns {{ headcount: number, rooms: number, vehicles: number }}
 */
export function computeHeadcountFactors(profile = {}) {
    const raw = Number(profile?.headcount);
    const headcount = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
    const rooms = Math.ceil(headcount / 2);
    const vehicles = Math.ceil(headcount / 4);
    return { headcount, rooms, vehicles };
}

/**
 * Normalize lodging nights billing mode (`n_minus_1` default vs `n_nights`).
 * @param {object} [profile]
 * @returns {"n_minus_1" | "n_nights"}
 */
export function normalizeLodgingNightsMode(profile = {}) {
    return profile?.lodgingNightsMode === LODGING_NIGHTS_MODES.N_NIGHTS
        ? LODGING_NIGHTS_MODES.N_NIGHTS
        : LODGING_NIGHTS_MODES.N_MINUS_1;
}

/**
 * Compute chargeable lodging nights for a trip of `days` days.
 * 1-day trips always require 0 nights regardless of mode.
 * @param {number} days
 * @param {object} [profile]
 * @returns {number}
 */
export function computeLodgingNights(days, profile = {}) {
    const rawDays = Number(days);
    const n = Number.isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : 0;
    if (n <= 1) return 0;
    return normalizeLodgingNightsMode(profile) === LODGING_NIGHTS_MODES.N_NIGHTS ? n : n - 1;
}

/**
 * Check whether 0-based `dayIndex` carries an overnight lodging charge.
 * @param {number} dayIndex
 * @param {number} totalDays
 * @param {object} [profile]
 * @returns {boolean}
 */
export function isLodgingChargedDay(dayIndex, totalDays, profile = {}) {
    if (totalDays <= 1 || dayIndex < 0 || dayIndex >= totalDays) return false;
    if (normalizeLodgingNightsMode(profile) === LODGING_NIGHTS_MODES.N_NIGHTS) return true;
    return dayIndex < totalDays - 1;
}
