// Pure spatial distance and travel-edge graph helpers shared by Group, Order, Schedule, Attach, and Validate.
// Uses edges.json road times when available and falls back to Haversine estimates when missing/null.

const EARTH_RADIUS_KM = 6371;
const DEFAULT_ROAD_DETOUR_FACTOR = 1.3;
const DEFAULT_AVG_SPEED_KMH = 40;

function toRadians(deg) {
    return (deg * Math.PI) / 180;
}

function hasCoords(poi) {
    return Boolean(
        poi &&
        typeof poi.lat === "number" && Number.isFinite(poi.lat) &&
        typeof poi.lon === "number" && Number.isFinite(poi.lon)
    );
}

/**
 * Great-circle Haversine distance in kilometers between two { lat, lon } points.
 * @param {{lat: number, lon: number}} a
 * @param {{lat: number, lon: number}} b
 * @returns {number}
 */
export function haversineKm(a, b) {
    if (!hasCoords(a) || !hasCoords(b)) return 0;
    const dLat = toRadians(b.lat - a.lat);
    const dLon = toRadians(b.lon - a.lon);
    const lat1 = toRadians(a.lat);
    const lat2 = toRadians(b.lat);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Build canonical undirected edge key between two POI IDs.
 * @param {string} idA
 * @param {string} idB
 */
export function edgePairKey(idA, idB) {
    return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

/**
 * Index undirected edges into a Map for O(1) travel-cost lookups.
 * @param {Array<Object>} [edges]
 * @returns {Map<string, Object>}
 */
export function buildEdgeIndex(edges = []) {
    const index = new Map();
    if (!Array.isArray(edges)) return index;

    for (const edge of edges) {
        if (!edge || typeof edge.from !== "string" || typeof edge.to !== "string") continue;
        if (edge.from === edge.to) continue;
        const key = edgePairKey(edge.from, edge.to);
        const prev = index.get(key);
        const edgeHasMinutes = typeof edge.minutes === "number" && Number.isFinite(edge.minutes);
        if (!prev || (edgeHasMinutes && !(typeof prev.minutes === "number"))) {
            index.set(key, edge);
        }
    }
    return index;
}

/**
 * Estimate travel minutes from straight-line distance when edge time is unavailable.
 * @param {number} km
 * @param {Object} [options]
 */
export function estimateMinutesFromKm(km, options = {}) {
    if (!Number.isFinite(km) || km <= 0) return 0;
    const detour = options.detourFactor ?? DEFAULT_ROAD_DETOUR_FACTOR;
    const speedKmh = options.avgSpeedKmh ?? DEFAULT_AVG_SPEED_KMH;
    return Math.max(1, Math.round(((km * detour) / speedKmh) * 60));
}

/**
 * Return travel { minutes, km, costVnd, estimated } between two POIs.
 * Prefers precomputed edges.json minutes; falls back to Haversine when missing or null.
 * @param {Object} fromPoi
 * @param {Object} toPoi
 * @param {Map<string, Object>} [edgeIndex]
 * @param {Object} [options]
 */
export function getTravelInfo(fromPoi, toPoi, edgeIndex = new Map(), options = {}) {
    if (!fromPoi || !toPoi || fromPoi.id === toPoi.id) {
        return { minutes: 0, km: 0, costVnd: 0, estimated: false };
    }
    const edge = edgeIndex.get(edgePairKey(fromPoi.id, toPoi.id));
    const directKm = hasCoords(fromPoi) && hasCoords(toPoi) ? haversineKm(fromPoi, toPoi) : 0;
    const km = edge && typeof edge.km === "number" && Number.isFinite(edge.km) ? edge.km : Number(directKm.toFixed(2));
    const hasEdgeMin = edge && typeof edge.minutes === "number" && Number.isFinite(edge.minutes);
    const minutes = hasEdgeMin ? edge.minutes : estimateMinutesFromKm(km, options);
    const hasEdgeCost = edge && typeof edge.cost_vnd === "number" && Number.isFinite(edge.cost_vnd);
    const costVnd = hasEdgeCost ? edge.cost_vnd : Math.round(km * (options.vndPerKm ?? 0));
    return { minutes, km, costVnd, estimated: !hasEdgeMin };
}

/**
 * Compute total travel minutes for an ordered stop sequence with optional start/end anchors.
 * @param {Object[]} stops
 * @param {Object|null} startPoi
 * @param {Object|null} endPoi
 * @param {Map<string, Object>} edgeIndex
 * @param {Object} [options]
 */
export function computeRouteMinutes(stops, startPoi, endPoi, edgeIndex = new Map(), options = {}) {
    if (!Array.isArray(stops) || stops.length === 0) {
        return startPoi && endPoi ? getTravelInfo(startPoi, endPoi, edgeIndex, options).minutes : 0;
    }
    let total = startPoi ? getTravelInfo(startPoi, stops[0], edgeIndex, options).minutes : 0;
    for (let i = 0; i < stops.length - 1; i++) {
        total += getTravelInfo(stops[i], stops[i + 1], edgeIndex, options).minutes;
    }
    if (endPoi) {
        total += getTravelInfo(stops[stops.length - 1], endPoi, edgeIndex, options).minutes;
    }
    return total;
}
