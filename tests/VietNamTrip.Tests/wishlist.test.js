
import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    vi
} from "vitest";

import {
    loadWishlist,
    saveWishlist,
    toggleStar,
    isStarred,
    subscribeWishlist,
    toProfileWishlist
} from "../../src/VietNamTrip.Core/wishlist.js";

beforeEach(() => {
    const storage = new Map();

    vi.stubGlobal("localStorage", {
        setItem(key, value) {
            storage.set(key, String(value));
        },

        getItem(key) {
            return storage.has(key) ? storage.get(key) : null;
        },

        removeItem(key) {
            storage.delete(key);
        },

        clear() {
            storage.clear();
        }
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("Wishlist Tests", () => {

    // Test 1: Empty wishlist
    it("should return an empty array when wishlist is empty", () => {
        expect(loadWishlist()).toEqual([]);
    });

    // Test 2: Add a POI
    it("should add a POI to wishlist", () => {
        const result = toggleStar("puppy_farm");

        expect(result).toContain("puppy_farm");
        expect(isStarred("puppy_farm")).toBe(true);
    });

    // Test 3: Remove a POI
    it("should remove a POI when it is starred again", () => {
        toggleStar("puppy_farm");
        toggleStar("puppy_farm");

        expect(isStarred("puppy_farm")).toBe(false);
        expect(loadWishlist()).toEqual([]);
    });

    // Test 4: Save and load wishlist
    it("should save and load wishlist", () => {
        toggleStar("puppy_farm");
        toggleStar("vuon_hoa_da_lat");

        expect(loadWishlist()).toEqual([
            "puppy_farm",
            "vuon_hoa_da_lat"
        ]);
    });

    // Test 5: Corrupt storage
    it("should return an empty array when saved wishlist is invalid JSON", () => {
        localStorage.setItem(
            "vietnamtrip_wishlist",
            "invalid-json"
        );

        expect(loadWishlist()).toEqual([]);
    });

    // Test 6: Remove duplicate IDs when loading
    it("should remove duplicate IDs when loading wishlist", () => {
        localStorage.setItem(
            "vietnamtrip_wishlist",
            JSON.stringify([
                "puppy_farm",
                "puppy_farm",
                "vuon_hoa_da_lat"
            ])
        );

        expect(loadWishlist()).toEqual([
            "puppy_farm",
            "vuon_hoa_da_lat"
        ]);
    });

    // Test 7: Maximum 30 POIs
    it("should not allow more than 30 starred POIs", () => {
        for (let i = 1; i <= 31; i++) {
            toggleStar(`poi_${i}`);
        }

        expect(loadWishlist()).toHaveLength(30);
        expect(isStarred("poi_31")).toBe(false);
    });

    // Test 8: Only selected provinces
    it("should only return starred POIs from selected provinces", () => {
        const wishlistIds = [
            "poi_a",
            "poi_b",
            "poi_c"
        ];

        const plannableProvinceIds = [
            "lam_dong",
            "thai_nguyen"
        ];

        const pois = [
            { id: "poi_a", province_id: "lam_dong" },
            { id: "poi_b", province_id: "thai_nguyen" },
            { id: "poi_c", province_id: "bac_ninh" }
        ];

        const result = toProfileWishlist(
            wishlistIds,
            plannableProvinceIds,
            pois
        );

        expect(result).toEqual(["poi_a", "poi_b"]);
    });

    // Test 9: Remove duplicate IDs from profile wishlist
    it("should remove duplicate IDs from profile wishlist", () => {
        const result = toProfileWishlist(
            ["poi_a", "poi_a", "poi_b"],
            ["lam_dong"],
            [
                { id: "poi_a", province_id: "lam_dong" },
                { id: "poi_b", province_id: "lam_dong" }
            ]
        );

        expect(result).toEqual(["poi_a", "poi_b"]);
    });

    // Test 10: No POIs in selected provinces
    it("should return an empty array when no POIs belong to selected provinces", () => {
        const result = toProfileWishlist(
            ["poi_a"],
            ["thai_nguyen"],
            [
                { id: "poi_a", province_id: "lam_dong" }
            ]
        );

        expect(result).toEqual([]);
    });

    // Test 11: Save wishlist and remove duplicates
    it("should save wishlist and remove duplicate IDs", () => {
        const result = saveWishlist([
            "poi_a",
            "poi_a",
            "poi_b"
        ]);

        expect(result).toEqual(["poi_a", "poi_b"]);
        expect(loadWishlist()).toEqual(["poi_a", "poi_b"]);
    });

    // Test 12: Notify listeners
    it("should notify listeners when wishlist changes", () => {
        const listener = vi.fn();

        subscribeWishlist(listener);

        toggleStar("poi_a");

        expect(listener).toHaveBeenCalledWith(["poi_a"]);
    });

    // Test 13: Unsubscribe listener
    it("should stop notifying after unsubscribe", () => {
        const listener = vi.fn();

        const unsubscribe = subscribeWishlist(listener);

        toggleStar("poi_a");
        unsubscribe();
        toggleStar("poi_b");

        expect(listener).toHaveBeenCalledTimes(1);
    });

    // Test 14: Remove nonexistent POI IDs
    it("should remove nonexistent POI IDs from profile wishlist", () => {
        const result = toProfileWishlist(
            ["poi_a", "poi_missing"],
            ["lam_dong"],
            [
                { id: "poi_a", province_id: "lam_dong" }
            ]
        );

        expect(result).toEqual(["poi_a"]);
    });

    // Test 15: Sort profile wishlist
    it("should sort profile wishlist by POI ID", () => {
        const result = toProfileWishlist(
            ["poi_c", "poi_a", "poi_b"],
            ["lam_dong"],
            [
                { id: "poi_c", province_id: "lam_dong" },
                { id: "poi_a", province_id: "lam_dong" },
                { id: "poi_b", province_id: "lam_dong" }
            ]
        );

        expect(result).toEqual(["poi_a", "poi_b", "poi_c"]);
    });

});
