# Báo cáo sửa lỗi logic thuật toán & kiểm thử — Đợt 1 (`fix/algo-logic` → `main`)

> Tài liệu tổng hợp toàn bộ các lỗi logic thuật toán đã khắc phục trong đợt 1 trên nhánh `fix/algo-logic` (tách từ `main` commit `7814b3b`), phương pháp/công cụ kiểm thử đã dùng, kết quả xác minh thực tế, và các hạng mục còn lại cho đợt tiếp theo.

---

## 1. Tổng quan đợt sửa lỗi

| # | Nhóm lỗi | Mức độ | Trạng thái | Commit chính |
|---|---|---|---|---|
| **1** | Ăn uống đè lịch tham quan, chọn quán cà phê cho bữa chính & lặp quán qua nhiều ngày | Rất cao | **Đã fix** | `82a89f1` |
| **2** | Vượt trần `poisPerDay` & chưa tính `bufferRatio` trong `Schedule` | Rất cao | **Đã fix** | `cd91159` |
| **2b** *(biên)* | Ngày rỗng bị `dinner.chosen === null` & lệch `+15` phút giờ ăn tối | Cao | **Đã fix** | `bfa9077` |
| **3** | Warning "ma" lưu tồn sau `Validate` & trùng lặp warning trong `ctx.warnings` | Cao | **Đã fix** | `72c5227` |
| **4** | Chi phí chưa nhân `headcount`/phòng/xe, chuyến 1 ngày vẫn tính phòng & lệch cận dưới ngân sách | Cao | **Đã fix** | `0efb761` |
| **4b** *(biên)* | `ValidateStep` tỉa sạch điểm ban ngày thay vì điểm chờ tối (`cho_dem`), gây `NO_FEASIBLE_SET` | Cao | **Đã fix** | `d1c118a` |
| **5** | Thiếu di chuyển liên tỉnh giữa các ngày khác tỉnh | Cao | Chưa fix *(đợt sau)* | — |
| **6** | Phân cụm `Group` mất cân đối (1 điểm/ngày đi xa) & trùng loại hình trong ngày | Trung bình | Chưa fix *(đợt sau)* | — |
| **7** | UI chưa hiển thị `budgetAdvice`/`relaxations` & lệch giao diện `/planner.html` | Trung bình | Chưa fix *(đợt sau)* | — |
| **8** | Sạn tag dữ liệu (`pets`, `children`/`seniors`, cặp POI trùng thực thể) | Dữ liệu | Chưa fix *(đợt sau)* | — |

---

## 2. Chi tiết các lỗi đã khắc phục

### Lỗi #1 — Ăn uống đè lịch tham quan, chọn cà phê cho bữa chính & lặp quán (`82a89f1`)
- **Nguyên nhân:** `schedule.js` không chừa khoảng nghỉ trưa giữa ngày; `attachSections.js` gắn cứng 3 khung giờ ăn độc lập với `scheduledDays`, không lọc bỏ quán cà phê thuần khỏi bữa trưa/tối và chỉ chống trùng trong cùng ngày (`usedToday`).
- **Đã sửa:**
  - `src/VietNamTrip.Core/schedule.js`: thêm `makeLunchBreak`, `shouldTakeLunchBeforeStop`, `resolveFallbackLunchBreak` chèn nghỉ trưa `60` phút (`lunchBreak`), lưu `midRouteLunchMinutes` trong `scheduleStopsFromStart` và trừ khỏi `spanMinutes` trong `buildDaySummary`.
  - `src/VietNamTrip.Core/attachSections.js`: thêm `isPureCafe`, `buildDayMealSlots`, `resolveMealPool`, `pickRestaurantForSlot` dùng `tripUsedCount` chống lặp toàn chuyến và tôn trọng `mealPriceCap`.
  - `src/VietNamTrip.Core/attach.js` & `validate.js`: truyền `scheduleMeta` và `profile` xuống `buildFoodSection`.
  - `web/planner.js` & `web/plannerViews.js`: tách tầng hiển thị sang `web/plannerViews.js` và xen kẽ `[breakfast]`, `[lunch]`, `[dinner]` vào tab `Schedule`.

