// Factory returning the complete 8-step itinerary pipeline for TripPlannerFacade.
// Allows API/tests/UI to wire Filter -> Score -> Select -> Group -> Order -> Schedule -> Attach -> Validate in one call.

import { AttachStep } from "./attach.js";
import { FilterStep } from "./filter.js";
import { GroupStep } from "./group.js";
import { KnapsackSelector } from "./knapsackSelector.js";
import { OrderStep } from "./order.js";
import { ScheduleStep } from "./schedule.js";
import { ScoreStep } from "./score.js";
import { ValidateStep } from "./validate.js";

/**
 * Create all 8 pipeline Step instances in execution order.
 * @param {Object} [options]
 * @param {Object[]} [options.edges]
 * @param {Object} [options.scoreConfig]
 */
export function createFullPipelineSteps(options = {}) {
    const shared = options.edges ? { edges: options.edges } : {};
    return [
        new FilterStep(),
        new ScoreStep(options.scoreConfig),
        new KnapsackSelector(options.selectOptions),
        new GroupStep(shared),
        new OrderStep(shared),
        new ScheduleStep(shared),
        new AttachStep(shared),
        new ValidateStep(shared)
    ];
}
