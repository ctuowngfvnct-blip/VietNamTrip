import { describe, it, expect } from "vitest";
import {
    scorePois,
    ScoreStep,
    interestMatch,
    groupFit,
    seasonFitForMonth,
    popularityScore,
    userPriority,
    costPenalty,
    isStale
} from "../../src/VietNamTrip.Core/score.js";
import { FilterStep } from "../../src/VietNamTrip.Core/filter.js";
import { loadScoreConfig } from "../../src/VietNamTrip.Core/scoreConfig.js";

const config = loadScoreConfig();

const ALL_DAYS = {
    mon: "08:00-17:00", tue: "08:00-17:00", wed: "08:00-17:00", thu: "08:00-17:00",
    fri: "08:00-17:00", sat: "08:00-17:00", sun: "08:00-17:00"
};

function makePoi(overrides = {}) {
    return {
        id: "poi_1",
        name: "Test POI",
        province_id: "lam_dong",
        type: "attraction",
        lat: 11.94,
        lon: 108.44,
        opening_hours: { ...ALL_DAYS },
        visit_minutes: { short: 60, long: 120 },
        price_vnd: 50000,
        tags: ["nature", "outdoor"],
        difficulty: "easy",
        popularity: 0.6,
        source: "test",
        last_verified: "2026-11-01",
        ...overrides
    };
}

