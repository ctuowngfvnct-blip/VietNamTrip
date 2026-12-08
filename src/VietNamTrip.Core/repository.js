// Lớp đọc dữ liệu JSON từ thư mục data/ cho pipeline lập lịch trình (docs/spec.md, mục 9).
// Tách interface (JSDoc + lớp cơ sở) khỏi phần đọc file để dễ thay nguồn dữ liệu hoặc mock khi test.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildShortestPathEdges } from "./shortestPaths.js";

export const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../data", import.meta.url));

/**
 * @typedef {Object} Province
 * @property {string} id
 * @property {string} name
 * @property {string} terrain_primary
 * @property {string|null} [terrain_secondary]
 * @property {string} map_color
 * @property {number[]} center
 * @property {number[]} bbox
 * @property {string} puzzle_image
 * @property {boolean} is_demo
 */

/**
 * @typedef {Object} Poi
 * @property {string} id
 * @property {string} name
 * @property {string} province_id
 * @property {string} type
 * @property {number|null} lat
 * @property {number|null} lon
 * @property {Object|null} opening_hours
 * @property {number|null} price_vnd
 * @property {string[]} tags
 */

/**
 * @typedef {Object} ContextRecord
 * @property {string} province_id
 * @property {number} month
 */

/**
 * @typedef {Object} Edge
 * @property {string} from
 * @property {string} to
 * @property {number} minutes
 * @property {number} km
 * @property {number} cost_vnd
 */

/**
 * Giao diện kho dữ liệu tỉnh (IProvinceRepository).
 * @interface
 */
export class IProvinceRepository {
    /** @returns {Province[]} */
    findAll() {
        throw new Error("IProvinceRepository.findAll() chưa được cài đặt");
    }

    /**
     * @param {string} id
     * @returns {Province|null}
     */
    findById(id) {
        throw new Error("IProvinceRepository.findById() chưa được cài đặt");
    }
}

/**
 * Giao diện kho dữ liệu POI (IPoiRepository).
 * @interface
 */
export class IPoiRepository {
    /** @returns {Poi[]} */
    findAll() {
        throw new Error("IPoiRepository.findAll() chưa được cài đặt");
    }

    /**
     * @param {string[]} provinceIds
     * @returns {Poi[]}
     */
    findByProvinces(provinceIds) {
        throw new Error("IPoiRepository.findByProvinces() chưa được cài đặt");
    }
}

function readJsonArray(filePath) {
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (err) {
        throw new Error(`Không đọc được ${filePath}: ${err.message}`);
    }
    if (!Array.isArray(parsed)) {
        throw new Error(`Dữ liệu trong ${filePath} phải là một mảng JSON`);
    }
    return parsed;
}

function normalizeIdSet(ids) {
    if (!Array.isArray(ids)) return new Set();
    return new Set(ids.filter((id) => typeof id === "string" && id.trim() !== ""));
}

/**
 * Kho dữ liệu gốc đọc mảng JSON một lần và lưu cache trong bộ nhớ.
 * Có thể truyền trực tiếp mảng dữ liệu khi viết unit test để không cần đọc đĩa.
 */
class JsonArraySource {
    /** @param {string|Array<Object>} source */
    constructor(source) {
        if (Array.isArray(source)) {
            this._cache = source;
            this._filePath = null;
        } else if (typeof source === "string" && source.trim() !== "") {
            this._cache = null;
            this._filePath = source;
        } else {
            throw new TypeError("Nguồn dữ liệu repository phải là đường dẫn file hoặc mảng");
        }
    }

    _getAll() {
        if (this._cache === null) {
            this._cache = readJsonArray(this._filePath);
        }
        return this._cache;
    }
}

/** Đọc danh sách tỉnh từ data/provinces.json. */
export class JsonProvinceRepository extends IProvinceRepository {
    /** @param {string|Province[]} [source] */
    constructor(source = path.join(DEFAULT_DATA_DIR, "provinces.json")) {
        super();
        this._source = new JsonArraySource(source);
    }

