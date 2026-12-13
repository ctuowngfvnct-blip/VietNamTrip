// Tạo app Express nhưng KHÔNG mở cổng (server.js làm việc đó),
// nhờ vậy test dùng được app mà không đụng cổng 3000.
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { loadDataStore } from "./dataStore.js";
import { POI_TYPES } from "../VietNamTrip.Core/filter.js";
import { TripPlannerFacade } from "../VietNamTrip.Core/facade.js";
import {
    JsonProvinceRepository,
    JsonPoiRepository,
    JsonContextRepository,
    JsonEdgeRepository
} from "../VietNamTrip.Core/repository.js";
import { buildShortestPathEdges } from "../VietNamTrip.Core/shortestPaths.js";
import { planWithRelaxation } from "../VietNamTrip.Core/relaxation.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Chỉ những thư mục này được trình duyệt tải về.
// Không bao giờ mở cả ROOT: trong đó có .env.
const PUBLIC_FOLDERS = {
    "/data": "data",
    "/picture": "picture",
    "/src/VietNamTrip.Core": "src/VietNamTrip.Core"
};

// "?province=a,b" -> ["a", "b"]. Không truyền thì trả mảng rỗng.
function toList(value) {
    return [value ?? []]
        .flat()
        .join(",")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

export function createApp(store = loadDataStore(path.join(ROOT, "data"))) {
    const app = express();
    app.use(express.json());

    const provinceIds = new Set(store.provinces.map((p) => p.id));
    const planner = new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(store.provinces ?? []),
        poiRepo: new JsonPoiRepository(store.pois ?? []),
        contextRepo: new JsonContextRepository(store.context ?? []),
        // Thời gian đường ngắn nhất (Dijkstra, task D1); /api/edges vẫn trả dữ liệu gốc.
        edgeRepo: new JsonEdgeRepository(buildShortestPathEdges(store.edges ?? [], store.pois ?? []))
    });

    // ---------- file tĩnh ----------
    app.use(express.static(path.join(ROOT, "web")));
    for (const [url, folder] of Object.entries(PUBLIC_FOLDERS)) {
        app.use(url, express.static(path.join(ROOT, folder)));
    }

    // Trả true (và đã gửi lỗi 404) nếu có ID tỉnh không tồn tại.
    function rejectUnknownProvince(res, ids) {
        const unknown = ids.filter((id) => !provinceIds.has(id));
        if (unknown.length === 0) return false;
        res.status(404).json({ error: `Không có tỉnh: ${unknown.join(", ")}` });
        return true;
    }

    // ---------- API (chỉ đọc) ----------
    app.get("/api/health", (req, res) => res.json({ ok: true }));

    app.get("/api/provinces", (req, res) => res.json(store.provinces));

    app.get("/api/provinces/:id", (req, res) => {
        if (rejectUnknownProvince(res, [req.params.id])) return;
        res.json(store.provinces.find((p) => p.id === req.params.id));
    });

    app.get("/api/pois", (req, res) => {
        const provinces = toList(req.query.province);
        const types = toList(req.query.type);
        if (rejectUnknownProvince(res, provinces)) return;

        const badTypes = types.filter((t) => !POI_TYPES.includes(t));
        if (badTypes.length > 0) {
            return res.status(400).json({ error: `type không hợp lệ: ${badTypes.join(", ")}` });
        }

        res.json(
            store.pois.filter(
                (p) =>
                    (provinces.length === 0 || provinces.includes(p.province_id)) &&
                    (types.length === 0 || types.includes(p.type))
            )
        );
    });

    app.get("/api/edges", (req, res) => res.json(store.edges));

    app.get("/api/context", (req, res) => {
        const provinces = toList(req.query.province);
        if (rejectUnknownProvince(res, provinces)) return;

        let month = null;
        if (req.query.month !== undefined) {
            month = Number(req.query.month);
            if (!Number.isInteger(month) || month < 1 || month > 12) {
                return res.status(400).json({ error: "month phải là số nguyên từ 1 đến 12" });
            }
        }

        res.json(
            store.context.filter(
                (c) =>
                    (provinces.length === 0 || provinces.includes(c.province_id)) &&
                    (month === null || c.month === month)
            )
        );
    });

    app.get("/api/boundaries", (req, res) => res.json(store.boundaries));

    app.get("/api/questionnaire", (req, res) => res.json(store.questionnaire ?? []));

    app.post("/api/plan", (req, res) => {
        const profile = req.body;
        if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
            return res.status(400).json({ error: "Body phải là một JSON object TripProfile" });
        }
        if (!Array.isArray(profile.provinceIds) || profile.provinceIds.length === 0) {
            return res.status(400).json({ error: "provinceIds phải là mảng chứa ít nhất 1 tỉnh" });
        }
        if (rejectUnknownProvince(res, profile.provinceIds)) return;

        try {
            // Thất bại thì nới lỏng theo BR 8.3.2 trước khi bỏ cuộc (A1); vẫn lỗi thì kèm gợi ý ngân sách.
            const result = planWithRelaxation((p) => planner.plan(p), profile, { pois: store.pois ?? [] });
            return res.json({
                ...result,
                scores: Object.fromEntries(result.scores ?? []),
                scoreDetails: Object.fromEntries(result.scoreDetails ?? [])
            });
        } catch (err) {
            return res.status(400).json({ error: err.message });
        }
    });

    // Mọi đường /api khác: trả lỗi dạng JSON.
    app.use("/api", (req, res) => res.status(404).json({ error: "Không có đường dẫn API này" }));

    return app;
}