### Lỗi #2 — Vượt trần `poisPerDay` & chưa áp dụng `bufferRatio` (`cd91159`)
- **Nguyên nhân:** `group.js` (`clusterPenalty`) chưa phạt vượt `poisPerDay[1]`; `schedule.js` (`buildDaySummary`) chưa trừ `bufferMinutes` khỏi quỹ giờ hiệu dụng; `validate.js` (`collectScheduleViolations`) chưa kiểm tra `DAY_POI_LIMIT_EXCEEDED`.
- **Đã sửa:**
  - `src/VietNamTrip.Core/group.js`: dùng `effectiveMaxActive` đã trừ `bufferRatio` và phạt `poiExcess = Math.max(0, cluster.length - paceRule.poisPerDay[1]) * 120` để san bớt cụm.
  - `src/VietNamTrip.Core/schedule.js`: tính `effectiveMaxActiveMinutes = Math.max(0, maxActiveMinutes - bufferMinutes)` và kiểm tra `DAY_ACTIVE_TIME_EXCEEDED` theo ngưỡng này.
  - `src/VietNamTrip.Core/validate.js`: bổ sung `DAY_POI_LIMIT_EXCEEDED` trong `collectScheduleViolations` + `primaryFailureInfo`, tách `pickLowestInDays` để tỉa ngày vượt trần điểm.

