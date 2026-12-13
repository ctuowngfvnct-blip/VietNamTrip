# VietNamTrip Data Schema

## 1. Purpose

This document defines the data structure used by the VietNamTrip project. The schema is shared by all team members and should not be changed without team agreement.

## 2. provinces.json

Each element represents one province.

| Field               | Type                | Required | Description                                                                                                   |
|---------------------|---------------------|----------|---------------------------------------------------------------------------------------------------------------|
| `id`                | String              | Yes      | Unique province ID, lowercase, without Vietnamese accents, using underscores between words (e.g. `lam_dong`). |
| `name`              | String              | Yes      | Province name displayed to users, with Vietnamese accents.                                                    |
| `terrain_primary`   | String              | Yes      | Primary terrain: `forest`, `coast`, `island`, `delta`, `mountain`, `urban`, or `karst`.                       |
| `terrain_secondary` | String or null      | No       | Secondary terrain type.                                                                                       |
| `map_color`         | String              | Yes      | Hex color used when the province is unlocked, e.g. `#2E7D4F`.                                                 |
| `center`            | Array of numbers    | Yes      | Map center coordinates in `[latitude, longitude]` order.                                                      |
| `bbox`              | Array of numbers    | Yes      | Bounding box in `[minLon, minLat, maxLon, maxLat]` order.                                                     |
| `puzzle_image`      | String              | Yes      | Path to the image used by the 3×3 puzzle.                                                                     |
| `is_demo`           | Boolean             | Yes      | Whether the province belongs to the seven-province demo set.                                                  |
| `source`            | String              | Yes      | Source of the province data.                                                                                  |
| `last_verified`     | String (YYYY-MM-DD) | Yes      | Date the data was last verified.                                                                              |

## 3. pois.json

Each element represents a point of interest (POI).

| Field           | Type                | Required    | Description                                                                                                     |
|-----------------|---------------------|-------------|-----------------------------------------------------------------------------------------------------------------|
| `id`            | String              | Yes         | Unique POI ID.                                                                                                  |
| `name`          | String              | Yes         | Name of the point of interest.                                                                                  |
| `province_id`   | String              | Yes         | ID of the province containing this POI; must exist in `provinces.json`.                                         |
| `type`          | String              | Yes         | One of `attraction`, `restaurant`, `lodging`, `hospital`, `pharmacy`, `transport_hub`, `shop`, or `experience`. |
| `lat`           | Number              | Yes         | Latitude of the POI; must be within the province bounding box.                                                  |
| `lon`           | Number              | Yes         | Longitude of the POI; must be within the province bounding box.                                                 |
| `opening_hours` | Object              | Yes         | Opening hours for `mon` through `sun`; each value is a time range such as `07:00-17:00` or `closed`.            |
| `visit_minutes` | Object              | Conditional | Required for attractions; contains `short` and `long` visit durations in minutes.                               |
| `price_vnd`     | Positive number     | Yes         | Price in Vietnamese dong (VND).                                                                                 |
| `tags`          | Array of strings    | Yes         | Descriptive tags, e.g. `indoor`, `outdoor`, `family-friendly`, `step-free`, `vegetarian-friendly`.              |
| `difficulty`    | String or null      | Conditional | Required for attractions; one of `easy`, `moderate`, `hard`, or `null`.                                         |
| `popularity`    | Number from 0 to 1  | No          | Popularity value used by the scoring system.                                                                    |
| `source`        | String              | Yes         | Source of the POI information.                                                                                  |
| `last_verified` | String (YYYY-MM-DD) | Yes         | Date the POI data was last verified.                                                                            |

Prices and opening hours older than 12 months must be flagged for review.

## 4. edges.json

Each element represents an undirected connection between two POIs. Each connection is stored only once.

| Field      | Type   | Description                                   |
|------------|--------|-----------------------------------------------|
| `from`     | String | ID of the starting POI.                       |
| `to`       | String | ID of the connected POI.                      |
| `minutes`  | Number | Travel time between the two POIs, in minutes. |
| `km`       | Number | Distance between the two POIs, in kilometers. |
| `cost_vnd` | Number | Travel cost in Vietnamese dong (VND).         |

## 5. context.json

Each element represents contextual information for one province in one month.

