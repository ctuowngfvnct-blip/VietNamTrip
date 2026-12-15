# Nhật ký sửa lỗi logic thuật toán VietNamTrip

> Tài liệu theo dõi tiến độ sửa các lỗi logic thuật toán trên nhánh `fix/algo-logic` (tách từ `main` commit `7814b3b`).

## Bảng tổng hợp trạng thái các lỗi

| # | Nhóm lỗi | Mức độ | Trạng thái | Ghi chú |
|---|---|---|---|---|
| **1** | Ăn uống đè lịch tham quan, chọn quán cà phê cho bữa chính, lặp quán qua nhiều ngày | Rất cao | **Đã fix** | Commit `82a89f1` ở nhánh `fix/algo-logic` |
| **2** | Vượt trần `poisPerDay` & chưa tính `bufferRatio` trong `Schedule` | Rất cao | **Đã fix** | Commit `cd91159` ở nhánh `fix/algo-logic` |
| **3** | Warning "ma" & trùng lặp warning trong `ctx.warnings` | Cao | **Đã fix** | Commit ở nhánh `fix/algo-logic` |
| **4** | Chi phí chưa tính theo `headcount` & chuyến 1 ngày vẫn tính phòng | Cao | Chưa fix | Kế tiếp |
| **5** | Thiếu di chuyển liên tỉnh (chuyển tỉnh giữa các ngày) | Cao | Chưa fix | — |
| **6** | Phân cụm `Group` mất cân đối (1 điểm/ngày đi xa >150 km) | Trung bình | Chưa fix | — |
| **7** | UI chưa hiển thị `budgetAdvice`/`relaxations` & lệch `/planner.html` | Trung bình | Chưa fix | — |
| **8** | Sạn tag dữ liệu (`pets`, `children`/`seniors`, POI trùng) | Dữ liệu | Chưa fix | — |

---

## Chi tiết từng lỗi đã fix

### Lỗi #1 — Đã fix: Ăn uống đè lịch tham quan, chọn quán cà phê cho bữa chính & lặp quán qua nhiều ngày
- **Triệu chứng ban đầu:**
  - Các điểm tham quan chạy liên tục xuyên trưa (`11:30–13:30`) đè thẳng lên giờ ăn trưa, bữa sáng `07:00–09:00` đè lên điểm xuất phát `08:00+`, bữa tối có thể đè nếu điểm cuối kết thúc muộn.
  - `lunch` và `dinner` hay chọn quán cà phê thuần (ví dụ `Cà Phê Hoa Phượng`, `Capuchino Đà Lạt`, `Cà Phê Muối Huế`).
  - Cùng tỉnh nhiều ngày nhưng lặp lại cùng quán ăn (chỉ chống trùng theo từng ngày bằng `usedToday`).
  - Tab `Schedule` trên web chưa hiển thị xen kẽ các bữa ăn theo giờ.
- **Nguyên nhân gốc:**
  - `schedule.js` không chèn khoảng nghỉ ăn trưa giữa ngày.
  - `attachSections.js` dùng 3 khung giờ cố định độc lập với `scheduledDays`, không phân biệt quán cà phê thuần với nhà hàng ăn uống, và không lưu bộ đếm dùng toàn chuyến.
