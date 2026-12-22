// Khung điều phối pipeline lập lịch trình theo mẫu Facade + Chain of Responsibility (docs/spec.md, mục 2 & 9).
// Giai đoạn 3 nối 3 bước đầu: FilterStep -> ScoreStep -> KnapsackSelector.
// Giai đoạn 4 chỉ cần truyền thêm Group, Order, Schedule, Attach, Validate vào danh sách steps.

import { FilterStep } from "./filter.js";
import { ScoreStep } from "./score.js";
import { KnapsackSelector } from "./knapsackSelector.js";
import { createRepositories } from "./repository.js";
import { createFullPipelineSteps} from "./pipelineSteps.js";
import { buildTrace } from "./trace.js";
import { dedupeWarnings } from "./validate.js";

/**
 * @typedef {Object} PipelineContext
 * @property {Object} profile
 * @property {Object[]} pois
 * @property {Object[]} contextRecords
 * @property {Object[]} [edges]
 * @property {Object[]} [validPois]
 * @property {Object[]} [rejected]
 * @property {Object[]} [warnings]
 * @property {Map<string, number>} [scores]
 * @property {Map<string, Object>} [scoreDetails]
 * @property {Object[]} [selected]
 * @property {Object} [selectionMeta]
 * @property {Object[][]} [days]
 * @property {Object[][]} [orderedDays]
 * @property {Object[][]} [scheduledDays]
 * @property {Object} [tripFrame] - khung chuyến đi (tripFrame.js), Score dựng, Select dùng lại
 * @property {Array<{provinceId: string, days: number}>} [provinceDays]
 * @property {Object} [budgetPlan]
 * @property {Object} [plan]
 * @property {Object} [validation]
 * @property {string} [error]
 * @property {string} [errorReason]
 */

/**
 * @typedef {Object} Step
 * @property {(ctx: PipelineContext) => PipelineContext} run
 */

function stepNameOf(step) {
    return step?.constructor?.name || "AnonymousStep";
}

function collectWarnings(ctx) {
    const filterWarnings = Array.isArray(ctx.warnings) ? ctx.warnings : [];
    const selectWarnings = Array.isArray(ctx.selectionMeta?.warnings)
        ? ctx.selectionMeta.warnings
        : [];
    return dedupeWarnings([...filterWarnings, ...selectWarnings]);
}

function buildResult(ctx, status) {
    // BR 8.3.1: lịch trình không qua Validate thì không bao giờ được trả ra.
    // Thất bại chỉ giữ thông tin chẩn đoán (lỗi, bước hỏng, vi phạm), không có plan hay danh sách điểm đã chọn.
    if (!status.ok) {
        return {
            ...status,
            profile: ctx.profile,
            validPois: ctx.validPois ?? [],
            rejected: ctx.rejected ?? [],
            warnings: collectWarnings(ctx),
            ...(ctx.validation !== undefined && {
                validation: { ok: false, violations: ctx.validation.violations ?? [] }
            })
        };
    }
    return {
        ...status,
        profile: ctx.profile,
        validPois: ctx.validPois ?? [],
        rejected: ctx.rejected ?? [],
        scores: ctx.scores ?? new Map(),
        scoreDetails: ctx.scoreDetails ?? new Map(),
        selected: ctx.selected ?? [],
        selectionMeta: ctx.selectionMeta ?? null,
        warnings: collectWarnings(ctx),
        ...(ctx.days !== undefined && { days: ctx.days }),
        ...(ctx.orderedDays !== undefined && { orderedDays: ctx.orderedDays }),
        ...(ctx.scheduledDays !== undefined && { scheduledDays: ctx.scheduledDays }),
        ...(ctx.plan !== undefined && { plan: ctx.plan }),
        ...(ctx.validation !== undefined && { validation: ctx.validation }),
        ...(ctx.trace && { trace: ctx.trace })
    };
}

