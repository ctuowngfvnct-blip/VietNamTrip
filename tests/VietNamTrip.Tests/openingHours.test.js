import { describe, it, expect } from "vitest";
import { parseOpeningRanges, tripWeekdayKeys, tripMonths } from "../../src/VietNamTrip.Core/openingHours.js";

describe("parseOpeningRanges", () => {
    it("parses a single range into minutes", () => {
        expect(parseOpeningRanges("07:30-17:30")).toEqual([{ start: 450, end: 1050 }]);
    });

    it("parses several ranges in one day", () => {
        expect(parseOpeningRanges("11:00-14:00,17:00-22:00")).toEqual([
            { start: 660, end: 840 },
            { start: 1020, end: 1320 }
        ]);
    });

    it("accepts 24-hour places", () => {
        expect(parseOpeningRanges("00:00-24:00")).toEqual([{ start: 0, end: 1440 }]);
    });

    it("returns an empty list for closed, ignoring case", () => {
        expect(parseOpeningRanges("closed")).toEqual([]);
        expect(parseOpeningRanges("Closed")).toEqual([]);
    });

    it("returns null for malformed text", () => {
        expect(parseOpeningRanges("")).toBeNull();
        expect(parseOpeningRanges("morning")).toBeNull();
        expect(parseOpeningRanges("25:00-26:00")).toBeNull();
        expect(parseOpeningRanges("08:60-10:00")).toBeNull();
        expect(parseOpeningRanges(null)).toBeNull();
        expect(parseOpeningRanges(830)).toBeNull();
    });

    it("returns null when the end is not after the start", () => {
        expect(parseOpeningRanges("17:00-08:00")).toBeNull();
        expect(parseOpeningRanges("08:00-08:00")).toBeNull();
    });
});

describe("tripWeekdayKeys", () => {
    it("starts on the weekday of startDate (2026-11-02 is a Monday)", () => {
        expect(tripWeekdayKeys("2026-11-02", 3)).toEqual(["mon", "tue", "wed"]);
    });

    it("wraps around the week for long trips", () => {
        expect(tripWeekdayKeys("2026-11-02", 8)).toEqual([
            "mon", "tue", "wed", "thu", "fri", "sat", "sun", "mon"
        ]);
    });

    it("crosses month and year boundaries", () => {
        expect(tripWeekdayKeys("2026-12-31", 2)).toEqual(["thu", "fri"]);
    });

    it("rejects bad dates", () => {
        expect(() => tripWeekdayKeys("02/11/2026", 2)).toThrow();
        expect(() => tripWeekdayKeys("2026-02-30", 2)).toThrow();
        expect(() => tripWeekdayKeys(undefined, 2)).toThrow();
    });

    it("rejects day counts outside 1 to 14", () => {
        expect(() => tripWeekdayKeys("2026-11-02", 0)).toThrow();
        expect(() => tripWeekdayKeys("2026-11-02", 15)).toThrow();
        expect(() => tripWeekdayKeys("2026-11-02", 2.5)).toThrow();
    });
});

describe("tripMonths", () => {
    it("gives the month of every trip day", () => {
        expect(tripMonths("2026-10-31", 3)).toEqual([10, 11, 11]);
    });

    it("crosses the year boundary", () => {
        expect(tripMonths("2026-12-31", 2)).toEqual([12, 1]);
    });

    it("rejects the same bad input as tripWeekdayKeys", () => {
        expect(() => tripMonths("nope", 2)).toThrow();
        expect(() => tripMonths("2026-11-02", 20)).toThrow();
    });
});
