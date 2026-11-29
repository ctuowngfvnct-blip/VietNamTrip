import { describe, it, expect } from "vitest";
import {
    loadScoreConfig,
    validateScoreConfig,
    effectiveWeights,
    WEIGHT_KEYS
} from "../../src/VietNamTrip.Core/scoreConfig.js";

function sum(weights) {
    return WEIGHT_KEYS.reduce((total, key) => total + weights[key], 0);
}

describe("loadScoreConfig", () => {
    it("loads config/score.json and its weights sum to 1", () => {
        const config = loadScoreConfig();
        expect(sum(config.weights)).toBeCloseTo(1, 9);
        for (const key of WEIGHT_KEYS) {
            expect(config.weights[key]).toBeGreaterThanOrEqual(0);
        }
    });

    it("has interest and group tables for every Q5 interest and Q4 group", () => {
        const config = loadScoreConfig();
        for (const interest of [
            "nature", "culture", "food", "beach", "adventure",
            "spiritual", "photography", "wellness", "nightlife", "shopping"
        ]) {
            expect(config.interestTags[interest]?.length).toBeGreaterThan(0);
        }
        for (const group of ["solo", "couple", "friends", "family", "children", "seniors", "pets"]) {
            expect(config.groupTags[group]?.length).toBeGreaterThan(0);
        }
    });
});

describe("validateScoreConfig", () => {
    it("rejects weights that do not sum to 1", () => {
        const config = structuredClone(loadScoreConfig());
        config.weights.wi = 0.9;
        expect(() => validateScoreConfig(config)).toThrow(/sum to 1/);
    });

    it("rejects a missing or negative weight", () => {
        const missing = structuredClone(loadScoreConfig());
        delete missing.weights.wc;
        expect(() => validateScoreConfig(missing)).toThrow(/wc/);

        const negative = structuredClone(loadScoreConfig());
        negative.weights.wc = -0.1;
        negative.weights.wi += 0.2;
        expect(() => validateScoreConfig(negative)).toThrow(/wc/);
    });

    it("rejects missing sections", () => {
        const config = structuredClone(loadScoreConfig());
        delete config.poisPerDay;
        expect(() => validateScoreConfig(config)).toThrow(/poisPerDay/);

        expect(() => validateScoreConfig(null)).toThrow();
    });
});

describe("effectiveWeights (Q10)", () => {
    const config = loadScoreConfig();

    it("keeps the weights unchanged for 'few'", () => {
        const weights = effectiveWeights(config, "few");
        for (const key of WEIGHT_KEYS) {
            expect(weights[key]).toBeCloseTo(config.weights[key], 9);
        }
    });

    it("raises wr for 'yes' and lowers it for 'no', and still sums to 1", () => {
        const yes = effectiveWeights(config, "yes");
        const no = effectiveWeights(config, "no");
        expect(yes.wr).toBeGreaterThan(config.weights.wr);
        expect(no.wr).toBeLessThan(config.weights.wr);
        expect(sum(yes)).toBeCloseTo(1, 9);
        expect(sum(no)).toBeCloseTo(1, 9);
    });

    it("defaults to 'few' and rejects unknown answers", () => {
        expect(effectiveWeights(config)).toEqual(effectiveWeights(config, "few"));
        expect(() => effectiveWeights(config, "maybe")).toThrow();
    });

    it("does not change the loaded config", () => {
        const before = structuredClone(config.weights);
        effectiveWeights(config, "yes");
        expect(config.weights).toEqual(before);
    });
});
