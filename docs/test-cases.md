# Kịch bản kiểm thử toàn diện VietNamTrip (Lỗi #3 → #8)

> Tài liệu hướng dẫn kiểm thử trên giao diện Web (`http://localhost:3000`) và ánh xạ với bộ test tự động Vitest.
> - **Phần 1 (Lỗi #3 & #4):** Các lỗi **đã fix** — có thể chạy kiểm chứng ngay trên Web và khớp 1-1 với `tests/VietNamTrip.Tests/regressionFix3And4.test.js`.
> - **Phần 2 (Lỗi #5 → #8):** Các lỗi **chưa fix** — kịch bản chuẩn bị sẵn để kiểm chứng sau khi fix từng lỗi (KHÔNG đưa vào test tự động trước khi sửa).

---

## Phần 1 — Kịch bản kiểm thử Web cho Lỗi #3 & #4 (ĐÃ FIX)

### Nhóm Lỗi #3 — Cảnh báo sạch, không còn warning "ma" & không trùng lặp

| Mã | Input nhập trên Web | Mục tiêu kiểm tra | Kết quả kỳ vọng trên UI |
|---|---|---|---|
| **W3.1** | `2027-02-12`, `3` ngày, `15.000.000 VND`, **Ninh Bình**, `Solo (1)`, `Nature + Culture`, `Relaxed` (hoặc gọi API kèm `mustVisit: ["non_existent_poi_xyz"]`) | Tỉa bớt điểm theo `Relaxed` xong không còn cảnh báo giả của lượt nháp. | Không có `DAY_ACTIVE_TIME_EXCEEDED` / `STOP_CLOSED_VIOLATION` / `DAY_TRAVEL_EXCEEDED`. Nếu truyền điểm `mustVisit` không tồn tại chỉ hiện đúng **1** `MUST_VISIT_NOT_FOUND`. |
| **W3.2** | `2026-12-25`, `4` ngày, `100.000.000 VND`, **Ninh Bình + Thái Nguyên**, `Solo (1)`, `Nature + Culture`, `Balanced` | Hành trình đa tỉnh trước đây hay văng warning giả Ngày 1–2. | **0 warning** giả (`STOP_CLOSED_VIOLATION`, `DAY_ACTIVE_TIME_EXCEEDED` biến mất hoàn toàn). |
| **W3.3** | `2026-12-25`, `4` ngày, `400.000.000 VND`, **Bắc Ninh + Lâm Đồng**, `Friends (10)`, `Nature + Culture`, `Balanced` | Hành trình đông người đa tỉnh sạch warning. | **0 warning** giả hoặc trùng lặp ở các tab `Attach` / `Validate`. |
| **W3.4** | `2026-12-25`, `2` ngày, `15.000.000 VND`, **Lâm Đồng**, `With pets (2)`, `Nature`, `Relaxed` | Warning `NO_INDOOR_BACKUP` chỉ báo cho điểm thực sự nằm trong lịch cuối, không nhân đôi. | Chỉ báo `NO_INDOOR_BACKUP` cho điểm có mặt trong `Activities` (`Puppy Farm` ngày 1, `Vườn hoa Đà Lạt` ngày 2), mỗi cặp `(code, day, poiId)` chỉ xuất hiện **1 lần**. |

### Nhóm Lỗi #4 — Chi phí theo `headcount`, phòng/xe, số đêm khách sạn & cận dưới

| Mã | Input nhập trên Web | Mục tiêu kiểm tra | Kết quả kỳ vọng trên UI (`Attach` → `Budget / Food / Lodging / Transport`) |
|---|---|---|---|
| **W4.1** | `2026-12-25`, `1` ngày, `500.000 VND`, **Lâm Đồng**, `Solo (1)`, `Nature + Culture`, `Relaxed`, `N - 1 nights` | Chuyến đi 1 ngày không bị tính tiền phòng làm vượt ngân sách 500k. | Lập lịch thành công (`within budget`). Mục `Budget` ghi `1 guest(s), 1 room(s), 1 vehicle(s), 0 night(s)`; mục `Lodging` ghi `Day 1: No overnight stay (0 VND)`. |
| **W4.2** | `2026-12-25`, `1` ngày, `5.000.000 VND`, **Ninh Bình**, `Couple (2)`, `Nature`, `Balanced`, chọn **`N nights (every day)`** | Chọn `n_nights` nhưng đi 1 ngày vẫn phải là `0` đêm. | `Budget` vẫn hiển thị `0 night(s)`; `Lodging` hiển thị `Day 1: No overnight stay (0 VND)`. |
| **W4.3** | `2026-12-25`, `3` ngày, `50.000.000 VND`, **Quảng Ninh**, `Friends (5)`, `Nature + Culture`, `Balanced`, `N - 1 nights` | Kiểm tra làm tròn lên khi số khách lẻ (`5` người → `3` phòng, `2` xe). | `Budget` ghi `5 guest(s), 3 room(s), 2 vehicle(s), 2 night(s)`. `Food` hiển thị `... x 5 = ...`, `Lodging` ngày 1–2 hiển thị `... x 3 rooms = ...`, ngày 3 `No overnight stay (0 VND)`, `Transport` hiển thị `... x 2 vehicles = ...`. |
| **W4.4** | `2026-12-25`, `4` ngày, `400.000.000 VND`, **Bắc Ninh + Lâm Đồng**, `Friends (10)`, `Nature + Culture`, `Balanced`, test lần lượt **`N - 1 nights`** rồi **`N nights`** | So sánh `10` người (`5` phòng, `3` xe): `3` đêm vs `4` đêm. | `Budget`: `10 guest(s), 5 room(s), 3 vehicle(s)`. Chế độ `N - 1` tính `3 night(s)` (Day 4 `No overnight stay (0 VND)`); chế độ `N nights` tính `4 night(s)` và tổng tiền tăng đúng `5 × giá phòng Day 4`. |
| **W4.5** | `2026-12-25`, `4` ngày, **`10.000.000 VND`**, **Bắc Ninh + Lâm Đồng**, `Friends (10)`, `Nature + Culture`, `Balanced`, `N - 1 nights` | Nhóm 10 người với ngân sách 10M không đủ cận dưới (`~12.9M`). | API/Planner từ chối lập lịch (`ok: false`, không trả lịch lỗi), `budgetAdvice.minBudgetVnd > 10.000.000` (với `rooms: 5, nights: 3`). *(Lưu ý UI hiển thị chi tiết `budgetAdvice` sẽ hoàn thiện thêm ở Lỗi #7.)* |
| **W4.6** | `2026-12-10`, `3` ngày, **`2.500.000 VND`**, **Lâm Đồng**, `Friends (2)`, `Nature + Culture + Food`, `Packed`: so sánh `N - 1` vs `N nights` | Test biên ngân sách khi tự động nới lỏng nhịp `Packed → Relaxed`. | Với `N - 1` (`2` đêm): nới xuống `Relaxed` và **PASS** (`~2.285.600 VND <= 2.500.000`). Với `N nights` (`3` đêm): **FAIL** kèm `budgetAdvice.minBudgetVnd > 2.500.000`. |

---

## Phần 2 — Kịch bản kiểm thử Web cho Lỗi #5 → #8 (CHƯA FIX — dùng để nghiệm thu sau khi sửa từng lỗi)

### Lỗi #5 — Thiếu di chuyển liên tỉnh giữa các ngày (Mức độ: Cao)

| Mã | Input test | Hiện trạng lỗi trước khi fix | Tiêu chí PASS sau khi fix Lỗi #5 |
|---|---|---|---|
| **W5.1** | `2026-12-25`, `4` ngày, `100.000.000 VND`, **Ninh Bình + Thái Nguyên**, `Solo (1)`, `Nature + Culture`, `Balanced` | Ngày 2 ở Ninh Bình → Ngày 3 sang Thái Nguyên không có chặng liên tỉnh (`0` phút, `0 VND`). | Khi ngày `i` và ngày `i+1` khác tỉnh phải phát sinh leg chuyển tỉnh (`route`/`transport`), tính thời gian và chi phí di chuyển hợp lý (không khởi hành `08:00` tức thời như cùng tỉnh). |
| **W5.2** | `2026-12-25`, `4` ngày, `400.000.000 VND`, **Bắc Ninh + Lâm Đồng**, `Friends (10)`, `Nature + Culture`, `Balanced` | Bắc Ninh → Lâm Đồng (~1.400 km) cũng tốn `0` phút / `0 VND` di chuyển liên tỉnh. | Có leg di chuyển/mô tả chuyển tỉnh Bắc Ninh → Lâm Đồng (nhân theo `vehicles` hoặc chi phí chặng liên tỉnh tương ứng) và trừ thời gian ngày chuyển tỉnh hợp lý. |
| **W5.3** | `2026-12-25`, `5` ngày, `30.000.000 VND`, **Quảng Ninh + Ninh Bình + Bắc Ninh**, `Friends (2)`, `Nature + Culture`, `Balanced` | Chuỗi 3 tỉnh miền Bắc qua 2 lần đổi tỉnh đều mất dấu chi phí/thời gian chuyển vùng. | Mỗi lần đổi tỉnh trong `route` đều có chặng trung chuyển giữa hai điểm lưu trú/tỉnh tương ứng và tổng tiền `Transport` phản ánh đúng. |

### Lỗi #6 — Phân cụm `Group` mất cân đối & trùng loại hình trong ngày (Mức độ: Trung bình)

| Mã | Input test | Hiện trạng lỗi trước khi fix | Tiêu chí PASS sau khi fix Lỗi #6 |
|---|---|---|---|
| **W6.1** | `2026-12-25`, `4` ngày, `400.000.000 VND`, **Bắc Ninh + Lâm Đồng**, `Friends (10)`, `Nature + Culture`, `Balanced` | Day 4 chỉ ghép điểm trung tâm gần (`Puppy Farm`, `Thác Datanla`) với `Chợ Di Linh` đi đường >120 phút, hoặc đẩy 1 điểm xa lẻ loi 1 ngày. | Cụm `Group` cân bằng số lượng/thời gian di chuyển giữa các ngày trong cùng tỉnh, không đẩy 1 điểm xa thành ngày riêng kém hiệu quả nếu có thể gom cụm hợp lý. |
| **W6.2** | `2026-12-25`, `3` ngày, `25.000.000 VND`, **Quảng Ninh**, `Friends (2)`, `Nature + Culture`, `Balanced` | Các điểm gần giống nhau (cùng tag chùa/bảo tàng/vịnh) dễ bị dồn chung 1 ngày. | Phân bổ đa dạng loại hình qua các ngày; không xếp liên tiếp các điểm gần trùng chủ đề vào cùng một buổi khi còn ngày khác trống. |
| **W6.3** | `2026-12-25`, `7` ngày, `50.000.000 VND`, **Lâm Đồng**, `Couple (2)`, `Nature + Culture + Photography`, `Packed` | Số điểm chia giữa 7 ngày không đều (ngày 5–6 điểm, ngày 1–2 điểm). | Độ lệch số điểm giữa các ngày cùng tỉnh nằm trong biên hợp lý theo `pace` và không bỏ trống ngày bất hợp lý. |

### Lỗi #7 — UI chưa hiển thị `budgetAdvice` / `relaxations` & lệch `/planner.html` (Mức độ: Trung bình)

| Mã | Input test | Hiện trạng lỗi trước khi fix | Tiêu chí PASS sau khi fix Lỗi #7 |
|---|---|---|---|
| **W7.1** | `2026-12-10`, `3` ngày, `1.000.000 VND`, **Hà Nội**, `Friends (2)`, `Nature + Culture + Food`, `Packed` | Web chỉ hiện thông báo lỗi chung chung, không hiển thị `budgetAdvice` từ API. | Giao diện hiển thị rõ chi phí tối thiểu ước tính (`2.220.000 VND`), chi phí/ngày (`740.000 VND`), và số ngày gợi ý (`1 ngày`) kèm nút/hướng dẫn điều chỉnh. |
| **W7.2** | `2026-12-10`, `3` ngày, `2.500.000 VND`, **Lâm Đồng**, `Friends (2)`, `Nature + Culture + Food`, `Packed` | Web trả lịch thành công sau nới lỏng nhưng không báo cho người dùng biết `pace` đã bị hạ từ `Packed → Relaxed`. | Giao diện hiển thị banner/danh sách `relaxations` giải thích rõ những ràng buộc nào đã được nới lỏng để lập lịch thành công. |
| **W7.3** | Mở trực tiếp `http://localhost:3000/planner.html` | `/planner.html` còn hiển thị pipeline cũ (`Filter → Score → Select`) lệch hẳn so với trang chính `/`. | `/planner.html` được đồng bộ dùng luồng planner đầy đủ hoặc điều hướng thống nhất, không còn giao diện cũ lệch chức năng. |

### Lỗi #8 — Sạn tag dữ liệu (`pets`, `children`/`seniors`, POI trùng) (Mức độ: Dữ liệu)

| Mã | Input test | Hiện trạng lỗi trước khi fix | Tiêu chí PASS sau khi fix Lỗi #8 |
|---|---|---|---|
| **W8.1** | `2026-12-25`, `2` ngày, `15.000.000 VND`, **Lâm Đồng**, `With pets (2)`, `Nature`, `Relaxed` | Cả 6 bữa ăn đều có thể rơi vào 1 quán cà phê vì toàn tỉnh chỉ có 1 quán tag `pet-friendly`. | Dữ liệu `restaurant` cho `pets` ở Lâm Đồng được bổ sung/gắn tag đầy đủ và `validate:data:strict` vẫn `0 lỗi, 0 cảnh báo`, các bữa chính chọn được nhà hàng đa dạng hơn. |
| **W8.2** | `2026-12-25`, `2` ngày, `15.000.000 VND`, **Lâm Đồng**, `With children + With seniors (4)`, `Adventure + Nature`, `Relaxed` | Điểm mạo hiểm/leo dốc mạnh như `Langbiang` hoặc `Thác Datanla` vẫn lọt nhóm `children + seniors`. | Tag phù hợp độ tuổi/khả năng tiếp cận (`step-free`, `kid-friendly`, `senior-friendly`, `moderate-climb`...) được rà soát chuẩn xác, không đưa điểm leo núi/mạo hiểm vào nhóm nhạy cảm. |
| **W8.3** | `2027-02-12`, `3` ngày, `15.000.000 VND`, **Ninh Bình** & **Thái Nguyên** | Cặp trùng thực thể: `Hang Múa` & `Lying Dragon Mountain`, hoặc `Núi Voi` & `Mỏ đá Núi Voi` cùng xuất hiện trong 1 lịch trình. | Dữ liệu POI được gộp/chuẩn hóa ID hoặc loại bỏ bản trùng lặp; cùng một chuyến đi không còn xuất hiện 2 POI thực chất là một địa điểm. |
