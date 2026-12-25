// Luật chơi trên bản đồ: bấm tỉnh nào cũng giải được ngay, không phải mở theo thứ tự.
// Vẫn dùng nguyên game.js và progress.js trong Core; file này chỉ đổi danh sách tỉnh đưa vào.
import { startGame, playMove } from "../src/VietNamTrip.Core/game.js";
import { saveProgress } from "../src/VietNamTrip.Core/progress.js";

// Core chỉ nhận tỉnh có is_demo, nên đánh dấu cả 34 tỉnh (trên bản sao, không sửa dữ liệu gốc).
export function playableProvinces(provinces) {
    return provinces.map((p) => ({ ...p, is_demo: true }));
}

// Core luôn mở sẵn tỉnh đứng đầu danh sách, nên đưa tỉnh vừa bấm lên đầu là chơi được.
export function startProvince(provinces, provinceId, seed) {
    const list = playableProvinces(provinces);
    const chosen = list.filter((p) => p.id === provinceId);
    return startGame([...chosen, ...list.filter((p) => p.id !== provinceId)], provinceId, seed);
}

// Xếp sẵn tranh còn thiếu đúng một nước rồi đi nước đó, để lượt giải nhanh vẫn được Core lưu như thắng thật.
export function quickSolve(gameState) {
    if (!gameState || gameState.isSolved) return gameState;
    return playMove({ ...gameState, puzzle: [1, 2, 3, 4, 5, 6, 7, 0, 8] }, 8);
}

export function resetProgress() {
    saveProgress([], []);
}