- **Đã làm & đã sửa chi tiết:**
  1. `src/VietNamTrip.Core/schedule.js`:
     - Thêm `makeLunchBreak`, `shouldTakeLunchBeforeStop`, `resolveFallbackLunchBreak` để tự động chèn khung nghỉ ăn trưa **60 phút** (`lunchBreak`) trước điểm chạm/vượt `11:30` (hoặc đặt sau/trước hợp lý khi ngày kết thúc sớm hoặc bắt đầu chiều).
     - Lưu `midRouteLunchMinutes` trong `scheduleStopsFromStart` và trừ khỏi `spanMinutes` trong `buildDaySummary` để giờ nghỉ trưa không bị tính phạt vào quỹ giờ hoạt động/tham quan.
     - Xuất `lunchBreak` vào `meta.days[i].lunchBreak`.
  2. `src/VietNamTrip.Core/attach.js` và `src/VietNamTrip.Core/validate.js`:
     - Truyền `scheduleMeta` và `profile` từ `attachItinerary` / `AttachStep` / `recomputePlanFromDays` xuống `buildFoodSection`.
  3. `src/VietNamTrip.Core/attachSections.js`:
     - Thêm `isPureCafe(poi)` để tách quán cà phê thuần khỏi quán ăn chính.
     - Thêm `buildDayMealSlots(dayMeta, dayStops)` tính khung giờ `breakfast` (`07:00` đến tối đa `08:00` không đè `firstArrive`), `lunch` (khớp `dayMeta.lunchBreak`), `dinner` (sau `lastDepart + 15` phút hoặc `18:00–20:00`) để không đè lên bất kỳ điểm tham quan nào.
     - Thêm `resolveMealPool(openOnes, mealPriceCap, usedToday)` và `pickRestaurantForSlot(...)` dùng `tripUsedCount` toàn chuyến để tránh lặp quán qua nhiều ngày; khi ngân sách/ngày quá eo hẹp (chốt với Iris), tự động fallback sang quán dưới `mealPriceCap` chưa dùng trong ngày.
  4. `web/plannerViews.js` & `web/planner.js`:
     - Cập nhật `renderSchedule` hiển thị xen kẽ các bữa ăn (`[breakfast]`, `[lunch]`, `[dinner]`) cùng điểm tham quan theo đúng thứ tự thời gian; đồng thời tách phần render UI sang `web/plannerViews.js` để giữ `web/planner.js` gọn dưới ngưỡng cảnh báo cấu trúc.
  5. Kiểm thử (`tests/VietNamTrip.Tests/`):
     - Thêm test kiểm tra `lunchBreak` 60 phút không đè điểm tham quan trong `schedule.test.js`.
     - Thêm test kiểm tra loại quán cà phê thuần khỏi bữa chính, chống lặp liên ngày và không đè khung giờ trên dữ liệu thật (`lam_dong`, `thai_nguyen`, `ninh_binh`) trong `attach.test.js`.
     - Cập nhật đầu vào hằng số `LAM_DONG_PACKED` trong `noBadPlan.test.js` (`days: 3, budgetVnd: 2000000` thay cho `days: 2, budgetVnd: 1500000`, giữ nguyên 100% assertion) theo xác nhận của Iris để kiểm tra đúng tình huống `packed` thất bại rồi nới xuống `balanced` thành công.
