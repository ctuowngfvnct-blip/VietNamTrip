// Logger dùng chung cho Core, API và web (chạy được trên trình duyệt: không import node:*).
// record = { level, scope, event, data, ts } với ts là chuỗi ISO.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function defaultLevel() {
    const env = globalThis.process?.env;
    if (env?.LOG_LEVEL && env.LOG_LEVEL in LEVELS) return env.LOG_LEVEL;
    return env?.VITEST ? "silent" : "info";
}

function consoleSink(record) {
    const data = record.data === undefined ? "" : ` ${JSON.stringify(record.data)}`;
    const line = `[${record.level.toUpperCase()}] ${record.scope} ${record.event}${data}`;
    if (record.level === "error") console.error(line);
    else if (record.level === "warn") console.warn(line);
    else console.log(line);
}

let currentLevel = defaultLevel();
let sink = consoleSink;

/** @param {"debug"|"info"|"warn"|"error"|"silent"} level */
export function setLogLevel(level) {
    if (!(level in LEVELS)) throw new TypeError(`setLogLevel: cấp log không hợp lệ "${level}"`);
    currentLevel = level;
}

/** @param {(record: Object) => void} [fn] bỏ trống để trở lại sink mặc định (console) */
export function setLogSink(fn) {
    sink = typeof fn === "function" ? fn : consoleSink;
}

/** @param {string} scope */
export function createLogger(scope) {
    const emit = (level) => (event, data) => {
        if (LEVELS[level] < LEVELS[currentLevel]) return;
        sink({ level, scope, event, data, ts: new Date().toISOString() });
    };
    return { debug: emit("debug"), info: emit("info"), warn: emit("warn"), error: emit("error") };
}
