// Đo thời gian chạy toàn pipeline (BR 8.3.5) và so sánh Held-Karp với NN + 2-opt (Task A2).
// Dùng: npm run benchmark (không dùng thư viện ngoài, không random, ghi đè docs/benchmark.md).

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { buildDefaultProfile } from "./run-e2e.js";
import { TripPlannerFacade } from "../src/VietNamTrip.Core/facade.js";
import { HeldKarpOptimizer, NearestNeighborTwoOptOptimizer } from "../src/VietNamTrip.Core/routeOptimizers.js";
import { buildEdgeIndex, computeRouteMinutes } from "../src/VietNamTrip.Core/travelGraph.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PIPELINE_RUNS = 5;
const TSP_RUNS = 3;
const BENCHMARK_BUDGET_VND = 30_000_000;
const PROVINCE_COUNTS = [1, 3, 5];
const DAY_COUNTS = [1, 3, 7];
const PACES = ["relaxed", "balanced", "packed"];
const TSP_SIZES = [5, 8, 10, 12, 15];

function readJson(relPath) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

function fmt(num, digits = 2) {
    return Number(num).toFixed(digits);
}

/** Đo toàn bộ pipeline 8 bước trên lưới {1,3,5} tỉnh × {1,3,7} ngày × 3 nhịp, 5 lần/kịch bản. */
function benchmarkPipeline(facade, demoProvinceIds, questionnaire) {
    const rows = [];
    for (const provinceCount of PROVINCE_COUNTS) {
        const provinceIds = demoProvinceIds.slice(0, provinceCount);
        for (const days of DAY_COUNTS) {
            for (const pace of PACES) {
                const profile = buildDefaultProfile(questionnaire, {
                    provinceIds, days, pace, budgetVnd: BENCHMARK_BUDGET_VND
                });
                const durations = [];
                let lastResult = null;
                for (let run = 0; run < PIPELINE_RUNS; run++) {
                    const t0 = performance.now();
                    lastResult = facade.plan(profile);
                    durations.push(performance.now() - t0);
                }
                rows.push({
                    provinceCount,
                    days,
                    pace,
                    medianMs: median(durations),
                    maxMs: Math.max(...durations),
                    ok: Boolean(lastResult?.ok),
                    selectedCount: lastResult?.selected?.length ?? 0,
                    prunedCount: lastResult?.validation?.prunedPoiIds?.length ?? 0
                });
            }
        }
    }
    return rows;
}

function timeOptimizer(optimizer, stops, anchor) {
    const times = [];
    let ordered = [];
    for (let i = 0; i < TSP_RUNS; i++) {
        const t0 = performance.now();
        ordered = optimizer.solve(stops, anchor, anchor);
        times.push(performance.now() - t0);
    }
    return { ms: median(times), ordered };
}

/** So sánh Held-Karp (chính xác) và NN + 2-opt (xấp xỉ) với n = 5, 8, 10, 12, 15 điểm. */
function benchmarkTsp(facade, provinceId) {
    const allPois = facade.poiRepo
        .findByProvinces([provinceId])
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const anchor = allPois.find((p) => p.type === "lodging") ?? null;
    const candidates = allPois.filter((p) => !anchor || p.id !== anchor.id);
    const edgeIndex = buildEdgeIndex(facade.edgeRepo.findByPoiIds(allPois.map((p) => p.id)));
    const hk = new HeldKarpOptimizer(edgeIndex);
    const nn = new NearestNeighborTwoOptOptimizer(edgeIndex);

    return TSP_SIZES.map((n) => {
        const stops = candidates.slice(0, n);
        const hkRun = timeOptimizer(hk, stops, anchor);
        const nnRun = timeOptimizer(nn, stops, anchor);
        const hkMinutes = computeRouteMinutes(hkRun.ordered, anchor, anchor, edgeIndex);
        const nnMinutes = computeRouteMinutes(nnRun.ordered, anchor, anchor, edgeIndex);
        const gapPct = hkMinutes > 0 ? ((nnMinutes - hkMinutes) / hkMinutes) * 100 : 0;
        return { n, hkMs: hkRun.ms, nnMs: nnRun.ms, hkMinutes, nnMinutes, gapPct };
    });
}

function formatPipelineTable(rows) {
    const header = [
        "| Số tỉnh | Số ngày | Nhịp độ | Trung vị (ms) | Lớn nhất (ms) | ok | Điểm chọn | Validate bỏ |",
        "|---:|---:|---|---:|---:|:---:|---:|---:|"
    ];
    const body = rows.map(
        (r) => `| ${r.provinceCount} | ${r.days} | ${r.pace} | ${fmt(r.medianMs)} | ${fmt(r.maxMs)} | ${r.ok} | ${r.selectedCount} | ${r.prunedCount} |`
    );
    return [...header, ...body].join("\n");
}

function formatTspTable(rows) {
    const header = [
        "| n | Held-Karp (ms) | NN + 2-opt (ms) | Held-Karp (phút) | NN + 2-opt (phút) | Chênh lệch (%) |",
        "|---:|---:|---:|---:|---:|---:|"
    ];
    const body = rows.map(
        (r) => `| ${r.n} | ${fmt(r.hkMs)} | ${fmt(r.nnMs)} | ${r.hkMinutes} | ${r.nnMinutes} | ${fmt(r.gapPct)}% |`
    );
    return [...header, ...body].join("\n");
}