// budgetPerPoi = 3,500,000 / (2 days * 3.5 pois) = 500,000 VND.
function makeProfile(overrides = {}) {
    return {
        days: 2,
        startDate: "2026-11-02",
        budgetVnd: 3500000,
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

function rain(month, mm, extra = {}) {
    return {
        province_id: "lam_dong", month, avg_temp_c: null, rain_mm: mm,
        season: null, storm_flood_risk: null, crowd_level: null, price_level: null, ...extra
    };
}

describe("interestMatch (I)", () => {
    it("is 1 when the POI matches every interest and 0.5 for half", () => {
        const poi = makePoi({ tags: ["nature", "museum"] });
        expect(interestMatch(poi, ["nature", "culture"], config)).toBe(1);
        expect(interestMatch(poi, ["nature", "beach"], config)).toBe(0.5);
        expect(interestMatch(poi, ["beach"], config)).toBe(0);
    });

    it("is 1 when no interest is given (spec section 4)", () => {
        expect(interestMatch(makePoi(), [], config)).toBe(1);
        expect(interestMatch(makePoi(), undefined, config)).toBe(1);
    });

    it("matches an interest by POI type, for example food and restaurants", () => {
        const restaurant = makePoi({ type: "restaurant", tags: ["family-dining"] });
        expect(interestMatch(restaurant, ["food"], config)).toBe(1);
    });

    it("falls back to the interest name as a tag when the config does not know it", () => {
        expect(interestMatch(makePoi({ tags: ["origami"] }), ["origami"], config)).toBe(1);
    });

    it("ignores case and duplicates", () => {
        const poi = makePoi({ tags: ["Nature"] });
        expect(interestMatch(poi, ["NATURE", "nature"], config)).toBe(1);
    });

    it("matches real dataset tags from pois.json across provinces", () => {
        const eco = makePoi({ tags: ["ecological-tourism", "stream"] });
        const museum = makePoi({ tags: ["ethnic-culture", "exhibition"] });
        const resort = makePoi({ tags: ["relaxation"] });
        expect(interestMatch(eco, ["nature"], config)).toBe(1);
        expect(interestMatch(museum, ["culture"], config)).toBe(1);
        expect(interestMatch(resort, ["wellness"], config)).toBe(1);
        expect(groupFit(makePoi({ tags: ["group-friendly", "team-building"] }), ["friends"], config)).toBe(1);
    });

    it("ignores null items in tags, interests, and groupTypes", () => {
        const poi = makePoi({ tags: [null, "nature"] });
        expect(interestMatch(poi, [null, "nature"], config)).toBe(1);
        expect(groupFit(poi, [null], config)).toBe(config.neutral.group);
    });
});

describe("groupFit (G)", () => {
    it("is neutral when there is no known group", () => {
        expect(groupFit(makePoi(), [], config)).toBe(config.neutral.group);
        expect(groupFit(makePoi(), ["aliens"], config)).toBe(config.neutral.group);
    });

    it("gives 1 for two favored tags, 0.5 for one and 0 for none", () => {
        expect(groupFit(makePoi({ tags: ["family-friendly", "easy"] }), ["family"], config)).toBe(1);
        expect(groupFit(makePoi({ tags: ["family-friendly"] }), ["family"], config)).toBe(0.5);
        expect(groupFit(makePoi({ tags: ["museum"] }), ["family"], config)).toBe(0);
    });

    it("averages over several groups", () => {
        const poi = makePoi({ tags: ["family-friendly", "easy"] });
        expect(groupFit(poi, ["family", "seniors"], config)).toBe(0.5);
    });
});

describe("seasonFitForMonth (S)", () => {
    const outdoor = makePoi({ tags: ["outdoor"] });
    const indoor = makePoi({ tags: ["indoor"] });
    const unknown = makePoi({ tags: ["sightseeing"] });

    it("is neutral when there is no record or the record is empty", () => {
        expect(seasonFitForMonth(outdoor, undefined, config)).toBe(config.neutral.season);
        expect(seasonFitForMonth(outdoor, rain(11, null), config)).toBe(config.neutral.season);
    });

    it("is 1 in a dry month", () => {
        expect(seasonFitForMonth(outdoor, rain(11, 50), config)).toBe(1);
    });

    it("drops linearly between the good and bad rainfall levels", () => {
        // 225 mm is the midpoint of 100 and 350, so the factor is 1 - 0.5 * (1 - 0.4) = 0.7.
        expect(seasonFitForMonth(outdoor, rain(11, 225), config)).toBeCloseTo(0.7, 9);
        expect(seasonFitForMonth(outdoor, rain(11, 900), config)).toBeCloseTo(0.4, 9);
    });

    it("hurts outdoor more than unknown, and does not hurt indoor places, in rain", () => {
        const record = rain(11, 400);
        expect(seasonFitForMonth(outdoor, record, config)).toBeCloseTo(0.4, 9);
        expect(seasonFitForMonth(unknown, record, config)).toBeCloseTo(0.7, 9);
        expect(seasonFitForMonth(indoor, record, config)).toBe(1);
    });

    it("lowers every POI in a high storm risk month, outdoor places more", () => {
        const record = rain(11, null, { storm_flood_risk: "high" });
        expect(seasonFitForMonth(outdoor, record, config)).toBeCloseTo(0.3, 9);
        expect(seasonFitForMonth(indoor, record, config)).toBeCloseTo(0.65, 9);
    });

    it("accepts a numeric storm risk and lowers peak-season months", () => {
        expect(seasonFitForMonth(outdoor, rain(11, null, { storm_flood_risk: 0.25 }), config))
            .toBeCloseTo(0.75, 9);
        expect(seasonFitForMonth(indoor, rain(11, null, { crowd_level: "high" }), config))
            .toBeCloseTo(0.9, 9);
    });

    it("lowers outdoor places in hot months", () => {
        const hot = rain(11, null, { avg_temp_c: 40 });
        expect(seasonFitForMonth(outdoor, hot, config)).toBeCloseTo(0.5, 9);
    });
});

describe("R, U and C components", () => {
    it("popularityScore uses the data, clamps, and is neutral when missing", () => {
        expect(popularityScore(makePoi({ popularity: 0.8 }), config)).toBe(0.8);
        expect(popularityScore(makePoi({ popularity: 3 }), config)).toBe(1);
        expect(popularityScore(makePoi({ popularity: null }), config)).toBe(config.neutral.popularity);
    });

    it("userPriority is 1 only for pinned POIs", () => {
        expect(userPriority(makePoi(), new Set(["poi_1"]))).toBe(1);
        expect(userPriority(makePoi(), new Set(["other"]))).toBe(0);
    });

    it("costPenalty compares the price with the budget share of one POI", () => {
        // budgetPerPoi = 500,000 VND for a balanced 2-day trip with 3,500,000 VND.
        expect(costPenalty(makePoi({ price_vnd: 50000 }), makeProfile(), config)).toBeCloseTo(0.1, 9);
        expect(costPenalty(makePoi({ price_vnd: 5000000 }), makeProfile(), config)).toBe(1);
    });

    it("costPenalty uses the pace: relaxed trips have fewer POIs, so each can cost more", () => {
        const relaxed = costPenalty(makePoi({ price_vnd: 50000 }), makeProfile({ pace: "relaxed" }), config);
        const packed = costPenalty(makePoi({ price_vnd: 50000 }), makeProfile({ pace: "packed" }), config);
        expect(relaxed).toBeLessThan(packed);
        expect(() => costPenalty(makePoi(), makeProfile({ pace: "warp" }), config)).toThrow();
    });
});

describe("isStale (BR 11.2)", () => {
    it("flags data older than 12 months before the trip start", () => {
        expect(isStale(makePoi({ last_verified: "2025-11-01" }), "2026-11-02", 12)).toBe(true);
        expect(isStale(makePoi({ last_verified: "2025-11-02" }), "2026-11-02", 12)).toBe(false);
        expect(isStale(makePoi({ last_verified: "2026-10-18" }), "2026-11-02", 12)).toBe(false);
    });

    it("treats a missing or malformed date as stale", () => {
        expect(isStale(makePoi({ last_verified: null }), "2026-11-02", 12)).toBe(true);
        expect(isStale(makePoi({ last_verified: "last year" }), "2026-11-02", 12)).toBe(true);
    });
});

describe("scorePois", () => {
    it("combines the components with the configured weights", () => {
        // I=1, G=0 (friends tags do not match), S=1 (neutral), R=0.6, U=0, C=0.1
        // 0.30*1 + 0.15*0 + 0.15*1 + 0.15*0.6 + 0.15*0 - 0.10*0.1 = 0.53
        const { scores, details } = scorePois([makePoi()], makeProfile(), [], config);
        expect(scores.get("poi_1")).toBeCloseTo(0.53, 9);
        expect(details.get("poi_1")).toMatchObject({ I: 1, G: 0, S: 1, R: 0.6, U: 0, stale: false, pinned: false });
        expect(details.get("poi_1").C).toBeCloseTo(0.1, 9);
    });

    it("clamps negative scores to 0 but keeps the raw value in details", () => {
        const harsh = structuredClone(config);
        harsh.weights = { wi: 0.1, wg: 0.1, ws: 0.1, wr: 0.1, wu: 0.1, wc: 0.5 };
        const poi = makePoi({ tags: ["museum"], price_vnd: 9000000 });
        const { scores, details } = scorePois([poi], makeProfile(), [], harsh);
        expect(scores.get("poi_1")).toBe(0);
        expect(details.get("poi_1").raw).toBeLessThan(0);
    });

    it("keeps every score inside [0, 1]", () => {
        const pois = [
            makePoi({ id: "a", popularity: 1, price_vnd: 1 }),
            makePoi({ id: "b", popularity: 0, tags: [], price_vnd: 99999999 }),
            makePoi({ id: "c", popularity: null, last_verified: "2020-01-01" })
        ];
        const { scores } = scorePois(pois, makeProfile({ wishlist: ["a"] }), [], config);
        for (const value of scores.values()) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
        }
    });

    it("adds wu for wishlist and mustVisit POIs and marks them pinned", () => {
        const base = scorePois([makePoi()], makeProfile(), [], config);
        const wish = scorePois([makePoi()], makeProfile({ wishlist: ["poi_1"] }), [], config);
        const must = scorePois([makePoi()], makeProfile({ mustVisit: ["poi_1"] }), [], config);

        expect(wish.scores.get("poi_1") - base.scores.get("poi_1")).toBeCloseTo(config.weights.wu, 9);
        expect(must.scores.get("poi_1")).toBeCloseTo(wish.scores.get("poi_1"), 9);
        expect(wish.details.get("poi_1").pinned).toBe(true);
        expect(base.details.get("poi_1").pinned).toBe(false);
    });

    it("subtracts the penalty for stale data", () => {
        const fresh = scorePois([makePoi()], makeProfile(), [], config);
        const old = scorePois([makePoi({ last_verified: "2024-01-01" })], makeProfile(), [], config);
        expect(fresh.scores.get("poi_1") - old.scores.get("poi_1")).toBeCloseTo(config.stale.penalty, 9);
        expect(old.details.get("poi_1").stale).toBe(true);
    });

    it("lets Q10 move the score of popular places: yes > few > no", () => {
        const poi = makePoi({ tags: [], popularity: 1, price_vnd: 1000 });
        const profile = (landmarks) => makeProfile({ interests: ["beach"], groupTypes: [], landmarks });
        const score = (landmarks) =>
            scorePois([poi], profile(landmarks), [], config).scores.get("poi_1");
        expect(score("yes")).toBeGreaterThan(score("few"));
        expect(score("few")).toBeGreaterThan(score("no"));
    });

    it("ranks an indoor POI above an outdoor one in a rainy month, and not in a dry one", () => {
        const outdoor = makePoi({ id: "outdoor", tags: ["nature", "outdoor"] });
        const indoor = makePoi({ id: "indoor", tags: ["nature", "indoor"] });

        const wet = scorePois([outdoor, indoor], makeProfile(), [rain(11, 400)], config);
        expect(wet.scores.get("indoor")).toBeGreaterThan(wet.scores.get("outdoor"));

        const dry = scorePois([outdoor, indoor], makeProfile(), [rain(11, 20)], config);
        expect(dry.scores.get("indoor")).toBe(dry.scores.get("outdoor"));
    });

    it("averages S over the months of the trip", () => {
        // 31 Oct and 1 Nov: October has no record (S = 1), November is rainy (S = 0.4).
        const profile = makeProfile({ startDate: "2026-10-31", days: 2 });
        const { details } = scorePois([makePoi()], profile, [rain(11, 400)], config);
        expect(details.get("poi_1").S).toBeCloseTo(0.7, 9);
    });

    it("looks up context by province, so another province does not leak in", () => {
        const record = rain(11, 400, { province_id: "ninh_binh" });
        const { details } = scorePois([makePoi()], makeProfile(), [record], config);
        expect(details.get("poi_1").S).toBe(1);
    });

    it("is deterministic and keeps the input order", () => {
        const pois = [makePoi({ id: "c" }), makePoi({ id: "a" }), makePoi({ id: "b" })];
        const first = scorePois(pois, makeProfile(), [rain(11, 200)], config);
        const second = scorePois(pois, makeProfile(), [rain(11, 200)], config);
        expect([...first.scores.keys()]).toEqual(["c", "a", "b"]);
        expect([...second.scores]).toEqual([...first.scores]);
    });

    it("does not modify its inputs", () => {
        const pois = [makePoi()];
        const profile = makeProfile({ wishlist: ["poi_1"], landmarks: "yes" });
        const records = [rain(11, 400)];
        const copies = structuredClone([pois, profile, records, config]);
        scorePois(pois, profile, records, config);
        expect([pois, profile, records, config]).toEqual(copies);
    });

    it("returns empty maps for no POI", () => {
        const { scores, details } = scorePois([], makeProfile(), [], config);
        expect(scores.size).toBe(0);
        expect(details.size).toBe(0);
    });

    it("throws on an invalid profile instead of guessing", () => {
        const pois = [makePoi()];
        expect(() => scorePois(pois, makeProfile({ budgetVnd: 0 }), [], config)).toThrow();
        expect(() => scorePois(pois, makeProfile({ budgetVnd: "lots" }), [], config)).toThrow();
        expect(() => scorePois(pois, makeProfile({ startDate: "soon" }), [], config)).toThrow();
        expect(() => scorePois(pois, makeProfile({ pace: "warp" }), [], config)).toThrow();
        expect(() => scorePois(pois, makeProfile({ landmarks: "maybe" }), [], config)).toThrow();
        expect(() => scorePois(pois, null, [], config)).toThrow();
        expect(() => scorePois(null, makeProfile(), [], config)).toThrow();
    });
});

describe("ScoreStep", () => {
    it("reads validPois and writes scores and scoreDetails, keeping the rest of the context", () => {
        const ctx = { profile: makeProfile(), validPois: [makePoi()], contextRecords: [], extra: 1 };
        const next = new ScoreStep(config).run(ctx);

        // Khác scorePois gọi trần: ScoreStep có phong bì tham quan nên C đo giá cả nhóm trên phong bì, không trên cả ngân sách.
        const { C } = next.scoreDetails.get("poi_1");
        expect(C).toBeGreaterThan(0);
        expect(next.scores.get("poi_1")).toBeCloseTo(0.54 - 0.1 * C, 9);
        expect(next.scoreDetails.has("poi_1")).toBe(true);
        expect(next.extra).toBe(1);
        expect(ctx.scores).toBeUndefined();
    });

    it("works without contextRecords and with the default config", () => {
        const next = new ScoreStep().run({ profile: makeProfile(), validPois: [makePoi()] });
        expect(next.scores.size).toBe(1);
    });

    it("runs after FilterStep: only the POIs that passed Filter are scored", () => {
        const good = makePoi({ id: "good" });
        const closed = makePoi({ id: "closed", opening_hours: { ...ALL_DAYS, mon: "closed", tue: "closed" } });
        const ctx = { profile: makeProfile(), pois: [good, closed], contextRecords: [] };

        const filtered = new FilterStep().run(ctx);
        const scored = new ScoreStep(config).run(filtered);

        expect([...scored.scores.keys()]).toEqual(["good"]);
        expect(scored.rejected.map((entry) => entry.poiId)).toEqual(["closed"]);
    });
});
