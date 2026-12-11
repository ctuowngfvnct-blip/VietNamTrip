const STORAGE_KEY = "vietnamtrip_progress";
export const PLANNER_GATE = 5;


// Only these 5 demo provinces participate in the game
const DEMO_PROVINCE_IDS = [
    "lam_dong",
    "thai_nguyen",
    "bac_ninh",
    "quang_ninh",
    "ninh_binh"
];


// Keep provinces in the required demo order
function getDemoProvinces(provinces) {
    return DEMO_PROVINCE_IDS
        .map(id => provinces.find(p => p.id === id))
        .filter(Boolean);
}
export function getPlannerGate(provinces, completedProvinceIds = []) {
    const unlockedProvinceIds = getUnlockedProvinceIds(
        provinces,
        completedProvinceIds
    );


    const unlockedCount = unlockedProvinceIds.length;
    const open = unlockedCount >= PLANNER_GATE;
    const remaining = Math.max(0, PLANNER_GATE - unlockedCount);


    const plannableProvinceIds = open
        ? unlockedProvinceIds
        : [];


    return {
        open,
        unlockedCount,
        remaining,
        plannableProvinceIds
    };
}
// Get unlocked provinces
export function getUnlockedProvinceIds(provinces, completedProvinceIds = []) {
    const demoProvinces = getDemoProvinces(provinces);
    const completed = new Set(completedProvinceIds);
    const unlocked = [];


    if (demoProvinces.length === 0) return unlocked;


    // Lâm Đồng is unlocked by default
    unlocked.push(demoProvinces[0].id);


    // Completing a province unlocks the next one
    for (let i = 1; i < demoProvinces.length; i++) {
        if (completed.has(demoProvinces[i - 1].id)) {
            unlocked.push(demoProvinces[i].id);
        } else {
            break;
        }
    }


    return unlocked;
}


// Mark a province as completed
export function completeProvince(provinceId, completedProvinceIds = []) {
    if (!DEMO_PROVINCE_IDS.includes(provinceId)) {
        return completedProvinceIds;
    }


    if (completedProvinceIds.includes(provinceId)) {
        return completedProvinceIds;
    }


    return [...completedProvinceIds, provinceId];
}


// Mark a province as explored
export function exploreProvince(provinceId, exploredProvinceIds = []) {
    if (!DEMO_PROVINCE_IDS.includes(provinceId)) {
        return exploredProvinceIds;
    }


    if (exploredProvinceIds.includes(provinceId)) {
        return exploredProvinceIds;
    }


    return [...exploredProvinceIds, provinceId];
}


// Save both completed and explored provinces
export function saveProgress(completedProvinceIds, exploredProvinceIds = []) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
        completedProvinceIds,
        exploredProvinceIds
    }));
}


// Load completed provinces
export function loadProgress() {
    const savedProgress = localStorage.getItem(STORAGE_KEY);


    if (!savedProgress) return [];


    try {
        const parsed = JSON.parse(savedProgress);


        // Backward compatibility with the old array format
        const completed = Array.isArray(parsed)
            ? parsed
            : parsed.completedProvinceIds;


        if (!Array.isArray(completed)) return [];


        return completed.filter(id => DEMO_PROVINCE_IDS.includes(id));
    } catch {
        return [];
    }
}


// Load explored provinces
export function loadExploredProgress() {
    const savedProgress = localStorage.getItem(STORAGE_KEY);


    if (!savedProgress) return [];


    try {
        const parsed = JSON.parse(savedProgress);


        if (Array.isArray(parsed)) return [];


        if (!Array.isArray(parsed.exploredProvinceIds)) return [];


        return parsed.exploredProvinceIds.filter(
            id => DEMO_PROVINCE_IDS.includes(id)
        );
    } catch {
        return [];
    }
}


