// Chạy thử toàn luồng từ dữ liệu câu hỏi (Q1-Q6) -> TripProfile -> TripPlannerFacade trên dữ liệu thật.
// Dùng: npm run e2e [-- --province=lam_dong]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TripPlannerFacade } from "../src/VietNamTrip.Core/facade.js";
import { planWithRelaxation } from "../src/VietNamTrip.Core/relaxation.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function buildDefaultProfile(questionnaire, overrides = {}) {
    const profile = {
        mustVisit: [],
        mustAvoid: [],
        accessibility: ["none"],
        landmarks: "few",
        wishlist: []
    };

    for (const q of questionnaire) {
        if (q.default === undefined) continue;
        if (Array.isArray(q.profile_field)) {
            Object.assign(profile, q.default);
        } else {
            profile[q.profile_field] = q.default;
        }
    }

    return { ...profile, ...overrides };
}

function parseProvinceArg(argv) {
    const arg = argv.find((a) => a.startsWith("--province="));
    if (!arg) return null;
    return arg
        .slice("--province=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
    const questionnaire = JSON.parse(
        fs.readFileSync(path.join(root, "data", "questionnaire.json"), "utf8")
    );
    const provinceOverride = parseProvinceArg(process.argv.slice(2));
    const profile = buildDefaultProfile(
        questionnaire,
        provinceOverride ? { provinceIds: provinceOverride } : {}
    );

    const facade = new TripPlannerFacade();
    const result = planWithRelaxation((p) => facade.plan(p), profile, { pois: facade.poiRepo.findAll() });

    console.log("=== VietNamTrip E2E Pipeline ===");
    console.log("Profile:", JSON.stringify(profile));
    console.log(`Trạng thái: ${result.ok ? "OK" : `FAILED (${result.error}: ${result.reason})`}`);
    if (result.relaxations.length > 0) console.log("Đã nới lỏng:", JSON.stringify(result.relaxations));
    if (result.budgetAdvice) console.log("Gợi ý ngân sách:", JSON.stringify(result.budgetAdvice));
    console.log(`POI hợp lệ sau Filter: ${result.validPois.length}, bị loại: ${result.rejected.length}`);
    const selected = result.selected ?? []; // thất bại thì không có selected (BR 8.3.1)
    console.log(`POI được chọn (${selected.length}):`);
    for (const poi of selected) {
        const score = result.scores.get(poi.id)?.toFixed(3) ?? "n/a";
        const mins = poi.visit_minutes?.short ?? 0;
        console.log(`  - [${poi.province_id}] ${poi.name} (${poi.id}) | score=${score} | ${mins} phút`);
    }
    if (result.warnings.length > 0) {
        console.log(`Cảnh báo (${result.warnings.length}):`, result.warnings);
    }

    process.exit(result.ok ? 0 : 1);
}
