import { describe, it, expect } from "vitest";
import { filterPois, findMissingFields, FilterStep } from "../../src/VietNamTrip.Core/filter.js";

const ALL_DAYS = {
    mon: "08:00-17:00",
    tue: "08:00-17:00",
    wed: "08:00-17:00",
    thu: "08:00-17:00",
    fri: "08:00-17:00",
    sat: "08:00-17:00",
    sun: "08:00-17:00"
};

function makePoi(overrides = {}) {
    return {
        id: "poi-1",
        name: "Test POI",
        province_id: "lam_dong",
        type: "attraction",
        lat: 11.94,
        lon: 108.44,
        opening_hours: { ...ALL_DAYS },
        visit_minutes: { short: 60, long: 120 },
        price_vnd: 50000,
        tags: ["outdoor"],
        difficulty: "easy",
        popularity: null,
        source: "test",
        last_verified: "2026-11-01",
        ...overrides
    };
}

// 2026-11-02 is a Monday.
function makeProfile(overrides = {}) {
    return {
        days: 2,
        startDate: "2026-11-02",
        budgetVnd: 5000000,
        provinceIds: ["lam_dong"],
        interests: ["nature"],
        groupTypes: ["friends"],
        headcount: 2,
        pace: "balanced",
        mustVisit: [],
        mustAvoid: [],
        accessibility: ["none"],
        ...overrides
    };
}

function reasonCodes(result, poiId) {
    const entry = result.rejected.find((item) => item.poiId === poiId);
    return entry ? entry.reasons.map((reason) => reason.code) : [];
}

describe("findMissingFields", () => {
    it("returns nothing for a complete attraction", () => {
        expect(findMissingFields(makePoi())).toEqual([]);
    });

    it("reports null coordinates and price", () => {
        const missing = findMissingFields(makePoi({ lat: null, lon: null, price_vnd: null }));
        expect(missing).toEqual(expect.arrayContaining(["lat", "lon", "price_vnd"]));
    });

    it("accepts a zero price but rejects a negative price", () => {
        expect(findMissingFields(makePoi({ price_vnd: 0 }))).not.toContain("price_vnd");
        expect(findMissingFields(makePoi({ price_vnd: -5 }))).toContain("price_vnd");
    });

    it("requires visit_minutes and difficulty only for attractions", () => {
        const attraction = makePoi({ visit_minutes: null, difficulty: null });
        expect(findMissingFields(attraction)).toEqual(
            expect.arrayContaining(["visit_minutes", "difficulty"])
        );

        const restaurant = makePoi({ type: "restaurant", visit_minutes: null, difficulty: null });
        expect(findMissingFields(restaurant)).toEqual([]);
    });

    it("rejects an unknown type and a badly formatted date", () => {
        expect(findMissingFields(makePoi({ type: "castle" }))).toContain("type");
        expect(findMissingFields(makePoi({ last_verified: "20/11/2026" }))).toContain(
            "last_verified"
        );
    });
});

describe("filterPois: basics", () => {
    it("keeps a valid POI", () => {
        const result = filterPois([makePoi()], makeProfile());
        expect(result.validPois).toHaveLength(1);
        expect(result.rejected).toEqual([]);
        expect(result.warnings).toEqual([]);
    });

    it("removes a POI with missing mandatory fields and says which", () => {
        const result = filterPois([makePoi({ lat: null })], makeProfile());
        expect(result.validPois).toHaveLength(0);
        expect(result.rejected[0].reasons).toEqual([{ code: "MISSING_FIELD", fields: ["lat"] }]);
    });

    it("removes POIs outside the chosen provinces", () => {
        const result = filterPois([makePoi({ province_id: "ninh_binh" })], makeProfile());
        expect(reasonCodes(result, "poi-1")).toContain("WRONG_PROVINCE");
    });

    it("removes POIs in mustAvoid", () => {
        const result = filterPois([makePoi()], makeProfile({ mustAvoid: ["poi-1"] }));
        expect(reasonCodes(result, "poi-1")).toContain("MUST_AVOID");
    });

    it("does not remove a POI only because its data is old (BR 11.2)", () => {
        const old = makePoi({ last_verified: "2020-01-01" });
        expect(filterPois([old], makeProfile()).validPois).toHaveLength(1);
    });

    it("does not remove a POI because of its price alone (spec decision 4)", () => {
        const pricey = makePoi({ price_vnd: 99000000 });
        expect(filterPois([pricey], makeProfile({ budgetVnd: 1000000 })).validPois).toHaveLength(1);
    });
});

