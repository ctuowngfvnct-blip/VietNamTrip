import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    vi
} from "vitest";


import {
    getUnlockedProvinceIds,
    getPlannerGate,
    completeProvince,
    saveProgress,
    loadProgress,
    loadExploredProgress
} from "../../src/VietNamTrip.Core/progress.js";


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


const provinces = [
    { id: "lam_dong", name: "Lam Dong", is_demo: true },
    { id: "thai_nguyen", name: "Thai Nguyen", is_demo: true },
    { id: "bac_ninh", name: "Bac Ninh", is_demo: true },
    { id: "quang_ninh", name: "Quang Ninh", is_demo: true },
    { id: "ninh_binh", name: "Ninh Binh", is_demo: true }
];

describe("Province Progress Tests", () => {


    it("should unlock Lam Dong by default", () => {
        const unlocked = getUnlockedProvinceIds(provinces);


        expect(unlocked).toEqual(["lam_dong"]);
    });


    it("should unlock Thai Nguyen after completing Lam Dong", () => {
        const unlocked = getUnlockedProvinceIds(
            provinces,
            ["lam_dong"]
        );


        expect(unlocked).toEqual([
            "lam_dong",
            "thai_nguyen"
        ]);
    });


    it("should unlock Bac Ninh after completing Thai Nguyen", () => {
        const unlocked = getUnlockedProvinceIds(
            provinces,
            ["lam_dong", "thai_nguyen"]
        );


        expect(unlocked).toEqual([
            "lam_dong",
            "thai_nguyen",
            "bac_ninh"
        ]);
    });


    it("should unlock all five provinces after completing the previous ones", () => {
        const unlocked = getUnlockedProvinceIds(
            provinces,
            [
                "lam_dong",
                "thai_nguyen",
                "bac_ninh",
                "quang_ninh"
            ]
        );


        expect(unlocked).toEqual([
            "lam_dong",
            "thai_nguyen",
            "bac_ninh",
            "quang_ninh",
            "ninh_binh"
        ]);
    });


    it("should not unlock the next province before completing the current one", () => {
        const unlocked = getUnlockedProvinceIds(provinces, []);


        expect(unlocked).toEqual(["lam_dong"]);
    });


    it("should add a completed province", () => {
        const completed = completeProvince("lam_dong", [], provinces);


        expect(completed).toEqual(["lam_dong"]);
    });


    it("should not add a province twice", () => {
        const completed = completeProvince(
            "lam_dong",
            ["lam_dong"],
            provinces
        );


        expect(completed).toEqual(["lam_dong"]);
    });


    it("should save and load completed provinces", () => {
        const completed = ["lam_dong", "thai_nguyen"];


        saveProgress(completed);


        const loaded = loadProgress();


        expect(loaded).toEqual(completed);
    });


    it("should save and load explored provinces", () => {
        saveProgress(
            ["lam_dong"],
            ["lam_dong", "thai_nguyen"]
        );


        expect(loadExploredProgress()).toEqual([
            "lam_dong",
            "thai_nguyen"
        ]);
    });


    it("should return an empty array when no progress is saved", () => {
        expect(loadProgress()).toEqual([]);
    });


    it("should return an empty array when saved data is invalid", () => {
        localStorage.setItem(
            "vietnamtrip_progress",
            "invalid-json"
        );


        expect(loadProgress()).toEqual([]);
    });


    it("should return an empty array when saved data has no completed provinces", () => {
        localStorage.setItem(
            "vietnamtrip_progress",
            JSON.stringify({ progress: "hello" })
        );


        expect(loadProgress()).toEqual([]);
    });
});

describe("Planner Gate Tests", () => {
    it("should keep planner closed when no province is completed", () => {
        const result = getPlannerGate(provinces, []);
        expect(result.open).toBe(false);
        expect(result.unlockedCount).toBe(1);
        expect(result.remaining).toBe(4);
        expect(result.plannableProvinceIds).toEqual([]);
    });

    it("should open planner when four provinces are completed", () => {
        const result = getPlannerGate(
            provinces,
            [
                "lam_dong",
                "thai_nguyen",
                "bac_ninh",
                "quang_ninh"
            ]
        );
        expect(result.open).toBe(true);
        expect(result.unlockedCount).toBe(5);
        expect(result.remaining).toBe(0);
        expect(result.plannableProvinceIds).toEqual([
            "lam_dong",
            "thai_nguyen",
            "bac_ninh",
            "quang_ninh",
            "ninh_binh"
        ]);
    });
    it("should open planner when all five provinces are completed", () => {
        const result = getPlannerGate(
            provinces,
            [
                "lam_dong",
                "thai_nguyen",
                "bac_ninh",
                "quang_ninh",
                "ninh_binh"
            ]
        );
        expect(result.open).toBe(true);
        expect(result.unlockedCount).toBe(5);
        expect(result.remaining).toBe(0);
        expect(result.plannableProvinceIds).toEqual([
            "lam_dong",
            "thai_nguyen",
            "bac_ninh",
            "quang_ninh",
            "ninh_binh"
        ]);
    });
    it("should ignore duplicate completed province IDs", () => {
        const result = getPlannerGate(
            provinces,
            ["lam_dong", "lam_dong", "thai_nguyen"]
        );
        expect(result.unlockedCount).toBe(3);
        expect(result.remaining).toBe(2);
    });
    it("should ignore unknown province IDs", () => {
        const result = getPlannerGate(
            provinces,
            ["lam_dong", "unknown_province"]
        );
        expect(result.unlockedCount).toBe(2);
        expect(result.remaining).toBe(3);
    });
});


