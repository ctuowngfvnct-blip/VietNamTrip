// Đọc các file trong data/ MỘT lần lúc server khởi động.
// Sửa file dữ liệu xong thì phải tắt server rồi chạy lại.
import fs from "node:fs";
import path from "node:path";

const FILES = {
    provinces: "provinces.json",
    pois: "pois.json",
    edges: "edges.json",
    context: "context.json",
    boundaries: "boundaries.geojson",
    questionnaire: "questionnaire.json"
};

export function loadDataStore(dataDir) {
    const store = {};
    for (const [key, fileName] of Object.entries(FILES)) {
        const fullPath = path.join(dataDir, fileName);
        try {
            store[key] = JSON.parse(fs.readFileSync(fullPath, "utf8"));
        } catch (err) {
            // Báo rõ file nào hỏng, rồi dừng: không chạy server với dữ liệu thiếu.
            throw new Error(`Không đọc được ${fullPath}: ${err.message}`);
        }
    }
    return store;
}
