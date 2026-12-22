# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

VietNamTrip is a 4-person Data Structures & Algorithms course project: unlock provinces with a sliding puzzle, explore the map, answer a few questions, get an optimised itinerary. The algorithms are the point. Prefer a readable, hand-written algorithm that a member can explain over a library or extra infrastructure. Docs and most comments are in Vietnamese; follow the language of the file you edit.

## Commands

Node >= 20 (CI uses 20), ES modules, no build step and no linter.

```bash
npm ci
npm start                      # http://localhost:3000 (PORT to change)
npm test                       # all Vitest tests
npx vitest run tests/VietNamTrip.Tests/score.test.js   # one file
npx vitest run -t "Held-Karp"                          # tests by name
npm run validate:data:strict   # data/ integrity, warnings also fail
npm run e2e -- --province=lam_dong,ninh_binh           # full pipeline on real data
npm run benchmark              # overwrites docs/benchmark.md
```

CI on pull requests to `main` runs `npm test`, `validate:data:strict`, `e2e`, and `node --check` on `web/map.js` and `web/planner.js`.

The map currently opens every province without the puzzle, because the temporary flag `MO_KHOA_TAT_CA` in `web/map.js` is `true`. The question form always offers all 34. Older notes mention a `?all=1` URL parameter; it no longer exists.

## Git

Agents do not commit, push or open pull requests here. Leave the changes in the working tree and give the member the commands to run. Members work on `feature/...` branches and never push to `main` directly (the reason is in `docs/git-workflow-postmortem.md`).

## Architecture

Three layers: `web/` (browser) -> `src/VietNamTrip.Api/` (thin Express) -> `src/VietNamTrip.Core/` (all logic). The C#-style folder names are historical; everything is JavaScript.

### The pipeline

`TripPlannerFacade.plan(profile)` in `facade.js` runs the steps wired in `pipelineSteps.js`. Each step is a class with `run(ctx) -> ctx`, and later steps read what earlier ones wrote:

Filter -> Score -> Select (0/1 knapsack) -> Group (k-means by day) -> Order (Held-Karp up to 15 stops, otherwise nearest neighbour + 2-opt) -> Schedule -> Attach (meals, lodging, budget and the rest of the 11 plan sections) -> Validate

What is hard to see from any single file:

- **Select over-selects on purpose.** Its knapsack only weighs visit minutes. Travel, meals, stops per day and money are checked in Validate, and the surplus stops are its spares.
- **Validate is a repair loop.** It prunes one stop at a time, re-running Order, Schedule and Attach (and sometimes Group) after each prune, then `restore.js` tries to put pruned stops back. A change to any of those steps therefore also changes what Validate does.
- **A failed plan is never returned.** On failure `facade.js` returns diagnostics only, with no `plan` or `selected`, so callers must handle their absence.
- **Relaxation wraps the facade.** `planWithRelaxation` in `relaxation.js` retries with softer preferences, at most 6 plan calls, and adds budget advice. The API and `npm run e2e` use it; calling the facade directly does not.
- **The pipeline does not see raw `edges.json`.** Dijkstra (`shortestPaths.js`) first replaces the times with shortest paths, in both `createRepositories()` and `app.js`. `/api/edges` still returns the raw data. There are no edges between provinces: `interProvinceTravel.js` estimates those legs, and `travelGraph.js` falls back to Haversine for missing times.
- **Shared rules live in one place.** Pace limits are in `paceConfig.js`, people/room/vehicle multipliers in `budgetRules.js`, score weights in `config/score.json` (they must sum to 1).

### Determinism

The same profile must always give the same plan. Do not use unseeded randomness, and break every tie explicitly, ending with `id` (see `comparePois` in `knapsackSelector.js`).

### Browser code

`web/` has no bundler. It imports Core modules directly through the `/src/VietNamTrip.Core` static route, so a Core module used by `web/` must not import `node:` modules, even indirectly. `repository.js` and `scoreConfig.js` do, so they are server-only.

`index.html` loads `map.js` (map, puzzle) and `planner.js` (questions, results) on the same page. Puzzle progress and wishlist are kept in `localStorage`. When the unlock chain is on, only the `is_demo` provinces take part in it.

The question form is defined in `web/plannerQuestions.js`, while `data/questionnaire.json` feeds the API, `e2e` and the benchmark. Change both together.

### Data

- `data/` is read once when the server starts, so restart it after editing a data file.
- Edges are undirected and stored once per pair. Moving or adding a POI also means updating its edges.
- Do not run `data/generate-edges.js`: it is an early script with a short hardcoded POI list, and it overwrites `edges.json`.

## Tests

A default `new TripPlannerFacade()` loads all 34 provinces and runs Dijkstra on them. Reuse one instance per test file or pass small in-memory repositories. If heavy files time out, run `npx vitest run --fileParallelism=false`.

## Where the rules come from

- `docs/spec.md`: rules and agreed decisions for each step.
- `docs/schema.md`: data formats, `TripProfile`, and what each step reads and writes. Changing it needs team agreement.
- `docs/algorithms.md`: algorithms and complexity.
- `PROGRESS.md`: handover notes, known traps and open questions. (`docs/PROGRESS.md` is a different file, about the puzzle game.)

"BR x.y" in comments refers to the business rules PDF, which is not in this repository.
