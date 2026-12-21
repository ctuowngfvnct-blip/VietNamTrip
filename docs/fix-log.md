# Nhật ký sửa lỗi logic thuật toán VietNamTrip

> Tài liệu theo dõi tiến độ sửa các lỗi logic thuật toán trên nhánh `fix/algo-logic` (tách từ `main` commit `7814b3b`).

## Bảng tổng hợp trạng thái các lỗi

| # | Nhóm lỗi | Mức độ | Trạng thái | Ghi chú |
|---|---|---|---|---|
| **1** | Ăn uống đè lịch tham quan, chọn quán cà phê cho bữa chính, lặp quán qua nhiều ngày | Rất cao | **Đã fix** | Commit `82a89f1` ở nhánh `fix/algo-logic` |
| **2** | Vượt trần `poisPerDay` & chưa tính `bufferRatio` trong `Schedule` | Rất cao | **Đã fix** | Commit `cd91159` ở nhánh `fix/algo-logic` |
| **3** | Warning "ma" & trùng lặp warning trong `ctx.warnings` | Cao | **Đã fix** | Commit `72c5227` ở nhánh `fix/algo-logic` |
| **4** | Chi phí chưa tính theo `headcount` & chuyến 1 ngày vẫn tính phòng | Cao | **Đã fix** | Commit `0efb761` ở nhánh `fix/algo-logic` |
| **5** | Thiếu di chuyển liên tỉnh (chuyển tỉnh giữa các ngày) | Cao | **Đã fix** | Commit `c92c473` ở nhánh `fix/algo-logic-phase2` |
| **6** | Phân cụm `Group` mất cân đối (1 điểm/ngày đi xa >150 km) & trùng loại hình | Trung bình | **Đã fix** | Commit `866a4d2` ở nhánh `fix/algo-logic-phase2` |
| **7** | UI chưa hiển thị `budgetAdvice`/`relaxations` & lệch `/planner.html` | Trung bình | **Đã fix** | Commit `2f2c01e` ở nhánh `fix/algo-logic-phase2` |
| **8** | Sạn tag dữ liệu (`pets`, `children`/`seniors`, POI trùng) | Dữ liệu | **Đã fix** | Commit `07ef472` ở nhánh `fix/algo-logic-phase2` |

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

---

### Lỗi #4 — Đã fix: Chi phí theo `headcount`, số phòng/xe, quy tắc số đêm khách sạn & đồng bộ cận dưới ngân sách
- **Triệu chứng ban đầu:**
  - Khi đặt nhóm đông người (ví dụ Case 3: `10` người), tiền vé tham quan (`activitiesVnd`), ăn uống (`foodVnd`), khách sạn (`lodgingVnd`), và di chuyển (`transportVnd`) vẫn tính nguyên như `1` người (`headcount` chỉ được ghi nhận metadata chứ không nhân vào tổng tiền).
  - Chuyến đi `1` ngày vẫn tính 1 đêm phòng khách sạn; chuyến `N >= 2` ngày luôn tính đủ `N` đêm không cho chọn `N - 1` đêm (checkout ngày cuối).
  - Cận dưới `estimateMinFeasibleBudget` (`relaxation.js`) chưa phản ánh `headcount`, số phòng và quy tắc số đêm khách sạn.
- **Nguyên nhân gốc:**
  - `attach.js` (`buildLodgingSection`, `buildBudgetSection`), `attachSections.js` (`mealPriceCap`), `order.js` (`nightCap`), và `relaxation.js` (`estimateMinFeasibleBudget`) không có nguồn quy tắc dùng chung cho `headcount`, quy đổi phòng/xe và số đêm tính phí.