// Kiểm tra điều kiện dừng chuỗi sau mỗi bước để không chạy tiếp khi đã vô nghiệm.
function detectStopReason(prevCtx, nextCtx) {
    if (nextCtx.error) {
        return { error: nextCtx.error, reason: nextCtx.errorReason ?? nextCtx.error };
    }
    if (!prevCtx.validPois && Array.isArray(nextCtx.validPois) && nextCtx.validPois.length === 0) {
        return { error: "NO_FEASIBLE_SET", reason: "Không có POI nào qua được bước Filter" };
    }
    if (!prevCtx.selected && Array.isArray(nextCtx.selected) && nextCtx.selected.length === 0) {
        return { error: "NO_FEASIBLE_SET", reason: "Không chọn được POI nào ở bước Select" };
    }
    return null;
}

/**
 * Mặt tiền (Facade) duy nhất để tầng API/UI gọi lập lịch trình.
 * Bên trong chạy tuần tự một chuỗi các Step theo Chain of Responsibility.
 */
export class TripPlannerFacade {
    /**
     * @param {Object} [options]
     * @param {import("./repository.js").IPoiRepository} [options.poiRepo]
     * @param {import("./repository.js").IProvinceRepository} [options.provinceRepo]
     * @param {import("./repository.js").JsonContextRepository} [options.contextRepo]
     * @param {import("./repository.js").IEdgeRepository} [options.edgeRepo]
     * @param {Step[]} [options.steps]
     */
    constructor(options = {}) {
        const defaults =
            options.poiRepo && options.provinceRepo && options.contextRepo
                ? null
                : createRepositories();

        this.provinceRepo = options.provinceRepo ?? defaults.provinceRepo;
        this.poiRepo = options.poiRepo ?? defaults.poiRepo;
        this.contextRepo = options.contextRepo ?? defaults.contextRepo;
        this.edgeRepo = options.edgeRepo ?? defaults?.edgeRepo ?? null;
        this.steps = Array.isArray(options.steps)
            ? [...options.steps]
            : createFullPipelineSteps()
    }

    /**
     * Nối thêm một bước vào cuối chuỗi xử lý (tiện mở rộng ở Giai đoạn 4).
     * @param {Step} step
     * @returns {TripPlannerFacade}
     */
    addStep(step) {
        if (!step || typeof step.run !== "function") {
            throw new TypeError("Step phải có phương thức run(ctx)");
        }
        this.steps.push(step);
        return this;
    }

    /**
     * Chạy toàn bộ chuỗi pipeline cho một TripProfile.
     * @param {Object} profile
     */
    plan(profile) {
        if (!profile || typeof profile !== "object") {
            throw new TypeError("TripPlannerFacade.plan: profile là bắt buộc");
        }

        const provinceIds = Array.isArray(profile.provinceIds) ? profile.provinceIds : [];
        const pois = this.poiRepo.findByProvinces(provinceIds);
        const contextRecords =
            typeof this.contextRepo?.findContextByProvinces === "function"
                ? this.contextRepo.findContextByProvinces(provinceIds)
                : [];
        const edges =
            typeof this.edgeRepo?.findByPoiIds === "function"
                ? this.edgeRepo.findByPoiIds(pois.map((p) => p.id))
                : [];

        let ctx = {
            profile,
            pois,
            contextRecords,
            edges,
            warnings: []
        };

        for (const step of this.steps) {
            const prevCtx = ctx;
            const nextCtx = step.run(ctx);
            if (!nextCtx || typeof nextCtx !== "object") {
                throw new Error(`${stepNameOf(step)}.run() phải trả về PipelineContext`);
            }
            ctx = nextCtx;
            // Lần đầu có plan là bản nháp ngay sau Attach; chụp lại trước khi Validate sửa nó.
            if (!prevCtx.plan && ctx.plan && !ctx.trace) ctx = { ...ctx, trace: buildTrace(ctx) };

            const stop = detectStopReason(prevCtx, ctx);
            if (stop) {
                return buildResult(ctx, {
                    ok: false,
                    error: stop.error,
                    reason: stop.reason,
                    failedAt: stepNameOf(step)
                });
            }
        }

        return buildResult(ctx, { ok: true });
    }
}