- **Xác minh đã chạy:**
  - `npx.cmd vitest run --maxWorkers=4`: **21/21 files passed, 306/306 tests passed**.
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (exit code 0).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0`)**.

---

### Lỗi #2 — Đã fix: Vượt trần `poisPerDay` & chưa áp dụng `bufferRatio` vào giới hạn giờ hoạt động
- **Triệu chứng ban đầu:**
  - Nhịp `Relaxed` (`poisPerDay: [2, 3]`) nhưng Day 3 Ninh Bình vẫn bị nhồi `6` điểm (Case 1) và Lâm Đồng `Relaxed` vẫn nhồi `5` điểm (Case 7b/8).
  - Nhịp `Balanced` (`poisPerDay: [3, 4]`) nhưng Lâm Đồng Day 2 vẫn nhồi `6–7` điểm (Cases 2, 3, 9).
  - Tham số `bufferRatio` (`25%` cho `relaxed`, `20%` cho `balanced`, `15%` cho `packed`) chỉ ghi ra metadata chứ không khấu trừ vào trần giờ hoạt động hiệu dụng trong ngày.
- **Nguyên nhân gốc:**
  - `group.js` (`clusterPenalty`) chỉ phạt theo tổng `maxActiveHours * 60` thuần và không phạt khi `cluster.length > paceRule.poisPerDay[1]`.
  - `schedule.js` (`buildDaySummary`) so sánh `spanMinutes` với `maxActiveMinutes` chưa trừ `bufferMinutes`.
  - `validate.js` (`collectScheduleViolations`) chưa kiểm tra vi phạm `DAY_POI_LIMIT_EXCEEDED` và chưa dùng `effectiveMaxActiveMinutes`.
- **Đã làm & đã sửa chi tiết:**
  1. `src/VietNamTrip.Core/group.js` (`clusterPenalty`):
     - Khấu trừ `bufferRatio` vào giới hạn hoạt động hiệu dụng `effectiveMaxActive = Math.round(paceRule.maxActiveHours * 60 * (1 - paceRule.bufferRatio))`.
     - Thêm phần phạt `poiExcess = Math.max(0, cluster.length - paceRule.poisPerDay[1]) * 120` để `rebalanceClusters` tự động san bớt điểm sang ngày còn trống.
  2. `src/VietNamTrip.Core/schedule.js` (`buildDaySummary`):
     - Tính `effectiveMaxActiveMinutes = Math.max(0, maxActiveMinutes - bufferMinutes)`, kiểm tra cảnh báo `DAY_ACTIVE_TIME_EXCEEDED` theo ngưỡng này và xuất `effectiveMaxActiveMinutes` vào `summary`.
  3. `src/VietNamTrip.Core/validate.js`:
     - Bổ sung kiểm tra `DAY_POI_LIMIT_EXCEEDED` (`dayStops.length > paceRule.poisPerDay[1]`) và dùng `effectiveMaxActiveMinutes` trong `collectScheduleViolations`.
     - Tách helper `pickLowestInDays` và thêm nhánh tỉa cho `DAY_POI_LIMIT_EXCEEDED` trong `pickPruneCandidate`, kèm thông báo trong `primaryFailureInfo`.
  4. Kiểm thử (`tests/VietNamTrip.Tests/`):
     - Thêm test kiểm tra `groupPois` tự san cụm vượt `poisPerDay[1]` trong `group.test.js`.
     - Thêm test kiểm tra dữ liệu thật Ninh Bình `Relaxed` (`[2, 1, 3]` ≤ 3 điểm/ngày, `totalSpanMinutes <= effectiveMaxActiveMinutes`) và Lâm Đồng `Balanced` (`[3, 4]` ≤ 4 điểm/ngày) trong `validate.test.js` (dùng repository phạm vi 2 tỉnh để tuân thủ `ERR-001`).
     - Cập nhật ngân sách của fixture `LAM_DONG_PACKED` trong `noBadPlan.test.js` sang `days: 3, budgetVnd: 2200000` (tình huống `packed` hỏng ở Validate → nới xuống `relaxed` qua, giữ nguyên mọi assertion).
- **Xác minh đã chạy:**
  - `npx.cmd vitest run --fileParallelism=false`: **21/21 files passed, 308/308 tests passed** (bao gồm `shortestPaths.test.js` `3.8s`, `noBadPlan.test.js` `6/6`, `validate.test.js` `5/5`, `group.test.js` `5/5`).
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (exit code 0).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0, WARN: 0`)**.

---

### Kiểm chứng hồi quy đa kịch bản cho Lỗi #1 & #2 (`regressionFix1And2.test.js`)
- **Đã tạo:** `tests/VietNamTrip.Tests/regressionFix1And2.test.js` gồm **12 kịch bản thực tế** trên 5 tỉnh demo (Ninh Bình, Thái Nguyên, Bắc Ninh, Quảng Ninh, Lâm Đồng; 1–7 ngày; cả `relaxed`, `balanced`, `packed`; khởi hành Thứ 2; nhóm `solo`, `couple`, `friends`, `children + seniors`, `pets`; sở thích lệch và ngân sách eo hẹp qua `planWithRelaxation`).
- **Edge-case phát hiện từ Case 12 & đã fix bổ sung trong `src/VietNamTrip.Core/attachSections.js`:**
  - Khi một ngày bị tỉa hết điểm (`dayStops = []`, `lodging = null`), `buildFoodSection` lấy `inProv[0]` làm anchor dẫn tới `topKNearest` bỏ qua chính `inProv[0]` nếu trùng ID và làm `dinner.chosen` bị `null`; đồng thời `buildDayMealSlots` cộng nhầm `+ 15` phút đẩy giờ ăn tối sang `18:15-19:45`.
  - Đã sửa: fallback `provinceId` sang `profile?.provinceIds?.[0]`, dùng `__food_anchor__` trung gian cho ngày rỗng, fallback về `pool[0]` nếu `topKNearest` rỗng, và giữ khung tối `18:00-20:00` khi `dayStops.length === 0`.