    /** @returns {Province[]} */
    findAll() {
        return [...this._source._getAll()];
    }

    /**
     * @param {string} id
     * @returns {Province|null}
     */
    findById(id) {
        if (typeof id !== "string" || id === "") return null;
        return this._source._getAll().find((province) => province.id === id) ?? null;
    }
}

/** Đọc danh sách địa điểm (POI) từ data/pois.json. */
export class JsonPoiRepository extends IPoiRepository {
    /** @param {string|Poi[]} [source] */
    constructor(source = path.join(DEFAULT_DATA_DIR, "pois.json")) {
        super();
        this._source = new JsonArraySource(source);
    }

    /** @returns {Poi[]} */
    findAll() {
        return [...this._source._getAll()];
    }

    /**
     * @param {string[]} provinceIds
     * @returns {Poi[]}
     */
    findByProvinces(provinceIds) {
        const wanted = normalizeIdSet(provinceIds);
        if (wanted.size === 0) return [];
        return this._source._getAll().filter((poi) => wanted.has(poi.province_id));
    }
}

/**
 * Giao diện kho dữ liệu cạnh di chuyển giữa các POI (IEdgeRepository).
 * @interface
 */
export class IEdgeRepository {
    /** @returns {Edge[]} */
    findAll() {
        throw new Error("IEdgeRepository.findAll() chưa được cài đặt");
    }

    /**
     * @param {string[]} poiIds
     * @returns {Edge[]}
     */
    findByPoiIds(poiIds) {
        throw new Error("IEdgeRepository.findByPoiIds() chưa được cài đặt");
    }
}

/** Đọc dữ liệu thời tiết/mùa vụ theo tỉnh và tháng từ data/context.json cho ScoreStep. */
export class JsonContextRepository {
    /** @param {string|ContextRecord[]} [source] */
    constructor(source = path.join(DEFAULT_DATA_DIR, "context.json")) {
        this._source = new JsonArraySource(source);
    }

    /** @returns {ContextRecord[]} */
    findAll() {
        return [...this._source._getAll()];
    }

    /**
     * @param {string[]} provinceIds
     * @returns {ContextRecord[]}
     */
    findContextByProvinces(provinceIds) {
        const wanted = normalizeIdSet(provinceIds);
        if (wanted.size === 0) return [];
        return this._source._getAll().filter((record) => wanted.has(record.province_id));
    }
}

/** Đọc danh sách cạnh di chuyển từ data/edges.json cho các bước Group/Order/Schedule. */
export class JsonEdgeRepository extends IEdgeRepository {
    /** @param {string|Edge[]} [source] */
    constructor(source = path.join(DEFAULT_DATA_DIR, "edges.json")) {
        super();
        this._source = new JsonArraySource(source);
    }

    /** @returns {Edge[]} */
    findAll() {
        return [...this._source._getAll()];
    }

    /**
     * Trả về các cạnh có cả hai đầu nằm trong danh sách poiIds.
     * @param {string[]} poiIds
     * @returns {Edge[]}
     */
    findByPoiIds(poiIds) {
        const wanted = normalizeIdSet(poiIds);
        if (wanted.size === 0) return [];
        return this._source._getAll().filter((edge) => wanted.has(edge.from) && wanted.has(edge.to));
    }
}

/**
 * Tạo trọn bộ repository đọc từ một thư mục dữ liệu (mặc định là data/).
 * @param {string} [dataDir]
 */
export function createRepositories(dataDir = DEFAULT_DATA_DIR) {
    // Đọc ngay POI và cạnh để thay thời gian đi thẳng bằng đường ngắn nhất (Dijkstra, task D1).
    const pois = readJsonArray(path.join(dataDir, "pois.json"));
    const rawEdges = readJsonArray(path.join(dataDir, "edges.json"));
    return {
        provinceRepo: new JsonProvinceRepository(path.join(dataDir, "provinces.json")),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(path.join(dataDir, "context.json")),
        edgeRepo: new JsonEdgeRepository(buildShortestPathEdges(rawEdges, pois))
    };
}