| Field              | Type                 | Description                                      |
|--------------------|----------------------|--------------------------------------------------|
| `province_id`      | String               | ID of the province; must match `provinces.json`. |
| `month`            | Integer from 1 to 12 | Month represented by the record.                 |
| `avg_temp_c`       | Number               | Average temperature in degrees Celsius.          |
| `rain_mm`          | Number               | Rainfall in millimeters.                         |
| `season`           | String               | Season information.                              |
| `storm_flood_risk` | String or number     | Storm and flood risk information.                |
| `crowd_level`      | String               | Crowd level information.                         |
| `price_level`      | String               | Price level information.                         |

## 6. boundaries.geojson

This file contains province boundaries in standard GeoJSON format.

- Each feature represents one province.
- `properties.id` must match the corresponding `id` in `provinces.json`.
- `geometry` must use `Polygon` or `MultiPolygon`.
- Boundary data must come from a suitable geographic source.

## 7. Data validation rules

1. All IDs must be consistent across related files.
2. Every `province_id` in `pois.json` and `context.json` must exist in `provinces.json`.
3. Every POI must have a `source` and `last_verified` date.
4. POI coordinates must be within the province bounding box.
5. POI prices must be positive.
6. Popularity must be between 0 and 1 when provided.
7. Each edge must connect valid POI IDs and must be stored only once.
8. Province boundary IDs must match province IDs exactly.
9. Changes to this schema require team agreement.
10. `questionnaire.json` must define valid questions Q1–Q6 whose `profile_field` values map to `TripProfile`.
11. Each province needs the essential POI groups of BR-11.1: at least 10 POIs, 2 `lodging`, 3 `restaurant` and 1 `hospital`. Missing in an `is_demo` province is an error; elsewhere a warning (error with `--strict`).
12. POI coordinates must fall inside the province polygon in `boundaries.geojson`, not only its bounding box. Points up to 500 m outside are accepted, because the boundaries are simplified. A point inside another province's polygon is an error; a point inside no province (sea, bay) is flagged for review.
13. Two POIs with different names less than 100 m apart are flagged for review (possible duplicate entered under two names).
14. `config/score.json` must load (weights sum to 1, same check the app runs at startup), `poisPerDay` must increase from relaxed to packed, factors must lie in 0–1, every option of Q4/Q5/Q6 must have an entry, and every tag it lists should be carried by at least one POI.

To move a POI, use `node scripts/move-poi.js <poi_id> <lat> <lon> [--write]`: it updates the coordinates and recomputes only the edges of that POI. Do not regenerate the whole `edges.json`.

## 8. questionnaire.json

`data/questionnaire.json` is an array of question objects (`Q1`–`Q6`) used by the game/UI to collect user input and build `TripProfile`.

| Field           | Type                        | Required    | Description                                                                                          |
|-----------------|-----------------------------|-------------|------------------------------------------------------------------------------------------------------|
| `id`            | String                      | Yes         | Unique question ID (`Q1`..`Q6`).                                                                     |
| `step`          | Integer                     | Yes         | Display order (`1`..`6`).                                                                            |
| `title`         | String                      | Yes         | Question label displayed to the user.                                                                |
| `type`          | String                      | Yes         | One of `trip_dates`, `number`, `province_select`, `group_count`, `multi_select`, or `single_select`. |
| `required`      | Boolean                     | Yes         | Whether the question must be answered before running the pipeline.                                   |
| `profile_field` | String or Array of strings  | Yes         | Target `TripProfile` field(s) populated by this question.                                            |
| `min`           | Number                      | No          | Minimum numeric value (when applicable).                                                             |
| `max`           | Number                      | No          | Maximum numeric value (when applicable).                                                             |
| `max_select`    | Integer                     | No          | Maximum number of selections for `multi_select` (e.g. `3` for `interests`).                          |
| `default`       | Any                         | No          | Default value used when optional or quick-running the pipeline.                                      |
| `options`       | Array of `{ value, label }` | Conditional | Required for `single_select`, `multi_select`, or `group_count`.                                      |

Mapping from Q1–Q6 to `TripProfile`:
- `Q1` → `days` (1–14) and `startDate` (`YYYY-MM-DD`)
- `Q2` → `budgetVnd` (positive number, VND)
- `Q3` → `provinceIds` (array of unlocked province IDs from `provinces.json`)
- `Q4` → `groupTypes` (array from `solo`, `couple`, `friends`, `family`, `children`, `seniors`, `pets`) and `headcount` (integer ≥ 1)
- `Q5` → `interests` (array of 1–3 interest keys matching `config/score.json`)
- `Q6` → `pace` (`relaxed`, `balanced`, or `packed`; default `balanced`)

