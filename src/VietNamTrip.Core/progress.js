const STORAGE_KEY = "vietnamtrip_progress";

// Get demo provinces from API data
function getDemoProvinces(provinces = []) {
    if (!Array.isArray(provinces)) return [];

    return provinces.filter(province => province.is_demo === true);
}


// Get unlocked provinces
export function getUnlockedProvinceIds(
    provinces,
    completedProvinceIds = []
) {
    const demoProvinces = getDemoProvinces(provinces);
    const completed = new Set(completedProvinceIds);
    const unlocked = [];

    if (demoProvinces.length === 0) return unlocked;

    // First demo province is unlocked by default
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


// Check planner gate
export function getPlannerGate(
    provinces,
    completedProvinceIds = []
) {
    const demoProvinces = getDemoProvinces(provinces);

    const unlockedProvinceIds = getUnlockedProvinceIds(
        demoProvinces,
        completedProvinceIds
    );

    const plannerGate = demoProvinces.length;
    const unlockedCount = unlockedProvinceIds.length;
    const open = plannerGate > 0 && unlockedCount >= plannerGate;
    const remaining = Math.max(0, plannerGate - unlockedCount);

    return {
        open,
        unlockedCount,
        remaining,
        plannableProvinceIds: open
            ? unlockedProvinceIds
            : []
    };
}


// Mark a province as completed
export function completeProvince(
    provinceId,
    completedProvinceIds = [],
    provinces = []
) {
    const demoIds = new Set(
        getDemoProvinces(provinces).map(province => province.id)
    );

    if (!demoIds.has(provinceId)) {
        return completedProvinceIds;
    }

    if (completedProvinceIds.includes(provinceId)) {
        return completedProvinceIds;
    }

    return [...completedProvinceIds, provinceId];
}


// Mark a province as explored
export function exploreProvince(
    provinceId,
    exploredProvinceIds = [],
    provinces = []
) {
    const demoIds = new Set(
        getDemoProvinces(provinces).map(province => province.id)
    );

    if (!demoIds.has(provinceId)) {
        return exploredProvinceIds;
    }

    if (exploredProvinceIds.includes(provinceId)) {
        return exploredProvinceIds;
    }

    return [...exploredProvinceIds, provinceId];
}


// Save both completed and explored provinces
export function saveProgress(
    completedProvinceIds,
    exploredProvinceIds = []
) {
    localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
            completedProvinceIds,
            exploredProvinceIds
        })
    );
}


// Filter saved IDs using API demo provinces
function filterDemoIds(ids, provinces) {
    if (!Array.isArray(ids)) return [];

    // Keep backward compatibility when provinces are not provided
    if (!Array.isArray(provinces)) return ids;

    const demoIds = new Set(
        getDemoProvinces(provinces).map(province => province.id)
    );

    return ids.filter(id => demoIds.has(id));
}


// Load completed provinces
export function loadProgress(provinces) {
    const savedProgress = localStorage.getItem(STORAGE_KEY);

    if (!savedProgress) return [];

    try {
        const parsed = JSON.parse(savedProgress);

        // Backward compatibility with the old array format
        const completed = Array.isArray(parsed)
            ? parsed
            : parsed.completedProvinceIds;

        return filterDemoIds(completed, provinces);
    } catch {
        return [];
    }
}


// Load explored provinces
export function loadExploredProgress(provinces) {
    const savedProgress = localStorage.getItem(STORAGE_KEY);

    if (!savedProgress) return [];

    try {
        const parsed = JSON.parse(savedProgress);

        if (Array.isArray(parsed)) return [];

        return filterDemoIds(
            parsed.exploredProvinceIds,
            provinces
        );
    } catch {
        return [];
    }
}
