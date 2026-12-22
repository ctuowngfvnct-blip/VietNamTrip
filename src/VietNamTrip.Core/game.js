
import {
    shufflePuzzle,
    moveTile,
    isPuzzleSolved
} from "./puzzle.js";

import {
    getUnlockedProvinceIds,
    completeProvince,
    exploreProvince,
    saveProgress,
    loadProgress,
    loadExploredProgress
} from "./progress.js";


// Start a game for an unlocked province
export function startGame(provinces, provinceId, seed = 12345) {
    const completedProvinceIds = loadProgress(provinces);
    const exploredProvinceIds = loadExploredProgress(provinces);

    const unlockedProvinceIds = getUnlockedProvinceIds(
        provinces,
        completedProvinceIds
    );

    // Only unlocked demo provinces can be played
    if (!unlockedProvinceIds.includes(provinceId)) {
        return null;
    }

    // Record that this province has been explored
    const explored = exploreProvince(
        provinceId,
        exploredProvinceIds,
        provinces
    );

    saveProgress(completedProvinceIds, explored);

    return {
        provinces,
        provinceId,
        puzzle: shufflePuzzle(seed),
        completedProvinceIds,
        exploredProvinceIds: explored,
        unlockedProvinceIds,
        isSolved: false
    };
}


// Move a tile and check whether the puzzle is solved
export function playMove(gameState, tileIndex) {
    if (!gameState || gameState.isSolved) {
        return gameState;
    }

    const newPuzzle = moveTile(gameState.puzzle, tileIndex);

    // No valid movement
    if (newPuzzle === gameState.puzzle) {
        return gameState;
    }

    // Check whether the puzzle is solved
    if (isPuzzleSolved(newPuzzle)) {
        const completed = completeProvince(
            gameState.provinceId,
            gameState.completedProvinceIds,
            gameState.provinces
        );

        // Save both completed and explored provinces
        saveProgress(
            completed,
            gameState.exploredProvinceIds
        );

        return {
            ...gameState,
            puzzle: newPuzzle,
            completedProvinceIds: completed,
            unlockedProvinceIds: getUnlockedProvinceIds(
                gameState.provinces,
                completed
            ),
            isSolved: true
        };
    }

    return {
        ...gameState,
        puzzle: newPuzzle
    };
}