## 9. Pipeline Input/Output Contract

All pipeline steps follow `Step.run(ctx) -> ctx` via `TripPlannerFacade.plan(profile)` (see `docs/spec.md`).

### 9.1 Input: `TripProfile`

| Field           | Type                                  | Required | Default      | Source         |
|-----------------|---------------------------------------|----------|--------------|----------------|
| `days`          | Integer (1–14)                        | Yes      | —            | Q1             |
| `startDate`     | String (`YYYY-MM-DD`)                 | Yes      | —            | Q1             |
| `budgetVnd`     | Number (> 0)                          | Yes      | —            | Q2             |
| `provinceIds`   | Array of strings                      | Yes      | —            | Q3             |
| `groupTypes`    | Array of strings                      | Yes      | `[]`         | Q4             |
| `headcount`     | Integer (≥ 1)                         | Yes      | `1`          | Q4             |
| `interests`     | Array of strings (max 3)              | Yes      | `[]`         | Q5             |
| `pace`          | `"relaxed" \| "balanced" \| "packed"` | No       | `"balanced"` | Q6             |
| `mustVisit`     | Array of POI IDs                      | No       | `[]`         | Explorer / Q14 |
| `mustAvoid`     | Array of POI IDs                      | No       | `[]`         | Explorer / Q14 |
| `accessibility` | Array of strings                      | No       | `["none"]`   | Q11            |
| `allergies`     | Array of strings                      | No       | `[]`         | Q9             |
| `dietary`       | Array of strings                      | No       | `[]`         | Q9             |
| `landmarks`     | `"yes" \| "few" \| "no"`              | No       | `"few"`      | Q10            |
| `wishlist`      | Array of POI IDs                      | No       | `[]`         | Explorer       |

### 9.2 Shared `PipelineContext` & Step Contracts

Initial context created by `TripPlannerFacade`:
- `profile`: `TripProfile`
- `pois`: `Poi[]` (loaded via `poiRepo.findByProvinces(profile.provinceIds)`)
- `contextRecords`: `ContextRecord[]` (loaded via `contextRepo.findContextByProvinces(profile.provinceIds)`)
- `edges`: `Edge[]` (loaded via `edgeRepo.findByPoiIds(...)` or all edges from `edges.json`)
- `warnings`: `Warning[]`

Each step reads previous fields and writes its own output:

| # | Step                        | Reads                                                         | Writes                                                                                                                                                            |
|---|-----------------------------|---------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1 | Filter (`FilterStep`)       | `pois`, `profile`                                             | `validPois`, `rejected`, `warnings`                                                                                                                               |
| 2 | Score (`ScoreStep`)         | `validPois`, `profile`, `contextRecords`                      | `scores` (`Map<poiId, number>`), `scoreDetails`                                                                                                                   |
| 3 | Select (`KnapsackSelector`) | `validPois`, `scores`, `profile`                              | `selected`, `selectionMeta`                                                                                                                                       |
| 4 | Group                       | `selected`, `profile`, `edges`                                | `days` (`Poi[][]`)                                                                                                                                                |
| 5 | Order                       | `days`, `edges`, `pois` (lodging)                             | `orderedDays` (ordered stops per day)                                                                                                                             |
| 6 | Schedule                    | `orderedDays`, `profile`, `edges`                             | `scheduledDays` (`{ poi, arrive, depart, waitMinutes }[]`)                                                                                                        |
| 7 | Attach                      | `scheduledDays`, `pois`, `edges`, `contextRecords`, `profile` | `plan` (11 itinerary sections: `route`, `activities`, `food`, `lodging`, `transport`, `healthcare`, `budget`, `context`, `backup`, `practicalGuide`, `souvenirs`) |
| 8 | Validate                    | `plan`, `profile`                                             | `validation` (`{ ok, violations }`)                                                                                                                               |

### 9.3 Output: `FacadeResult`

- On success: `{ ok: true, profile, validPois, rejected, scores, scoreDetails, selected, selectionMeta, warnings, days?, orderedDays?, scheduledDays?, plan? }`
- On failure: `{ ok: false, error, reason, failedAt, ...partialContextFields }` (e.g. `error: "NO_FEASIBLE_SET"`).