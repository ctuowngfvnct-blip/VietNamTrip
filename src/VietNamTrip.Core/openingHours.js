// Helpers for opening hours and trip calendar.
// Shared by Filter (step 1) and Schedule (step 6).

// Index matches Date#getUTCDay(): 0 = Sunday.
export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RANGE = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/;

// Calendar date of every trip day: day i is startDate + (i - 1) days (spec section 3).
// Dates are computed in UTC so the result does not depend on the machine's time zone.
export function tripDates(startDate, days) {
    const match = ISO_DATE.exec(typeof startDate === "string" ? startDate : "");
    if (!match) {
        throw new Error(`Invalid startDate (expected YYYY-MM-DD): ${startDate}`);
    }

    if (!Number.isInteger(days) || days < 1 || days > 14) {
        throw new RangeError(`days must be an integer from 1 to 14: ${days}`);
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const first = new Date(Date.UTC(year, month - 1, day));
    if (
        first.getUTCFullYear() !== year ||
        first.getUTCMonth() !== month - 1 ||
        first.getUTCDate() !== day
    ) {
        throw new Error(`startDate is not a real calendar date: ${startDate}`);
    }

    const dates = [];
    for (let i = 0; i < days; i++) {
        dates.push(new Date(Date.UTC(year, month - 1, day + i)));
    }
    return dates;
}

// Weekday key ("mon".."sun") of every trip day.
export function tripWeekdayKeys(startDate, days) {
    return tripDates(startDate, days).map((date) => WEEKDAY_KEYS[date.getUTCDay()]);
}

// Month (1 to 12) of every trip day, used to look up context.json.
export function tripMonths(startDate, days) {
    return tripDates(startDate, days).map((date) => date.getUTCMonth() + 1);
}

function toMinutes(hours, minutes) {
    const h = Number(hours);
    const m = Number(minutes);
    if (m > 59) return null;
    if (h > 24 || (h === 24 && m !== 0)) return null;
    return h * 60 + m;
}

// Parse one weekday value such as "07:00-17:00", "11:00-14:00,17:00-22:00" or "closed".
// Returns [{ start, end }] in minutes since midnight, [] when closed,
// or null when the text is malformed (including ranges that cross midnight).
export function parseOpeningRanges(value) {
    if (typeof value !== "string") return null;

    const text = value.trim().toLowerCase();
    if (text === "closed") return [];

    const ranges = [];
    for (const part of text.split(",")) {
        const match = RANGE.exec(part.trim());
        if (!match) return null;

        const start = toMinutes(match[1], match[2]);
        const end = toMinutes(match[3], match[4]);
        if (start === null || end === null || start >= end) return null;

        ranges.push({ start, end });
    }
    return ranges;
}
