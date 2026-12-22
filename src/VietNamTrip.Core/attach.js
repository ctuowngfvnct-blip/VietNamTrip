// Step 7 of the pipeline: Attach (docs/spec.md, section 8; docs/schema.md, section 9.2).
// Produces the 11 mandatory itinerary sections using MinHeap Top-K and PrefixTrie.

import { buildBackupSection, buildFoodSection, buildGuideAndContext, buildHealthcareSection } from "./attachSections.js";
import { computeHeadcountFactors, computeLodgingNights, isLodgingChargedDay, normalizeLodgingNightsMode } from "./budgetRules.js";
import { estimateInterProvinceTransfer, resolveDayAnchor } from "./interProvinceTravel.js";
import { buildExplainReason } from "./explain.js";
import { PrefixTrie } from "./spatialStructures.js";
import { buildEdgeIndex, getTravelInfo } from "./travelGraph.js";

function buildRouteAndTransport(orderedDays, scheduledDays, edgeIndex, options, scheduleMeta = null) {
    const route = [];
    const transport = [];
    for (let i = 0; i < scheduledDays.length; i++) {
        const stops = scheduledDays[i];
        const lodging = orderedDays[i]?.lodging ?? null;
        const meta = scheduleMeta?.days?.[i];
        const transfer = meta?.interProvinceTransfer ?? meta?.hotelTransfer ?? (
            i > 0
                ? estimateInterProvinceTransfer(
                    resolveDayAnchor(orderedDays[i - 1], scheduledDays[i - 1], true),
                    resolveDayAnchor(orderedDays[i], stops, false)
                )
                : null
        );
        const localSegments = [];
        let prev = lodging;
        for (const s of stops) {
            // Buổi tối là một vòng riêng: ban ngày về khách sạn đã, rồi mới đi tiếp từ đó.
            if (s.evening && lodging && prev !== lodging) {
                localSegments.push({ from: prev.id, to: lodging.id, ...getTravelInfo(prev, lodging, edgeIndex, options) });
                prev = lodging;
            }
            if (prev) localSegments.push({ from: prev.id, to: s.poi.id, ...getTravelInfo(prev, s.poi, edgeIndex, options) });
            prev = s.poi;
        }
        if (lodging && stops.length > 0) {
            localSegments.push({ from: prev.id, to: lodging.id, ...getTravelInfo(prev, lodging, edgeIndex, options) });
        }
        const transferKey = transfer?.isHotelTransfer ? "hotelTransfer" : "interProvinceTransfer";
        const segments = transfer ? [{ ...transfer }, ...localSegments] : localSegments;
        const localTravelMinutes = orderedDays[i]?.travelMinutes ?? localSegments.reduce((a, b) => a + b.minutes, 0);
        route.push({
            day: i + 1,
            lodgingId: lodging?.id ?? null,
            stopIds: stops.map((s) => s.poi.id),
            travelMinutes: localTravelMinutes,
            ...(transfer && { [transferKey]: transfer, transferMinutes: transfer.minutes })
        });
        transport.push({
            day: i + 1,
            segments,
            totalMinutes: segments.reduce((a, b) => a + b.minutes, 0),
            totalKm: Number(segments.reduce((a, b) => a + b.km, 0).toFixed(2)),
            totalCostVnd: segments.reduce((a, b) => a + b.costVnd, 0),
            ...(transfer && { [transferKey]: transfer })
        });
    }
    return { route, transport };
}

function buildActivitiesSection(scheduledDays, scoreDetails, profile = null) {
    return scheduledDays.map((stops, idx) => ({
        day: idx + 1,
        stops: stops.map((s) => {
            const detail = scoreDetails?.get(s.poi.id);
            const reason = buildExplainReason(s.poi, detail, s, profile);
            return {
                poiId: s.poi.id,
                name: s.poi.name,
                provinceId: s.poi.province_id,
                arrive: s.arrive,
                depart: s.depart,
                waitMinutes: s.waitMinutes,
                priceVnd: s.poi.price_vnd ?? 0,
                tags: s.poi.tags ?? [],
                closedViolation: s.closedViolation,
                ...(s.evening && { evening: true }),
                explainReason: reason
            };
        })
    }));
}

function buildLodgingSection(orderedDays, profile = {}) {
    const { rooms } = computeHeadcountFactors(profile);
    const totalDays = orderedDays.length;
    return orderedDays.map((d, idx) => {
        const charged = isLodgingChargedDay(idx, totalDays, profile);
        const unitPrice = d.lodging?.price_vnd ?? 0;
        const lodging = charged && d.lodging
            ? { id: d.lodging.id, name: d.lodging.name, provinceId: d.lodging.province_id, priceVnd: unitPrice }
            : null;
        return {
            day: idx + 1,
            lodging,
            rooms: lodging ? rooms : 0,
            nightsCharged: lodging ? 1 : 0,
            totalVnd: lodging ? unitPrice * rooms : 0
        };
    });
}