describe("filterPois: opening hours", () => {
    const closedMonday = makePoi({ opening_hours: { ...ALL_DAYS, mon: "closed" } });

    it("removes a POI closed on every trip day", () => {
        const result = filterPois([closedMonday], makeProfile({ days: 1 }));
        expect(reasonCodes(result, "poi-1")).toContain("CLOSED_ALL_TRIP");
    });

    it("keeps a POI that is open on at least one trip day", () => {
        const result = filterPois([closedMonday], makeProfile({ days: 2 }));
        expect(result.validPois).toHaveLength(1);
    });

    it("looks only at the weekdays of the trip", () => {
        const onlySunday = makePoi({
            opening_hours: { mon: "closed", tue: "closed", sun: "08:00-17:00" }
        });
        expect(filterPois([onlySunday], makeProfile({ days: 2 })).validPois).toHaveLength(0);
        expect(filterPois([onlySunday], makeProfile({ days: 7 })).validPois).toHaveLength(1);
    });

    it("treats a missing weekday key as not confirmed open", () => {
        const noMonday = makePoi({ opening_hours: { tue: "08:00-17:00" } });
        expect(filterPois([noMonday], makeProfile({ days: 1 })).validPois).toHaveLength(0);
        expect(filterPois([noMonday], makeProfile({ days: 2 })).validPois).toHaveLength(1);
    });

    it("removes a POI with malformed opening hours on a trip day", () => {
        const bad = makePoi({ opening_hours: { ...ALL_DAYS, mon: "all day" } });
        const result = filterPois([bad], makeProfile({ days: 1 }));
        expect(reasonCodes(result, "poi-1")).toContain("INVALID_OPENING_HOURS");
    });

    it("accepts split hours and 24-hour places", () => {
        const split = makePoi({
            id: "split",
            type: "restaurant",
            opening_hours: { ...ALL_DAYS, mon: "11:00-14:00,17:00-22:00" }
        });
        const hospital = makePoi({
            id: "hospital",
            type: "hospital",
            opening_hours: { ...ALL_DAYS, mon: "00:00-24:00" }
        });
        const result = filterPois([split, hospital], makeProfile({ days: 1 }));
        expect(result.validPois.map((poi) => poi.id)).toEqual(["split", "hospital"]);
    });
});

describe("filterPois: food rules", () => {
    const restaurant = makePoi({ id: "food", type: "restaurant", tags: ["local-food"] });

    it("removes restaurants that cannot confirm a safe option for an allergy", () => {
        const result = filterPois([restaurant], makeProfile({ allergies: ["Peanut"] }));
        expect(reasonCodes(result, "food")).toContain("ALLERGY_UNCONFIRMED");
    });

    it("keeps restaurants tagged safe for every allergen", () => {
        const safe = makePoi({
            id: "safe",
            type: "restaurant",
            tags: ["allergy-safe:peanut", "allergy-safe:shrimp"]
        });
        const result = filterPois([safe], makeProfile({ allergies: ["peanut", "shrimp"] }));
        expect(result.validPois).toHaveLength(1);

        const partial = filterPois([safe], makeProfile({ allergies: ["peanut", "egg"] }));
        expect(reasonCodes(partial, "safe")).toContain("ALLERGY_UNCONFIRMED");
    });

    it("does not apply allergy rules to non-restaurants", () => {
        const result = filterPois([makePoi()], makeProfile({ allergies: ["peanut"] }));
        expect(result.validPois).toHaveLength(1);
    });

    it("applies dietary rules to restaurants", () => {
        const veg = makePoi({ id: "veg", type: "restaurant", tags: ["vegetarian-friendly"] });
        const result = filterPois([restaurant, veg], makeProfile({ dietary: ["vegetarian"] }));
        expect(result.validPois.map((poi) => poi.id)).toEqual(["veg"]);
        expect(reasonCodes(result, "food")).toContain("DIET_UNCONFIRMED");
    });
});

describe("filterPois: accessibility and group safety", () => {
    const hard = makePoi({ id: "hard", difficulty: "hard" });
    const moderate = makePoi({ id: "moderate", difficulty: "moderate" });
    const stairs = makePoi({ id: "stairs", tags: ["stairs"] });
    const trek = makePoi({ id: "trek", tags: ["trekking"] });

    it("removes hard places for wheelchair, limited walking and strollers", () => {
        for (const need of ["wheelchair", "limited-walking", "stroller"]) {
            const result = filterPois([hard, moderate], makeProfile({ accessibility: [need] }));
            expect(result.validPois.map((poi) => poi.id)).toEqual(["moderate"]);
            expect(reasonCodes(result, "hard")).toContain("ACCESSIBILITY");
        }
    });

    it("removes steep or stair-heavy places only for wheelchairs", () => {
        const wheelchair = filterPois([stairs], makeProfile({ accessibility: ["wheelchair"] }));
        expect(reasonCodes(wheelchair, "stairs")).toContain("ACCESSIBILITY");

        const walking = filterPois([stairs], makeProfile({ accessibility: ["limited-walking"] }));
        expect(walking.validPois).toHaveLength(1);
    });

    it("excludes high-risk places when children travel", () => {
        const result = filterPois([trek], makeProfile({ groupTypes: ["family", "children"] }));
        expect(reasonCodes(result, "trek")).toContain("CHILD_SAFETY");
    });

    it("excludes hard, high-risk and stair-heavy places for seniors", () => {
        const result = filterPois(
            [hard, trek, stairs, moderate],
            makeProfile({ groupTypes: ["seniors"] })
        );
        expect(result.validPois.map((poi) => poi.id)).toEqual(["moderate"]);
    });

    it("lets pet groups use only pet-friendly venues, but not block hospitals", () => {
        const friendly = makePoi({ id: "friendly", tags: ["pet-friendly"] });
        const hospital = makePoi({ id: "hospital", type: "hospital", tags: ["healthcare"] });
        const result = filterPois(
            [makePoi({ id: "plain" }), friendly, hospital],
            makeProfile({ groupTypes: ["pets"] })
        );
        expect(result.validPois.map((poi) => poi.id)).toEqual(["friendly", "hospital"]);
        expect(reasonCodes(result, "plain")).toContain("PET_UNFRIENDLY");
    });

    it("combines groups: the strictest rule wins and all reasons are listed", () => {
        const result = filterPois(
            [makePoi({ id: "both", difficulty: "hard", tags: ["trekking"] })],
            makeProfile({ groupTypes: ["children", "seniors"] })
        );
        const codes = reasonCodes(result, "both");
        expect(codes).toContain("CHILD_SAFETY");
        expect(codes).toContain("SENIOR_SAFETY");
    });
});

