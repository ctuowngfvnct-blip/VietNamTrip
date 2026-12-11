
export const WISHLIST_KEY = "vietnamtrip_wishlist";
const MAX_WISHLIST_SIZE = 30;

const listeners = new Set();

function info(event, details) {
    console.info(event, details);
}

function warn(event, details) {
    console.warn(event, details);
}

function notifyListeners(ids) {
    for (const listener of listeners) {
        listener([...ids]);
    }
}

// Read the wishlist from localStorage
export function loadWishlist() {
    try {
        const saved = localStorage.getItem(WISHLIST_KEY);

        if (!saved) {
            return [];
        }

        const parsed = JSON.parse(saved);

        if (!Array.isArray(parsed)) {
            return [];
        }

        return [...new Set(
            parsed.filter(id => typeof id === "string" && id.length > 0)
        )].slice(0, MAX_WISHLIST_SIZE);
    } catch {
        warn("wishlist.corrupt_storage");
        return [];
    }
}

// Save wishlist to localStorage
export function saveWishlist(poiIds) {
    if (!Array.isArray(poiIds)) {
        return [];
    }

    const ids = [...new Set(
        poiIds.filter(id => typeof id === "string" && id.length > 0)
    )].slice(0, MAX_WISHLIST_SIZE);

    try {
        localStorage.setItem(WISHLIST_KEY, JSON.stringify(ids));
    } catch {
        // Keep the current data if storage is unavailable
    }

    return ids;
}

// Add or remove a POI from the wishlist
export function toggleStar(poiId, current = loadWishlist()) {
    const wishlist = [...new Set(
        (Array.isArray(current) ? current : [])
            .filter(id => typeof id === "string" && id.length > 0)
    )];

    if (typeof poiId !== "string" || poiId.length === 0) {
        return wishlist;
    }

    const starredIds = new Set(wishlist);
    let starred;

    if (starredIds.has(poiId)) {
        starredIds.delete(poiId);
        starred = false;
    } else {
        if (starredIds.size >= MAX_WISHLIST_SIZE) {
            warn("wishlist.limit", { size: starredIds.size });
            return wishlist;
        }

        starredIds.add(poiId);
        starred = true;
    }

    const updatedWishlist = saveWishlist([...starredIds]);

    info("wishlist.toggled", {
        poiId,
        starred,
        size: updatedWishlist.length
    });

    notifyListeners(updatedWishlist);

    return updatedWishlist;
}

// Check whether a POI is starred
export function isStarred(poiId, current = loadWishlist()) {
    return Array.isArray(current) && current.includes(poiId);
}

// Subscribe to wishlist changes
export function subscribeWishlist(listener) {
    if (typeof listener !== "function") {
        throw new TypeError("listener must be a function");
    }

    listeners.add(listener);

    return function unsubscribe() {
        listeners.delete(listener);
    };
}

// Convert starred POIs into the profile wishlist
export function toProfileWishlist(
    wishlistIds = [],
    plannableProvinceIds = [],
    pois = []
) {
    if (
        !Array.isArray(wishlistIds) ||
        !Array.isArray(plannableProvinceIds) ||
        !Array.isArray(pois)
    ) {
        return [];
    }

    const selectedProvinces = new Set(plannableProvinceIds);
    const starredIds = new Set(wishlistIds);

    return [...new Set(
        pois
            .filter(poi =>
                poi &&
                typeof poi.id === "string" &&
                starredIds.has(poi.id) &&
                selectedProvinces.has(poi.province_id)
            )
            .map(poi => poi.id)
    )].sort();
}