function buildBudgetSection(scheduledDays, food, lodging, transport, profile) {
    const { headcount, rooms, vehicles } = computeHeadcountFactors(profile);
    const lodgingNightsMode = normalizeLodgingNightsMode(profile);
    const nights = computeLodgingNights(scheduledDays.length, profile);
    const perDay = scheduledDays.map((stops, idx) => {
        const activitiesVnd = stops.reduce((sum, s) => sum + (s.poi.price_vnd ?? 0), 0) * headcount;
        const foodVnd = (food[idx]?.meals ?? []).reduce((sum, m) => sum + (m.chosen?.priceVnd ?? 0), 0) * headcount;
        const lodgingVnd = lodging[idx]?.totalVnd ?? ((lodging[idx]?.lodging?.priceVnd ?? 0) * rooms);
        const transportVnd = (transport[idx]?.totalCostVnd ?? 0) * vehicles;
        return { day: idx + 1, activitiesVnd, foodVnd, lodgingVnd, transportVnd, totalVnd: activitiesVnd + foodVnd + lodgingVnd + transportVnd };
    });
    const totalVnd = perDay.reduce((sum, d) => sum + d.totalVnd, 0);
    const budgetVnd = profile?.budgetVnd ?? Infinity;
    return {
        budgetVnd,
        headcount,
        rooms,
        vehicles,
        nights,
        lodgingNightsMode,
        totalVnd,
        remainingVnd: Number.isFinite(budgetVnd) ? budgetVnd - totalVnd : null,
        withinBudget: totalVnd <= budgetVnd,
        perDay
    };
}

/** Build an accent-insensitive PrefixTrie over all POIs for place autocomplete. */
export function buildPoiSearchTrie(pois = []) {
    const trie = new PrefixTrie();
    for (const poi of pois) {
        if (poi?.name) trie.insertWordSuffixes(poi.name, { id: poi.id, name: poi.name, provinceId: poi.province_id, type: poi.type });
    }
    return trie;
}

/**
 * Assemble all 11 itinerary sections from scheduled stops and supporting POI pools.
 * @param {Object} input
 */
export function attachItinerary(input) {
    const { scheduledDays = [], orderedDays = [], pois = [], edges = [], contextRecords = [], profile = {}, scoreDetails = null, scheduleMeta = null, options = {} } = input;
    const edgeIndex = buildEdgeIndex(edges);
    const poiPool = pois.length > 0 ? pois : scheduledDays.flat().map((s) => s.poi);
    const { route, transport } = buildRouteAndTransport(orderedDays, scheduledDays, edgeIndex, options, scheduleMeta);
    const activities = buildActivitiesSection(scheduledDays, scoreDetails, profile);
    const food = buildFoodSection(scheduledDays, orderedDays, poiPool, edgeIndex, options, scheduleMeta, profile);
    const lodging = buildLodgingSection(orderedDays, profile);
    const healthcare = buildHealthcareSection(orderedDays, scheduledDays, poiPool, edgeIndex, options);
    const backup = buildBackupSection(scheduledDays, poiPool, edgeIndex, options);
    const { context, practicalGuide, souvenirs } = buildGuideAndContext(scheduledDays, poiPool, contextRecords, profile, scoreDetails, { orderedDays, edgeIndex, options });
    const budget = buildBudgetSection(scheduledDays, food, lodging, transport, profile);

    return {
        plan: { route, activities, food, lodging, transport, healthcare, budget, context, backup, practicalGuide, souvenirs },
        warnings: [...healthcare.warnings, ...backup.warnings]
    };
}

/** Pipeline step wrapper for Attach (docs/spec.md, section 9). */
export class AttachStep {
    constructor(options = {}) {
        this.options = options;
    }

    run(ctx) {
        const { plan, warnings } = attachItinerary({
            scheduledDays: ctx.scheduledDays,
            orderedDays: ctx.orderedDays,
            pois: ctx.validPois?.length ? ctx.validPois : ctx.pois,
            edges: ctx.edges ?? this.options.edges ?? [],
            contextRecords: ctx.contextRecords ?? [],
            profile: ctx.profile,
            scoreDetails: ctx.scoreDetails ?? null,
            scheduleMeta: ctx.scheduleMeta ?? null,
            options: { ...this.options, budgetPlan: ctx.budgetPlan ?? null }
        });
        return { ...ctx, plan, attachWarnings: warnings, warnings: [...(ctx.warnings ?? []), ...warnings] };
    }
}