- **Xác minh lại toàn bộ sau sửa:**
  - `npx.cmd vitest run tests/VietNamTrip.Tests/regressionFix1And2.test.js`: **12/12 passed**.
  - `npx.cmd vitest run --fileParallelism=false`: **22/22 files passed, 320/320 tests passed**.
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (exit code 0).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0, WARN: 0`)**.

---

### Lỗi #3 — Đã fix: Warning "ma" lưu tồn sau `Validate` & trùng lặp warning trong `ctx.warnings`
- **Triệu chứng ban đầu:**
  - Dù `ValidateStep` đã tỉa bớt điểm để lịch trình cuối cùng hợp lệ (`ok: true`), giao diện và API vẫn báo các cảnh báo giả của lượt chạy nháp trước đó như `DAY_ACTIVE_TIME_EXCEEDED`, `STOP_CLOSED_VIOLATION`, `DAY_TRAVEL_EXCEEDED`, hoặc `NO_INDOOR_BACKUP` cho POI đã bị loại khỏi lịch.
  - Một số warning bị nhân đôi hoặc trùng lặp trong `warnings` (ví dụ Case 7a từng báo `NO_INDOOR_BACKUP (day 2)` 2 lần cho `vuon_hoa_da_lat` và điểm đã bị tỉa).
- **Nguyên nhân gốc:**
  - Các bước `GroupStep`, `OrderStep`, `ScheduleStep`, `AttachStep` nối dồn cảnh báo vào `ctx.warnings`, trong khi `ValidateStep` (`validateAndRepairPlan`) sau khi sửa xong lại không ghi đè `ctx.warnings` bằng đúng tập cảnh báo của trạng thái lịch cuối cùng.
- **Đã làm & đã sửa chi tiết:**
  1. `src/VietNamTrip.Core/filter.js` (`FilterStep.run`) và `src/VietNamTrip.Core/attach.js` (`AttachStep.run`):
     - Lưu dấu thêm `filterWarnings` (cảnh báo gốc của bước Filter) và `attachWarnings` (cảnh báo gốc của bước Attach) trên `ctx`, giữ nguyên tương thích ngược.
  2. `src/VietNamTrip.Core/validate.js`:
     - Khai báo `RECOMPUTABLE_WARNING_CODES` cho các mã cảnh báo thuộc các bước 4–7 có thể thay đổi khi tỉa/tính lại (`FEWER_POIS_THAN_DAYS`, `DAY_TRAVEL_EXCEEDED`, `NO_LODGING_FOR_DAY`, `STOP_CLOSED_VIOLATION`, `DAY_ACTIVE_TIME_EXCEEDED`, `HOSPITAL_OVER_30_MIN`, `NO_INDOOR_BACKUP`).
     - Thêm `dedupeWarnings(warnings)` (khử trùng theo khóa `${code}|${day}|${poiId}|${hospitalId}`) và `buildFinalWarnings(ctx, state)` (giữ lại cảnh báo thượng nguồn từ `Filter`/`Select`, ghép với đúng cảnh báo của trạng thái cuối `state`).
     - Cập nhật `initialState`, `recomputePlanFromDays`, và tất cả nhánh trả về của `validateAndRepairPlan` để luôn xuất `warnings` sạch khớp lịch cuối cùng.
  3. `src/VietNamTrip.Core/facade.js` (`collectWarnings`):
     - Import và dùng chung `dedupeWarnings` từ `validate.js` khi gộp `ctx.warnings` và `ctx.selectionMeta.warnings`.
  4. Kiểm thử (`tests/VietNamTrip.Tests/validate.test.js`):
     - Thêm test kiểm tra Ninh Bình `Relaxed` & Lâm Đồng `Balanced` không còn cảnh báo giả (`DAY_ACTIVE_TIME_EXCEEDED`, `STOP_CLOSED_VIOLATION`, `DAY_TRAVEL_EXCEEDED`) nhưng vẫn giữ `MUST_VISIT_NOT_FOUND` từ `FilterStep`.
     - Thêm test Case 7a (`pets`) kiểm tra không còn `NO_INDOOR_BACKUP` của POI đã bị tỉa và không bị trùng lặp.
- **Xác minh đã chạy:**
  - `npx.cmd vitest run --fileParallelism=false`: **22/22 files passed, 322/322 tests passed**.
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (exit code 0, không còn cảnh báo giả).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0`)**.
