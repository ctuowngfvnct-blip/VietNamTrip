// Ghi lại bản nháp đầu tiên (trước khi Validate sửa) để trang hậu trường giải thích được "vì sao ra kết quả này".
// Chỉ đọc context, không ảnh hưởng tới lịch trình.

import { buildEdgeIndex, computeRouteMinutes } from "./travelGraph.js";

const sumOf = (rows, key) => rows.reduce((total, r) => total + (r[key] ?? 0), 0);

function draftDays(ctx) {
    const edgeIndex = buildEdgeIndex(ctx.edges ?? []);
    const provinceOf = ctx.provinceDays?.flatMap((s) => Array(s.days).fill(s.provinceId)) ?? [];
    return ctx.orderedDays.map((d, i) => {
        const meta = ctx.scheduleMeta?.days?.[i] ?? {};
        const unordered = [...(ctx.days?.[i] ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1));
        return {
            day: d.day,
            provinceId: provinceOf[i] ?? d.stops[0]?.province_id ?? null,
            stops: d.stops.map((p) => p.name),
            evening: d.evening ? { name: d.evening.name, arrive: ctx.scheduledDays?.[i]?.at(-1)?.arrive ?? null, returnTime: meta.evening?.returnTime ?? null } : null,
            lodging: d.lodging ? { name: d.lodging.name, priceVnd: d.lodging.price_vnd ?? 0 } : null,
            algorithm: d.algorithm,
            estimatedMinutes: ctx.groupMeta?.clusterTravelMinutes?.[i] ?? null,
            travelMinutes: d.travelMinutes,
            unorderedMinutes: unordered.length > 0 ? computeRouteMinutes(unordered, d.lodging, d.lodging, edgeIndex) : 0,
            startTime: meta.startTime ?? null,
            returnTime: meta.returnTime ?? null,
            visitMinutes: meta.totalVisitMinutes ?? 0,
            waitMinutes: meta.totalWaitMinutes ?? 0,
            spanMinutes: meta.totalSpanMinutes ?? 0,
            limitMinutes: meta.effectiveMaxActiveMinutes ?? 0,
            closed: meta.closedViolations ?? 0,
            transferMinutes: meta.interProvinceTransfer?.minutes ?? 0,
            hotelTransferMinutes: meta.hotelTransfer?.minutes ?? 0
        };
    });
}

/** O(m + d) ngoài phần dựng chỉ mục cạnh. Trả null nếu chuỗi bước chưa chạy tới Attach. */
export function buildTrace(ctx) {
    if (!ctx.plan || !Array.isArray(ctx.orderedDays)) return null;
    const perDay = ctx.plan.budget?.perDay ?? [];
    return {
        provinceDays: ctx.provinceDays?.map(({ provinceId, days, zone }) => ({ provinceId, days, hotels: zone?.hotels.map((h) => h.name) ?? [] })) ?? null,
        budgetPlan: ctx.budgetPlan ?? null,
        unreachable: [...(ctx.tripFrame?.unreachable ?? [])],
        draft: {
            days: draftDays(ctx),
            money: {
                activitiesVnd: sumOf(perDay, "activitiesVnd"),
                foodVnd: sumOf(perDay, "foodVnd"),
                lodgingVnd: sumOf(perDay, "lodgingVnd"),
                transportVnd: sumOf(perDay, "transportVnd"),
                totalVnd: ctx.plan.budget?.totalVnd ?? 0
            }
        }
    };
}