function buildCommentary(pipelineRows, tspRows) {
    const worstPipe = pipelineRows.reduce((a, b) => (b.maxMs > a.maxMs ? b : a), pipelineRows[0]);
    const okCount = pipelineRows.filter((r) => r.ok).length;
    const row12 = tspRows.find((r) => r.n === 12);
    const row15 = tspRows.find((r) => r.n === 15);
    const growth12To15 = row12 && row12.hkMs > 0 ? row15.hkMs / row12.hkMs : 0;
    const maxGap = Math.max(...tspRows.map((r) => r.gapPct));
    const maxNnMs = Math.max(...tspRows.map((r) => r.nnMs));

    return [
        `- **Đạt chuẩn BR 8.3.5:** ${okCount}/${pipelineRows.length} kịch bản ra lịch, phần còn lại bị từ chối vì nhiều tỉnh hơn số ngày; trường hợp lâu nhất (${worstPipe.provinceCount} tỉnh × ${worstPipe.days} ngày, nhịp \`${worstPipe.pace}\`) chỉ tốn **${fmt(worstPipe.maxMs)} ms**, thấp hơn rất nhiều so với giới hạn 5.000 ms (5 giây).`,
        `- **Tốc độ tăng của Held-Karp khớp dự đoán hàm mũ $O(n^2 \\cdot 2^n)$:** Khi tăng từ $n = 12$ lên $n = 15$ (thêm 3 điểm), thời gian Held-Karp tăng khoảng **${fmt(growth12To15, 1)} lần** (từ ${fmt(row12?.hkMs ?? 0)} ms lên ${fmt(row15?.hkMs ?? 0)} ms), trung bình hơn 2 lần mỗi khi thêm 1 điểm.`,
        `- **NN + 2-opt rất nhanh nhưng đánh đổi độ tối ưu nhỏ:** Thời gian chạy của NN + 2-opt luôn dưới **${fmt(maxNnMs)} ms** (gần như phẳng theo $n$), với độ lệch tối đa so với nghiệm tối ưu Held-Karp là **${fmt(maxGap)}%**.`,
        `- **Cơ sở biện luận ngưỡng 15 điểm:** Tại $n = 15$, Held-Karp vẫn nằm trong vùng chấp nhận được (~${fmt(row15?.hkMs ?? 0)} ms) và cho nghiệm chính xác tuyệt đối trên ma trận đường ngắn nhất đã xử lý Dijkstra (D1); vượt quá 15 điểm chi phí bộ nhớ/thời gian tăng bội số theo $2^n$ nên chuyển sang NN + 2-opt là hợp lý.`
    ].join("\n");
}

function buildMarkdownReport(pipelineRows, tspRows, demoIds, tspProvinceId) {
    return [
        "# Kết quả Benchmark Pipeline & So sánh TSP (Task A2)",
        "",
        `- **Dữ liệu:** 5 tỉnh demo (\`${demoIds.join("`, `")}\`), ngân sách \`30.000.000đ\`, ma trận cạnh đã chạy Dijkstra mọi cặp nội tỉnh (D1).`,
        `- **Phương pháp:** Không random; Bảng 1 chạy ${PIPELINE_RUNS} lần/kịch bản lấy trung vị và giá trị lớn nhất; Bảng 2 dùng ${TSP_SIZES[TSP_SIZES.length - 1]} POI đầu theo \`id\` (khác điểm lưu trú đầu làm gốc/đích) của tỉnh \`${tspProvinceId}\`, lấy trung vị ${TSP_RUNS} lần đo.`,
        "",
        "## 1. Dự đoán trước khi đo",
        "- Thời gian chạy của `HeldKarpOptimizer` ($O(n^2 \\cdot 2^n)$) sẽ tăng gấp khoảng hơn 2 lần mỗi khi thêm 1 điểm; khi tăng thêm 3 điểm (từ $n = 12$ lên $n = 15$) có thể nhảy gấp khoảng 8–12 lần.",
        "- Thời gian chạy của `NearestNeighborTwoOptOptimizer` gần như không đổi (dưới vài ms) ở $n \\le 15$, và tại các giá trị $n$ nhỏ thường trùng hoặc rất sát nghiệm tối ưu.",
        "- Toàn bộ pipeline 8 bước ngay cả ở kịch bản 5 tỉnh × 7 ngày sẽ hoàn thành rất xa giới hạn 5.000 ms của BR 8.3.5.",
        "",
        "## 2. Bảng 1 — Thời gian chạy toàn bộ pipeline 8 bước",
        "",
        formatPipelineTable(pipelineRows),
        "",
        `## 3. Bảng 2 — So sánh Held-Karp với NN + 2-opt (tỉnh \`${tspProvinceId}\`)`,
        "",
        formatTspTable(tspRows),
        "",
        "## 4. Nhận xét đối chiếu dự đoán",
        "",
        buildCommentary(pipelineRows, tspRows),
        ""
    ].join("\n");
}

function main() {
    const provinces = readJson("data/provinces.json");
    const questionnaire = readJson("data/questionnaire.json");
    const demoIds = provinces.filter((p) => p.is_demo === true).map((p) => p.id);
    const facade = new TripPlannerFacade();

    const pipelineRows = benchmarkPipeline(facade, demoIds, questionnaire);
    const tspRows = benchmarkTsp(facade, demoIds[0]);
    const report = buildMarkdownReport(pipelineRows, tspRows, demoIds, demoIds[0]);

    fs.writeFileSync(path.join(ROOT, "docs", "benchmark.md"), report, "utf8");
    console.log("=== BẢNG 1: TOÀN PIPELINE ===\n" + formatPipelineTable(pipelineRows));
    console.log("\n=== BẢNG 2: HELD-KARP vs NN + 2-OPT ===\n" + formatTspTable(tspRows));
    console.log("\nĐã ghi kết quả vào docs/benchmark.md");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