- **Đã làm & đã sửa chi tiết:**
  1. `src/VietNamTrip.Core/budgetRules.js` (tạo mới):
     - Xuất bộ hàm thuần dùng chung (`computeHeadcountFactors`, `normalizeLodgingNightsMode`, `computeLodgingNights`, `isLodgingChargedDay`): vé & ăn uống nhân `headcount`; số phòng `rooms = Math.ceil(headcount / 2)`; số xe `vehicles = Math.ceil(headcount / 4)`; chuyến `days <= 1` luôn `0` đêm; chuyến `days >= 2` hỗ trợ `"n_minus_1"` (`N - 1` đêm, mặc định) hoặc `"n_nights"` (`N` đêm).
  2. `src/VietNamTrip.Core/attach.js`:
     - Cập nhật `buildLodgingSection(orderedDays, profile)` trả `lodging: null, rooms: 0, nightsCharged: 0, totalVnd: 0` cho ngày không tính đêm (chuyến 1 ngày hoặc ngày cuối chế độ `n_minus_1`), và nhân `unitPrice * rooms` cho các đêm có tính phí.
     - Cập nhật `buildBudgetSection` nhân `activitiesVnd` và `foodVnd` với `headcount`, dùng `lodging[idx]?.totalVnd`, nhân `transportVnd` với `vehicles`, đồng thời bổ sung `rooms`, `vehicles`, `nights`, `lodgingNightsMode` vào `plan.budget`.
  3. `src/VietNamTrip.Core/attachSections.js` & `src/VietNamTrip.Core/order.js`:
     - Cập nhật `mealPriceCap` trong `buildFoodSection` theo `dayLodgingCost` (`rooms` & `isLodgingChargedDay`) và `3 * headcount`.
     - Cập nhật `nightCap` trong `chooseLodgingForDay` chia theo `rooms`.
  4. `src/VietNamTrip.Core/relaxation.js` & `docs/algorithms.md`:
     - Đồng bộ `estimateMinFeasibleBudget` và `computeSuggestedDays` với `budgetRules.js` (xử lý edge case chuyến 1 ngày luôn `0` đêm ngay cả khi chọn `n_nights`, trả thêm `headcount`, `rooms`, `nights`, `lodgingNightsMode`).
     - Cập nhật mục `5.1` và `5.3` trong `docs/algorithms.md` theo ví dụ Hà Nội `headcount: 2`, `rooms: 1`, `nights: 2` (`minBudgetVnd = 2.220.000đ`, `perDayVnd = 740.000đ`).
  5. `web/planner.js` & `web/plannerViews.js`:
     - Bổ sung câu hỏi chọn `lodgingNightsMode` (`n_minus_1` mặc định / `n_nights`) vào `QUESTIONS` và `collectProfile()`.
     - Hiển thị `headcount`, `rooms`, `vehicles`, `nights` ở mục `Budget`, và hiển thị chi tiết nhân số phòng hoặc `No overnight stay (0 VND)` ở mục `Lodging`.
  6. Kiểm thử (`tests/VietNamTrip.Tests/`):
     - Cập nhật `relaxation.test.js` theo công thức/metadata mới + thêm 2 test (chuyến 1 ngày `0` đêm khi `n_nights`, phân biệt `n_minus_1` vs `n_nights` 3 ngày 4 người).
     - Bổ sung 3 test trong `attach.test.js` kiểm tra `headcount = 10` (`10x` vé/ăn, `5` phòng, `3` xe, ngày cuối `0đ`), chuyến `1` ngày `0` đêm, và `n_nights` `4` đêm.
     - Hiệu chỉnh fixture `LAM_DONG_PACKED` / `Case 12` từ `budgetVnd: 2200000` lên `2500000` trong `noBadPlan.test.js` và `regressionFix1And2.test.js` (vì với `headcount = 2` thực tế, `2.2M` không còn đủ ngay cả sau khi nới xuống `relaxed`; ở `2.5M` vẫn tái lập đúng biên `packed` fail -> `relaxed` pass với `2.285.600đ`).