describe("filterPois: must-visit warnings (BR 8.1)", () => {
    it("warns with the reasons when a must-visit POI is dropped", () => {
        const result = filterPois(
            [makePoi({ difficulty: "hard" })],
            makeProfile({ mustVisit: ["poi-1"], accessibility: ["wheelchair"] })
        );
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]).toMatchObject({ code: "MUST_VISIT_DROPPED", poiId: "poi-1" });
        expect(result.warnings[0].reasons[0].code).toBe("ACCESSIBILITY");
    });

    it("warns when a must-visit POI does not exist in the candidates", () => {
        const result = filterPois([makePoi()], makeProfile({ mustVisit: ["ghost"] }));
        expect(result.warnings).toEqual([{ code: "MUST_VISIT_NOT_FOUND", poiId: "ghost" }]);
    });

    it("stays silent when a must-visit POI passes", () => {
        const result = filterPois([makePoi()], makeProfile({ mustVisit: ["poi-1"] }));
        expect(result.warnings).toEqual([]);
    });
});

describe("filterPois: contract", () => {
    it("keeps the input order and is deterministic", () => {
        const pois = [makePoi({ id: "c" }), makePoi({ id: "a" }), makePoi({ id: "b" })];
        const first = filterPois(pois, makeProfile());
        const second = filterPois(pois, makeProfile());
        expect(first.validPois.map((poi) => poi.id)).toEqual(["c", "a", "b"]);
        expect(second).toEqual(first);
    });

    it("does not modify its inputs", () => {
        const pois = [makePoi()];
        const profile = makeProfile({ allergies: ["Peanut"] });
        const poisCopy = structuredClone(pois);
        const profileCopy = structuredClone(profile);
        filterPois(pois, profile);
        expect(pois).toEqual(poisCopy);
        expect(profile).toEqual(profileCopy);
    });

    it("returns empty results for an empty candidate list", () => {
        expect(filterPois([], makeProfile())).toEqual({
            validPois: [],
            rejected: [],
            warnings: []
        });
    });

    it("throws on an invalid profile instead of guessing", () => {
        expect(() => filterPois([makePoi()], makeProfile({ startDate: "tomorrow" }))).toThrow();
        expect(() => filterPois([makePoi()], makeProfile({ days: 0 }))).toThrow();
        expect(() => filterPois([makePoi()], null)).toThrow();
        expect(() => filterPois(null, makeProfile())).toThrow();
    });

    it("does not crash on a non-object entry or array opening_hours", () => {
        const result = filterPois([null, makePoi({ id: "arr_hrs", opening_hours: [] })], makeProfile());
        expect(result.rejected[0].reasons[0].code).toBe("MISSING_FIELD");
        expect(result.rejected[1].reasons[0]).toEqual({ code: "MISSING_FIELD", fields: ["opening_hours"] });
    });

    it("handles non-array profile lists and null tags safely", () => {
        const poi = makePoi({ tags: [null, "Outdoor"] });
        const result = filterPois([poi], makeProfile({ provinceIds: "lam_dong", mustAvoid: null, mustVisit: null }));
        expect(result.validPois).toEqual([]);
        expect(result.rejected[0].reasons).toContainEqual({ code: "WRONG_PROVINCE" });
    });
});

describe("FilterStep", () => {
    it("reads ctx.pois and ctx.profile and keeps the rest of the context", () => {
        const ctx = { profile: makeProfile(), pois: [makePoi()], extra: 42 };
        const next = new FilterStep().run(ctx);

        expect(next.validPois).toHaveLength(1);
        expect(next.rejected).toEqual([]);
        expect(next.warnings).toEqual([]);
        expect(next.extra).toBe(42);
        expect(ctx.validPois).toBeUndefined();
    });
});
