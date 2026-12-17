# Báo cáo sửa lỗi thuật toán, UX/UI & dữ liệu — Đợt 2 (`fix/algo-logic-phase2` → `main`, ngày `17/12/2026`)

> Tài liệu tổng hợp toàn bộ 4 lỗi còn lại của Đợt 2 (**Lỗi #5, #6, #7, #8**) cùng vòng **kiểm thử & sửa lỗi UX/UI trực tiếp trên trình duyệt** thực hiện ngày **17/12/2026** cho cả hai trang `/` (`/?all=1`) và `/planner.html` trên nhánh `fix/algo-logic-phase2` (tách từ `main` commit `21c3b08`, PR #44).

---

## 1. Tổng quan đợt sửa lỗi

| # | Nhóm lỗi | Mức độ | Trạng thái | Commit chính |
|---|---|---|---|---|
| **5** | Thiếu chặng di chuyển liên tỉnh giữa các ngày khác tỉnh | Cao | **Đã fix** | `c92c473` |
| **6** | Phân cụm `Group` mất cân đối (trộn tỉnh / 1 điểm lẻ xa) & dồn điểm trùng chủ đề | Trung bình | **Đã fix** | `866a4d2` |
| **7** | UI chưa hiển thị `budgetAdvice` / `relaxations`, lỗi ngầm Q7 `lodgingNightsMode` & lệch `/planner.html` | Trung bình | **Đã fix** | `2f2c01e` |
| **8** | Sạn tag dữ liệu (`pets`, `children`/`seniors`) & 2 cặp POI trùng thực thể | Dữ liệu | **Đã fix** | `07ef472` |
| **7b** *(UX/UI thực tế)* | Quick-apply kẹt HTML5 `step="100000"`, vòng lặp `NO_FEASIBLE_SET`, tab khó phân biệt, lệch Q5/ngôn ngữ/bố cục | Cao / Trung bình | **Đã fix & xác minh trực tiếp** | `5f36886` |

---

## 2. Chi tiết các lỗi đã khắc phục

### Lỗi #5 — Di chuyển liên tỉnh giữa các ngày khác tỉnh (`c92c473`)
- **Nguyên nhân:** Khi lịch trình nhiều ngày chuyển từ tỉnh A sang tỉnh B, `ScheduleStep` và `AttachStep` không chèn chặng di chuyển liên tỉnh, khiến ngày mới vẫn bắt đầu từ `08:00` tại tỉnh B với `0` phút và `0đ` di chuyển liên tỉnh.
- **Đã sửa:**
  - Tạo `src/VietNamTrip.Core/interProvinceTravel.js` (`resolveDayAnchor`, `estimateInterProvinceTransfer`): ước lượng chặng đường bộ (`road`, `<= 500 km`) hoặc đường bay (`flight`, `> 500 km`, tính thêm thời gian làm thủ tục sân bay) theo khoảng cách Haversine tất định; chuẩn hóa chi phí theo đơn vị mỗi xe (`costVnd`) để khớp bất biến `dayBudget.transportVnd === transport[i].totalCostVnd * vehicles`.
  - Cập nhật `src/VietNamTrip.Core/schedule.js`: lùi giờ bắt đầu ngày đổi tỉnh sau thời điểm đến tỉnh mới và tự chèn nghỉ trưa `60` phút hợp lý nếu giờ đến rơi vào `11:00–13:00`.
  - Cập nhật `src/VietNamTrip.Core/attach.js` & `web/plannerViews.js`: gắn chặng `isInterProvince: true` vào đầu `transport[i].segments`, xuất `interProvinceTransfer` vào `route[i]` & `transport[i]` (giữ `route[i].travelMinutes` là thời gian di chuyển nội ngày để không gây vi phạm giả `maxTravelMinutes`), và hiển thị chặng liên tỉnh trên giao diện.

### Lỗi #6 — Cân bằng phân cụm `Group` theo tỉnh & giảm trùng chủ đề trong ngày (`866a4d2`)
- **Nguyên nhân:** `GroupStep` trước đó chạy K-means phẳng trên tập POI nhiều tỉnh nên có thể trộn 2 tỉnh trong cùng 1 ngày hoặc tạo ngày lẻ 1 điểm xa; chưa có cơ chế tách điểm cùng loại hình (`primaryThemeOf`).
- **Đã sửa:**
  - Tạo `src/VietNamTrip.Core/groupBalance.js`: bổ sung `allocateProvinceDays` (phân bổ số ngày theo tỷ lệ POI bằng phương pháp Largest Remainder + xếp thứ tự tỉnh theo láng giềng gần nhất), `primaryThemeOf`, `clusterDiversityPenalty`, `clusterImbalancePenalty`, `mixedProvincePenalty`, và `rebalanceClusterList` theo cơ chế **2 pha** (Pha 1 chỉ di chuyển để xử lý vi phạm trần cứng; Pha 2 chỉ hoán đổi/dịch chuyển trong bán kính `35 km` khi không còn vi phạm cứng nhằm cân đối số điểm và giảm trùng chủ đề mà vẫn bảo toàn các ca biên ngân sách hẹp).
  - Cập nhật `src/VietNamTrip.Core/group.js` tích hợp phân ngày theo tỉnh khi `1 < số tỉnh <= days` và gọi cân bằng 2 pha.

### Lỗi #7 — Hiển thị `budgetAdvice` / `relaxations`, sửa Q7 và đồng bộ `/planner.html` (`2f2c01e`)
- **Nguyên nhân:** UI chưa hiển thị thẻ `budgetAdvice` khi thất bại và banner `relaxations` khi nới lỏng thành công; Q7 `lodging_nights_mode` trên `/` dùng sai khóa `prompt` và `type: "single"` nên không render dropdown; `/planner.html` còn hiển thị bảng kết quả cũ Giai đoạn 3 thay vì 4 tab lịch trình hoàn chỉnh.
- **Đã sửa:**
  - `web/plannerViews.js`: bổ sung `formatRelaxationItem`, `buildRelaxationBanner`, `renderFailureAdvice` (hiển thị cận dưới ăn+ở, chi phí/ngày, số ngày gợi ý, các bước đã nới lỏng và nút áp dụng nhanh ngân sách/số ngày).
  - Tách `web/plannerQuestions.js` từ `web/planner.js`, sửa Q7 đúng chuẩn `step: 7, title, type: "single_select"`, đồng bộ `/planner.html` sang `<script type="module">` dùng chung `plannerViews.js` và bổ sung Q7.

### Lỗi #8 — Chuẩn hóa tag dữ liệu & loại bỏ POI trùng thực thể (`07ef472`)
- **Đã sửa trong `data/pois.json` & `data/edges.json`:**
  - Bổ sung tag `"pet-friendly"` cho 3 quán ăn chính tại Lâm Đồng (`nam_nuong`, `nhat_nang_ca_phe_mi_chay`, `nha_hang_nhu_ngoc`) và gỡ tag `"outdoor"` bị lặp ở `puppy_farm`, `vuon_hoa_da_lat`.
  - Cập nhật `langbiang` (`difficulty: "moderate"`, thêm `"steep"`, `"trekking"`) và `thac_datanla` (thêm `"steep"`, `"stairs"`, `"high-risk"`) để lọc an toàn cho nhóm `children` / `seniors`.
  - Xóa 2 bản ghi trùng thực thể (`lying_dragon_mountain` trùng `hang_mua`; `mo_da_nui_voi` trùng `nui_voi`) cùng `64` cạnh liên quan (`984 → 982` POI, `13.875 → 13.811` cạnh).

### Lỗi #7b — Kiểm thử UX/UI trực tiếp trên trình duyệt & khắc phục dứt điểm các lỗi giao diện
Khi chạy server thật (`http://localhost:3000`) và kiểm thử toàn bộ luồng người dùng trên cả `/?all=1` và `/planner.html`, tớ phát hiện và khắc phục thêm các lỗi thực tế sau:
1. **Kẹt HTML5 `step="100000"` khi bấm nút gợi ý ngân sách (`/planner.html`):** Đổi `#q-budget` sang `step="1000"` và đồng bộ `min="100000"` trên cả `/` và `/planner.html` để mức ngân sách thấp (như `500.000 VND`) đi tới API và hiển thị `.failure-advice` thay vì bị trình duyệt chặn.
2. **Vòng lặp `NO_FEASIBLE_SET` ở nút áp dụng nhanh ngân sách:** Bổ sung `computeRecommendedBudget(minBudgetVnd, currentBudgetVnd)` trong `web/plannerViewFormatters.js` (làm tròn lên bội `100.000đ` với hệ số `1,5×` cận dưới ăn+ở để bù vé tham quan & đi lại, và tự tăng tiếp nếu ngân sách hiện tại đã cao hơn) đồng thời kiểm tra `currentDays` để nút giảm ngày không lặp lại đúng số ngày vừa thất bại.
3. **Tab kết quả dính liền & không phân biệt tab đang chọn trên `/planner.html`:** Tạo stylesheet dùng chung `web/planner.css` và chuẩn hóa thanh tab theo ARIA (`role="tablist"`, `role="tab"`, `aria-selected`, hỗ trợ phím mũi tên trái/phải, màu nền + đường gạch chân rõ theo WCAG 1.4.1, vừa khít 1 dòng trong sidebar `340px`).
4. **Giới hạn Q5 (tối đa 3 sở thích), xóa trạng thái cũ & đồng nhất Tiếng Việt:** Bổ sung `attachMaxSelectGuard` hiển thị phản hồi trực tiếp `aria-live="polite"` trên cả 2 trang; xóa kết quả cũ khi form lỗi và gỡ dòng lỗi thô trùng lặp trên `/`; Việt hóa thống nhất giao diện, ánh xạ tên tỉnh đầy đủ (`Hà Nội → Ninh Bình`, `Đà Nẵng → Hà Nội`), đặt mặc định `startDate = 2026-12-10`, đưa danh sách 34 tỉnh vào khung cuộn `.province-list`, giới hạn chiều cao cuộn `<details>` (`max-height: 260px`), sửa `<title>` `/planner.html` thành `(Q1–Q7)` và sửa lỗi trùng khóa `step` ở Q2 (`inputStep: 1000`).

---

## 3. Phương pháp & Kết quả xác minh cuối

- **Unit & Regression Tests (`npx.cmd vitest run --fileParallelism=false`):** **24/24 file test PASS, 349/349 test PASS** (trong đó `tests/VietNamTrip.Tests/regressionFix5To8.test.js`: **11/11 PASS**, không làm yếu bất kỳ test cũ nào).
- **Data Validation (`npm.cmd run validate:data` & `validate:data:strict`):** **0 lỗi, 0 cảnh báo**.
- **End-to-End Pipeline (`npm.cmd run e2e`):** **Trạng thái: OK** (`exit code 0`).
- **Syntax Check (`node --check`):** PASS toàn bộ file Core & Web thay đổi.
- **Kiến trúc mã nguồn (`check_architecture.py --scope changed --fail-on-warn`):** **RESULT: PASS (`FAIL: 0, WARN: 0`)**.
- **Kiểm thử UX/UI thực tế trên trình duyệt (`http://localhost:3000/?all=1` & `/planner.html`):** **ALL PASS**, `0` console error, `0` failed HTTP request; luồng thất bại `500.000đ` → bấm `Tăng ngân sách lên 3.400.000 VND` → bấm `Tạo lịch trình` thành công ngay lượt đầu trên cả 2 trang; đa tỉnh hiển thị đúng chặng `Đường bộ` / `Máy bay` với tên tỉnh Tiếng Việt và 4 tab vừa khít 1 dòng.

---

## 4. Ghi nhận các điểm tồn đọng nhỏ cho tương lai (Low)

- **Dữ liệu (`data/`):** `thai_nguyen` chưa có POI loại `pharmacy`; tên `"Hồ Chí Minh City"` trong `provinces.json` còn pha tiếng Anh; một vài quán ăn sáng có tên dạng bar/chữ thường cần nhóm dữ liệu rà soát thêm nếu muốn tăng độ hoàn thiện.
- **UX / Bản đồ:** Q4 đang dùng checkbox độc lập cho cả loại nhóm (`Đi một mình`/`Gia đình`) và điều kiện bổ trợ (`Có trẻ nhỏ`/`Người lớn tuổi`/`Thú cưng`); nhãn bản đồ `Bắc Ninh` / `Quảng Ninh` hơi sát nhau ở mức zoom toàn quốc.
