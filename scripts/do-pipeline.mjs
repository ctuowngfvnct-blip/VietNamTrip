// Khám sức khoẻ tám bước qua đúng cổng POST /api/plan. Chỉ đọc, không sửa dữ liệu.
//   npm run health              304 chuyến (34 tỉnh + 4 tổ hợp, x ngày x người x ngân sách)
//   npm run health -- --quick   chỉ 5 tỉnh demo và các tổ hợp
//   npm run health -- --json    in thêm số dạng JSON (dán vào web/pipelineHealthData.js)
// Thước đo nằm ở web/pipelineHealth.js, dùng chung với trang hậu trường.
import fs from "node:fs";
import { createApp } from "../src/VietNamTrip.Api/app.js";
import {
    DEMO_PROVINCES, HEALTH_ROWS, buildDefaultProfile, createHealth, formatHealth, healthCases, recordRun, summarizeHealth
} from "../web/pipelineHealth.js";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const questionnaire = read("questionnaire.json");
const provinces = process.argv.includes("--quick") ? DEMO_PROVINCES : read("provinces.json").map((p) => p.id);

const server = createApp().listen(0);
await new Promise((resolve) => server.once("listening", resolve));
const url = `http://127.0.0.1:${server.address().port}/api/plan`;
const health = createHealth();
for (const c of healthCases(provinces)) {
    const t0 = performance.now();
    const res = await fetch(url, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(buildDefaultProfile(questionnaire, c))
    });
    const result = await res.json();
    recordRun(health, c, result, performance.now() - t0, res.status);
}
server.close();
server.closeAllConnections();

const summary = summarizeHealth(health);
console.log(`Đã thử ${summary.runs} chuyến, lỗi HTTP ${summary.httpErrors}\n`);
for (const row of HEALTH_ROWS) {
    console.log(`${(row.sub ? "  - " : "") + row.label}`.padEnd(42), formatHealth(row, summary).padStart(9), row.goal ? `  (mục tiêu ${row.goal})` : "");
}
console.log("\nLý do Validate bỏ điểm:", summary.reasons, "\nLý do từ chối:", summary.failCodes);
if (health.examples.length) console.log("\nVí dụ hỏng:\n  " + health.examples.join("\n  "));
if (process.argv.includes("--json")) console.log(JSON.stringify(summary));
if (summary.badOk > 0 || summary.httpErrors > 0) process.exitCode = 1;
