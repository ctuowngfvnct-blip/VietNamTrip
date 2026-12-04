// Loads and checks the Score settings (config/score.json).
// Weights live in a config file so the team can tune them without a code change (BR 8.1).

import { fileURLToPath } from "node:url";
import { readJsonFile } from "./adapters/jsonFileReader.js";

export const WEIGHT_KEYS = ["wi", "wg", "ws", "wr", "wu", "wc"];
const PACES = ["relaxed", "balanced", "packed"];
const LANDMARK_CHOICES = ["yes", "few", "no"];
const REQUIRED_SECTIONS = ["neutral", "stale", "weather", "interestTags", "groupTags"];
const SUM_TOLERANCE = 1e-6;

export const DEFAULT_CONFIG_PATH = fileURLToPath(
    new URL("../../config/score.json", import.meta.url)
);

function isNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

function validateWeights(weights) {
    if (!weights || typeof weights !== "object") {
        throw new Error("Score config: weights is missing");
    }
    let sum = 0;
    for (const key of WEIGHT_KEYS) {
        if (!isNumber(weights[key]) || weights[key] < 0) {
            throw new Error(`Score config: weight ${key} must be a number >= 0`);
        }
        sum += weights[key];
    }
    if (Math.abs(sum - 1) > SUM_TOLERANCE) {
        throw new Error(`Score config: weights must sum to 1 (got ${sum})`);
    }
}

function validateMultipliersAndPace(config) {
    for (const choice of LANDMARK_CHOICES) {
        const factor = config.landmarkMultiplier?.[choice];
        if (!isNumber(factor) || factor <= 0) {
            throw new Error(`Score config: landmarkMultiplier.${choice} must be a number > 0`);
        }
    }
    for (const pace of PACES) {
        const perDay = config.poisPerDay?.[pace];
        if (!isNumber(perDay) || perDay <= 0) {
            throw new Error(`Score config: poisPerDay.${pace} must be a number > 0`);
        }
    }
}

// Throws a readable error when the config cannot be used. Returns the config when it is fine.
export function validateScoreConfig(config) {
    if (!config || typeof config !== "object") {
        throw new TypeError("Score config must be an object");
    }
    validateWeights(config.weights);
    validateMultipliersAndPace(config);
    for (const section of REQUIRED_SECTIONS) {
        if (!config[section] || typeof config[section] !== "object") {
            throw new Error(`Score config: ${section} is missing`);
        }
    }
    return config;
}

export function loadScoreConfig(path = DEFAULT_CONFIG_PATH, readJson = readJsonFile) {
    return validateScoreConfig(readJson(path));
}

// Q10 (landmark tour) changes wr: "yes" raises it, "no" lowers it.
// The weights are renormalized afterwards so they still sum to 1.
export function effectiveWeights(config, landmarks = "few") {
    const factor = config.landmarkMultiplier[landmarks];
    if (factor === undefined) {
        throw new Error(`landmarks must be one of ${LANDMARK_CHOICES.join(", ")}: ${landmarks}`);
    }

    const raw = { ...config.weights, wr: config.weights.wr * factor };
    const total = WEIGHT_KEYS.reduce((sum, key) => sum + raw[key], 0);

    const weights = {};
    for (const key of WEIGHT_KEYS) weights[key] = raw[key] / total;
    return weights;
}
