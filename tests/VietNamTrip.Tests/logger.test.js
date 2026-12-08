import { describe, it, expect, afterEach } from "vitest";
import { createLogger, setLogLevel, setLogSink } from "../../src/VietNamTrip.Core/logger.js";

function capture() {
    const records = [];
    setLogSink((r) => records.push(r));
    return records;
}

function logAllLevels(log) {
    log.debug("e.debug");
    log.info("e.info");
    log.warn("e.warn");
    log.error("e.error");
}

afterEach(() => {
    setLogSink();
    setLogLevel("silent");
});

describe("logger", () => {
    it("(chạy đầu tiên) mặc định silent khi chạy dưới Vitest và báo lỗi khi cấp không hợp lệ", () => {
        const records = capture();
        createLogger("test").error("e.error");
        expect(records).toEqual([]);
        expect(() => setLogLevel("verbose")).toThrow(TypeError);
    });

    it("chỉ ghi record có cấp >= cấp hiện tại", () => {
        const records = capture();
        setLogLevel("warn");
        logAllLevels(createLogger("test"));
        expect(records.map((r) => r.level)).toEqual(["warn", "error"]);

        setLogLevel("debug");
        logAllLevels(createLogger("test"));
        expect(records).toHaveLength(6);
    });

    it("cấp silent không ghi gì", () => {
        const records = capture();
        setLogLevel("silent");
        logAllLevels(createLogger("test"));
        expect(records).toEqual([]);
    });

    it("sink nhận đúng record { level, scope, event, data, ts }", () => {
        const records = capture();
        setLogLevel("info");
        createLogger("facade").info("pipeline.step_done", { step: "FilterStep", ms: 3 });

        expect(records).toHaveLength(1);
        const [r] = records;
        expect(r).toMatchObject({
            level: "info",
            scope: "facade",
            event: "pipeline.step_done",
            data: { step: "FilterStep", ms: 3 }
        });
        expect(new Date(r.ts).toISOString()).toBe(r.ts);
    });
});