- **Xác minh đã chạy:**
  - `npx.cmd vitest run --fileParallelism=false`: **22/22 files passed, 327/327 tests passed**.
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (`exit code 0`).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0`, `WARN: 2` ở `web/planner.js` do giới hạn dòng hàm/file trước đó)**.

---

### Bổ sung kiểm chứng hồi quy Lỗi #3 & #4 và tài liệu kịch bản Web Lỗi #3 → #8
- **Đã làm:**
  1. `web/plannerViews.js` (`appendFoodAndLodging`, `renderAttach`): hiển thị rõ phép nhân `đơn giá × headcount` ở mục `Food` khi `headcount > 1` và `đơn giá × vehicles` ở mục `Transport` khi `vehicles > 1`, đồng bộ hoàn toàn với mục `Budget` và `Lodging`.
  2. `tests/VietNamTrip.Tests/regressionFix3And4.test.js`: bổ sung bộ test hồi quy tự động (`11` test `it()` kiểm chứng Lỗi #3, Lỗi #4 và tích hợp `POST /api/plan`, gồm quét 6 tỉnh × 3 nhịp và 6 tỉnh × 2 chế độ đêm) trên dữ liệu scoped (tránh tạo dư instance 34 tỉnh theo `ERR-001`).
  3. `docs/test-cases.md`: tài liệu kịch bản test trên giao diện Web cho cả Lỗi #3–#8 (Phần 1: 10 kịch bản `W3.1–W4.6` khớp với bộ test tự động cho lỗi đã fix; Phần 2: 12 kịch bản `W5.1–W8.3` cho Lỗi #5–#8 chuẩn bị sẵn để nghiệm thu sau khi fix từng lỗi).
  4. **Phát hiện & sửa dứt điểm lỗi sót ở `ValidateStep` (`src/VietNamTrip.Core/validate.js`):**
     - Khi kiểm thử ca `ha_noi` `1` ngày `balanced` trong `regressionFix3And4.test.js` (bài 4.8), `cho_dem` (điểm cao nhất `0.483`, mở cửa tối `19:00-22:00`) làm tổng thời gian chờ `waitMinutes = 319` đẩy `totalSpanMinutes = 663 > 432` (`DAY_ACTIVE_TIME_EXCEEDED`), nhưng `pickPruneCandidate` trước đó gọi `pickLowestInDays` lại tỉa hết các điểm ban ngày và giữ `cho_dem` đến cuối cùng rồi trả `NO_FEASIBLE_SET`.
     - Đã thêm `pickActiveTimeCandidate` ưu tiên tỉa điểm không ghim có `waitMinutes > 60` (giảm `waitMinutes` cao nhất trước) trước khi fallback về điểm thấp điểm nhất, giúp `ha_noi` 1 ngày `balanced` giữ được các điểm ban ngày hợp lệ thay vì thất bại giả.
- **Xác minh sau sửa:**
  - `npx.cmd vitest run --fileParallelism=false`: **23/23 files passed, 338/338 tests passed** (`regressionFix3And4.test.js`: **11/11 passed**).
  - `npm.cmd run validate:data:strict`: **0 lỗi, 0 cảnh báo**.
  - `npm.cmd run e2e`: **OK** (`exit code 0`).
  - `check_architecture.py --scope changed`: **RESULT: PASS (`FAIL: 0`, `WARN: 1` ở `validate.js`: `271` dòng > ngưỡng cảnh báo `250`)**.

---

## Đợt 2 (`fix/algo-logic-phase2` → `main`, cập nhật `17/12/2026`) — Lỗi #5 đến #8 & UX/UI thực tế

### Lỗi #5 — Đã fix (`c92c473`): Bổ sung di chuyển liên tỉnh giữa các ngày khác tỉnh
- Tạo mới `src/VietNamTrip.Core/interProvinceTravel.js` (`resolveDayAnchor`, `estimateInterProvinceTransfer`): tính chặng đường bộ (`road`, `<= 500 km`) hoặc đường bay (`flight`, `> 500 km`) theo khoảng cách Haversine tất định.
- Cập nhật `src/VietNamTrip.Core/schedule.js`: tự động lùi giờ bắt đầu ngày đổi tỉnh sau khi tới tỉnh mới và chèn nghỉ trưa hợp lý nếu đến đúng khung `11:00–13:00`.
- Cập nhật `src/VietNamTrip.Core/attach.js` & `web/plannerViews.js`: gắn chặng `isInterProvince: true` vào `route`, `transport` (đồng bộ nhân `vehicles` với `buildBudgetSection`) và hiển thị chặng liên tỉnh trên tab `Schedule` & `Transport`.

### Lỗi #6 — Đã fix (`866a4d2`): Cân bằng phân cụm `Group` theo tỉnh & giảm trùng loại hình trong ngày
- Tạo mới `src/VietNamTrip.Core/groupBalance.js` (`primaryThemeOf`, `allocateProvinceDays`, `clusterDiversityPenalty`, `clusterImbalancePenalty`, `rebalanceClusterList` 2 pha).
- Cập nhật `src/VietNamTrip.Core/group.js`: phân bổ ngày riêng cho từng tỉnh khi `1 < số tỉnh <= days` để không trộn tỉnh khác nhau vào 1 ngày, sau đó chạy cân bằng 2 pha (Pha 1 sửa vi phạm cứng, Pha 2 san đều số điểm & tách chủ đề trùng trong bán kính 35 km).

### Lỗi #7 — Đã fix (`2f2c01e`): Hiển thị `budgetAdvice` / `relaxations`, sửa Q7 và đồng bộ `/planner.html`
- Cập nhật `web/plannerViews.js`: thêm `formatRelaxationItem`, `buildRelaxationBanner`, `renderFailureAdvice` (hiển thị chi phí tối thiểu, chi phí/ngày, số ngày gợi ý kèm nút áp dụng nhanh).
- Tách `web/plannerQuestions.js` từ `web/planner.js` (giữ file gọn chuẩn `clean-oop-architecture-guard`), sửa lỗi Q7 `lodging_nights_mode` (`step: 7`, `title`, `type: "single_select"`), nối `renderFailureAdvice` khi lập lịch thất bại.
- Đồng bộ `web/planner.html` dùng `type="module"` import trực tiếp `renderScreen` & `renderFailureAdvice` từ `./plannerViews.js` và bổ sung câu hỏi Q7.

### Lỗi #8 — Đã fix (`07ef472`): Chuẩn hóa tag dữ liệu & xóa POI trùng thực thể
- `data/pois.json`: bổ sung tag `pet-friendly` cho 3 nhà hàng ăn chính ở Lâm Đồng (`nam_nuong`, `nhat_nang_ca_phe_mi_chay`, `nha_hang_nhu_ngoc`), gỡ tag `outdoor` bị lặp ở `puppy_farm` & `vuon_hoa_da_lat`; cập nhật `langbiang` (`difficulty: "moderate"`, thêm `steep`, `trekking`) và `thac_datanla` (thêm `steep`, `stairs`, `high-risk`) để lọc an toàn cho nhóm `children`/`seniors`.
- `data/pois.json` & `data/edges.json`: loại bỏ 2 bản ghi trùng thực thể (`lying_dragon_mountain` trùng `hang_mua`; `mo_da_nui_voi` trùng `nui_voi`) cùng 64 cạnh liên quan (`984 → 982` POI, `13.875 → 13.811` cạnh), `validate:data:strict` đạt `0 lỗi, 0 cảnh báo`.

### Hoàn thiện UX/UI qua kiểm thử trực tiếp trên trình duyệt (`5f36886` — `17/12/2026`, `/?all=1` & `/planner.html`)
- Tạo `web/planner.css` (dùng chung cho `/` và `/planner.html`) và tách `web/plannerViewFormatters.js`: chuẩn hóa thanh tab ARIA (`role="tablist"`, `role="tab"`, `aria-selected`, phím mũi tên trái/phải, màu + gạch chân rõ theo WCAG 1.4.1, vừa khít 1 dòng trên sidebar 340px), khung cuộn `.province-list` cho 34 tỉnh và khung cuộn `max-height: 260px` cho `<details>`.
- Sửa lỗi kẹt HTML5 `step="100000"` trên `#q-budget` (`/planner.html`), hạ `min="100000"` và `step="1000"` trên cả 2 trang, sửa trùng khóa `step` ở Q2 (`inputStep: 1000`) trong `web/plannerQuestions.js`.
- Bổ sung `computeRecommendedBudget` (biên an toàn `1,5×` cận dưới ăn+ở làm tròn 100k, tự tăng tiếp nếu ngân sách hiện tại đã cao hơn) và kiểm tra `currentDays` trong `renderFailureAdvice` để nút áp dụng nhanh thành công ngay lượt thử lại đầu tiên thay vì lặp `NO_FEASIBLE_SET`.
- Bổ sung `attachMaxSelectGuard` báo lỗi trực tiếp (`aria-live="polite"`) khi chọn quá 3 sở thích ở Q5 trên cả 2 trang; xóa kết quả cũ khi form không hợp lệ; Việt hóa đồng bộ giao diện, hiển thị tên tỉnh đầy đủ và sửa `<title>` `/planner.html` thành `(Q1–Q7)`.
- Xác minh trực tiếp trên trình duyệt (`http://localhost:3000/?all=1` & `/planner.html`): toàn bộ luồng PASS, `0` console error, `0` network error; đồng thời chạy lại toàn bộ `vitest` (`24/24` files, `349/349` tests), `validate:data:strict` (`0/0`), `e2e` (`OK`) và `check_architecture.py --scope changed --fail-on-warn` (`PASS`, `FAIL: 0, WARN: 0`).
- Xem báo cáo đầy đủ Đợt 2 tại `docs/bugfix-report-phase2.md`.

