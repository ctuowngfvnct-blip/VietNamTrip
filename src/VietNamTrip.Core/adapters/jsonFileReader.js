// Infrastructure adapter for reading JSON configuration files from disk.
import fs from "node:fs";

/**
 * Read and parse a UTF-8 JSON file.
 * @param {string} filePath
 * @returns {any}
 */
export function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