### Lỗi biên #2b — Ngày rỗng sau `Validate` bị `dinner.chosen === null` & lệch `+15` phút (`bfa9077`)
- **Nguyên nhân:** Khi kiểm thử hồi quy `Case 12` (`lam_dong`, 3 ngày, `2.200.000đ` ở thời điểm trước Lỗi #4), ngày bị tỉa hết điểm (`dayStops = []`) khiến `buildFoodSection` lấy `inProv[0]` làm anchor nên `topKNearest` bỏ qua `inProv[0]`, còn `buildDayMealSlots` cộng nhầm `+15` phút sang `18:15–19:45`.
- **Đã sửa:** `src/VietNamTrip.Core/attachSections.js` fallback `provinceId` sang `profile?.provinceIds?.[0]`, dùng `__food_anchor__` trung gian, fallback về `pool[0]` khi `topKNearest` rỗng, và giữ khung tối `18:00-20:00` khi ngày rỗng.

### Lỗi #3 — Warning "ma" lưu tồn sau `Validate` & trùng lặp warning (`72c5227`)
- **Nguyên nhân:** `GroupStep`, `OrderStep`, `ScheduleStep`, `AttachStep` nối dồn cảnh báo lượt nháp vào `ctx.warnings`; khi `ValidateStep` tỉa điểm và chạy lại pipeline, cảnh báo cũ không được thay thế bằng trạng thái cuối và bị nhân đôi.
- **Đã sửa:**
  - `src/VietNamTrip.Core/filter.js` (`FilterStep.run`) & `attach.js` (`AttachStep.run`): lưu `filterWarnings` và `attachWarnings` trên `ctx`.
  - `src/VietNamTrip.Core/validate.js`: thêm `RECOMPUTABLE_WARNING_CODES`, `dedupeWarnings` (khóa `${code}|${day}|${poiId}|${hospitalId}`), `buildFinalWarnings`, áp dụng tại `initialState`, `recomputePlanFromDays`, và mọi nhánh trả về của `validateAndRepairPlan`.
  - `src/VietNamTrip.Core/facade.js`: dùng chung `dedupeWarnings` trong `collectWarnings`.

### Lỗi #4 — Chi phí theo `headcount`, phòng/xe, số đêm khách sạn & cận dưới ngân sách (`0efb761`)
- **Nguyên nhân:** `buildBudgetSection` chỉ ghi `headcount` mà không nhân vào vé/ăn/phòng/xe; chuyến `1` ngày vẫn tính phòng và chuyến nhiều ngày chưa hỗ trợ chế độ `n_minus_1` vs `n_nights`; `estimateMinFeasibleBudget` chưa đồng bộ quy tắc này.
- **Đã sửa:**
  - Tạo `src/VietNamTrip.Core/budgetRules.js`: xuất `computeHeadcountFactors` (vé & ăn `× headcount`, `rooms = Math.ceil(headcount / 2)`, `vehicles = Math.ceil(headcount / 4)`), `normalizeLodgingNightsMode`, `computeLodgingNights` (`days <= 1` luôn `0` đêm; `>= 2` ngày mặc định `n_minus_1` hoặc `n_nights`), `isLodgingChargedDay`.
  - `src/VietNamTrip.Core/attach.js`: cập nhật `buildLodgingSection(orderedDays, profile)` và `buildBudgetSection` nhân đủ theo `headcount`, `rooms`, `vehicles`, trả thêm `rooms`, `vehicles`, `nights`, `lodgingNightsMode`.
  - `src/VietNamTrip.Core/attachSections.js` & `order.js`: đồng bộ `mealPriceCap` (theo `dayLodgingCost` và `3 * headcount`) và `nightCap` (chia theo `rooms`).
  - `src/VietNamTrip.Core/relaxation.js` & `docs/algorithms.md`: đồng bộ `estimateMinFeasibleBudget` và `computeSuggestedDays` với `budgetRules.js` (mục `5.1`, `5.3`).
  - `web/planner.js` & `web/plannerViews.js`: thêm câu hỏi chọn `lodgingNightsMode` (`n_minus_1` / `n_nights`), hiển thị `headcount/rooms/vehicles/nights` ở `Budget`, phép nhân chi phí ở `Food`, `Lodging` (`No overnight stay (0 VND)` / `× rooms`), và `Transport` (`× vehicles`).

### Lỗi biên #4b — `ValidateStep` tỉa sạch điểm ban ngày thay vì điểm chờ tối (`d1c118a`)
- **Nguyên nhân:** Khi chạy ca `ha_noi` 1 ngày `balanced` (`startDate: 2026-12-25`), `cho_dem` có điểm cao nhất (`0.4829`) nhưng mở cửa `19:00–22:00` gây `waitMinutes = 319` (`totalSpanMinutes = 663 > 432`). `pickPruneCandidate` trước đó gọi `pickLowestInDays` nên xóa hết các điểm ban ngày và giữ `cho_dem` tới cuối rồi trả `NO_FEASIBLE_SET`.
- **Đã sửa:** Thêm `pickActiveTimeCandidate` trong `src/VietNamTrip.Core/validate.js` cho `DAY_ACTIVE_TIME_EXCEEDED`, ưu tiên tỉa điểm không ghim có `waitMinutes > 60` (điểm chờ lâu nhất trước) trước khi fallback về `pickLowestScoring`.

---

## 3. Phương pháp & Công cụ kiểm thử ("Test bằng gì?")

1. **Unit & Integration Tests tự động bằng `Vitest v5.0.4`** (`npx.cmd vitest run --fileParallelism=false`):
   - **File mới tạo:**
     - `tests/VietNamTrip.Tests/regressionFix1And2.test.js`: **12 kịch bản** đa tỉnh, đa nhịp, đa nhóm khách (`solo`, `couple`, `friends`, `children + seniors`, `pets`) & `planWithRelaxation` kiểm chứng Lỗi #1 & #2.
     - `tests/VietNamTrip.Tests/regressionFix3And4.test.js`: **11 test `it()`** (trên dữ liệu scoped 6 tỉnh) kiểm chứng toàn bộ bất biến Lỗi #3, Lỗi #4 (bao gồm quét 6 tỉnh × 3 nhịp, 6 tỉnh × 2 chế độ đêm, khách lẻ `3`/`5`/`10` người, Hà Nội 1 ngày với `cho_dem`) và tích hợp HTTP `POST /api/plan`.
   - **File test hiện có được mở rộng/cập nhật:**
     - `tests/VietNamTrip.Tests/schedule.test.js` (`lunchBreak` 60 phút), `attach.test.js` (bữa chính không chọn cà phê thuần, chống lặp toàn chuyến, `headcount = 10`, chuyến 1 ngày `0` đêm, `n_nights` 4 đêm), `group.test.js` (`poisPerDay[1]`), `validate.test.js` (Ninh Bình `Relaxed` / Lâm Đồng `Balanced`, khử warning giả & `NO_INDOOR_BACKUP` sạch), `relaxation.test.js` (đồng bộ công thức cận dưới, 1 ngày `0` đêm, `n_minus_1` vs `n_nights`), và hiệu chỉnh fixture ngân sách `LAM_DONG_PACKED` / `Case 12` sang `budgetVnd: 2500000` (`noBadPlan.test.js`, `regressionFix1And2.test.js`) để tái lập đúng biên `packed -> relaxed` sau khi tính đúng `headcount = 2`.
2. **Kiểm định dữ liệu nghiêm ngặt:** `npm.cmd run validate:data:strict` (`scripts/validate-data.js --strict`).
3. **Kiểm thử End-to-End Pipeline 8 bước:** `npm.cmd run e2e` (`scripts/run-e2e.js`).
4. **Kiểm thử giao diện Web UI & Bộ kịch bản thủ công:** Kiểm thử thực tế trên `http://localhost:3000` và hệ thống hóa kịch bản trong `docs/test-cases.md` (`W3.1–W4.6` cho Lỗi #3–#4; `W5.1–W8.3` chuẩn bị cho Lỗi #5–#8).
5. **Kiểm tra chất lượng kiến trúc mã nguồn:** `clean-oop-architecture-guard` (`check_architecture.py --scope changed`).

---

## 4. Kết quả xác minh cuối & Danh sách commit

- `npx.cmd vitest run --fileParallelism=false`: **23/23 test files passed, 338/338 tests passed** (`regressionFix1And2.test.js` `12/12`, `regressionFix3And4.test.js` `11/11`, `shortestPaths.test.js` `8/8`, `facade.test.js` `7/7`, `noBadPlan.test.js` `6/6`, `validate.test.js` `7/7`, `relaxation.test.js` `16/16`, `attach.test.js` `8/8`, `api.test.js` `32/32`, và toàn bộ các suite còn lại).
- `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
- `npm.cmd run e2e`: **Trạng thái `OK`** (exit code `0`).
- `check_architecture.py --scope changed`: **RESULT: PASS** (`FAIL: 0`, `WARN: 1` tại `src/VietNamTrip.Core/validate.js` do tổng `271` dòng vượt ngưỡng cảnh báo `250`).

**Danh sách commit trên nhánh `fix/algo-logic` (từ `7814b3b`):**
- `82a89f1` — `fix(schedule,attach): chen khung an trua va chon quan an phu hop theo bua (Loi #1)`
- `cd91159` — `fix(group,schedule,validate): ep tran poisPerDay va ap dung bufferRatio (Loi #2)`
- `bfa9077` — `test(core): bo sung 12 case kiem chung Loi #1 va #2 va fix edge-case ngay rong`
- `72c5227` — `fix(validate,facade): don warning gia va khu trung lap warning sau Validate (Loi #3)`
- `0efb761` — `fix(budget,relaxation): tinh chi phi theo headcount, so phong/xe va tuy chon so dem khach san (Loi #4)`
- `d1c118a` — `test(regression): them bo test Loi #3-#4, tai lieu test Loi #3-#8 va fix tia waitMinutes trong validate`

---

## 5. Các hạng mục còn lại cho đợt tiếp theo

- **Lỗi #5 (Cao):** Bổ sung tính thời gian & chi phí di chuyển liên tỉnh khi lịch chuyển tỉnh giữa các ngày.
- **Lỗi #6 (Trung bình):** Cân bằng phân cụm `Group` tránh dồn 1 điểm xa lẻ loi một ngày và tránh dồn điểm trùng loại hình.
- **Lỗi #7 (Trung bình):** Hiển thị `budgetAdvice` / `relaxations` lên giao diện Web và đồng bộ `/planner.html`.
- **Lỗi #8 (Dữ liệu):** Chuẩn hóa tag dữ liệu (`pets`, `children`/`seniors`) và xử lý cặp POI trùng thực thể.

> Chi tiết kỹ thuật từng lượt sửa xem thêm tại `docs/fix-log.md` và bộ kịch bản kiểm thử Web tại `docs/test-cases.md`.
