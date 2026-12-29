# PROGRESS

Bàn giao giữa các giai đoạn. Mỗi trưởng giai đoạn ghi 5–10 dòng khi kết thúc.

## Giai đoạn 1: Khởi động (trưởng: D, hạn 20/10/2026)
- Đã xong: repo khung, package.json, server Express tối thiểu, sanity test, .gitignore, .env.example, cây thư mục theo mục V.4.
- Quyết định mới: không có.
- Bẫy cần tránh:
  - Không commit `.env`. Chỉ `.env.example` lên GitHub.
  - Không sửa trực tiếp trên `main`. Mọi thay đổi qua Pull Request.
  - Khoá Google Maps phải giới hạn theo domain trước khi dùng.
- Còn mở: xem mục IX của `VietNamTrip_Giai_Doan_1_final.pdf`.

## Giai đoạn 3: Nửa đầu pipeline (trưởng: A, cập nhật 29/11/2026)
- Đã xong (Role A): hoàn thành 3 bước Filter (`PR #8`), Score + `config/score.json` (`PR #9`), và Select (`KnapsackSelector` — 0/1 knapsack DP 1 chiều kèm truy vết, giữ POI pinned, tie-break, chống trùng lặp gần giống) trên nhánh `feature/a-select`; toàn bộ 183 test Vitest pass.
- Quyết định mới: `KnapsackSelector` chỉ chọn `attraction` và `experience` (nhà hàng, lodging, y tế để bước Attach lo); POI có `Score <= 0` bị loại trước Select; Q10 nhân `wr` rồi chuẩn hoá lại tổng trọng số = 1; dữ liệu cũ hơn 12 tháng trừ `0.1`.
- Bẫy & điểm nghẽn hiện tại: `data/pois.json` hiện 0/35 POI qua Filter thật do thiếu `lat`, `lon`, `price_vnd`, `last_verified`; `context.json` mới có 1 dòng; `edges.json` đang lưu cạnh hai chiều trái schema.
- Còn mở cần nhóm chốt: trọng số khởi đầu trong `config/score.json`, quy ước tag mới (`allergy-safe:<chất>`, `pet-friendly`, `steep`, `stairs`, `high-risk`), `C(p)` có nhân `headcount` không, và xử lý khung giờ qua nửa đêm.

## Giai đoạn 5 & Sửa lỗi tổng thể Đợt 1–2 (trưởng/thực hiện: A, cập nhật 17/12/2026)
- Đã xong (GĐ5 & Đợt 1 — đã merge `main`): hoàn thành cận dưới ngân sách `estimateMinFeasibleBudget` (PR #36), nới lỏng ràng buộc mềm `planWithRelaxation` (PR #37, #40), benchmark hiệu năng `scripts/benchmark.js` + `docs/benchmark.md` (PR #38), tích hợp chống lịch xấu `D2` (PR #41), và sửa Lỗi #1–#4 (ăn uống không đè lịch & loại cà phê thuần khỏi bữa chính, ép trần `poisPerDay` & `bufferRatio`, dọn warning giả/trùng lặp, tính chi phí theo `headcount`/phòng/xe & chế độ đêm khách sạn — PR #43).
- Đã xong (Đợt 2 & Kiểm thử UX/UI thực tế — `fix/algo-logic-phase2`, PR #44 ngày `17/12/2026`):
  - **Lỗi #5**: Bổ sung chặng di chuyển liên tỉnh (`road` <= 500 km, `flight` > 500 km), lùi giờ xuất phát ngày đổi tỉnh, cộng chi phí theo xe và hiển thị trên giao diện (`interProvinceTravel.js`).
  - **Lỗi #6**: Cân bằng phân cụm `Group` theo tỉnh (Largest Remainder + láng giềng gần nhất) và cân bằng 2 pha giảm trùng chủ đề trong bán kính 35 km (`groupBalance.js`).
  - **Lỗi #7 & #7b (UX/UI thực tế trên `/?all=1` và `/planner.html`)**: Hiển thị `budgetAdvice` / `relaxations`, sửa Q7 `lodgingNightsMode` & tiêu đề `/planner.html` (`Q1–Q7`), sửa kẹt HTML5 `step="100000"` và vòng lặp `NO_FEASIBLE_SET` khi bấm nút áp dụng nhanh ngân sách (`computeRecommendedBudget`), chuẩn hóa thanh tab ARIA (`planner.css`, `plannerViewFormatters.js`), đồng bộ giới hạn tối đa 3 sở thích Q5 có thông báo trực tiếp, và Việt hóa thống nhất giao diện.
  - **Lỗi #8 (Dữ liệu)**: Chuẩn hóa tag `pet-friendly` cho quán ăn chính ở Lâm Đồng, gắn tag an toàn cho `langbiang`/`thac_datanla`, xóa 2 POI trùng thực thể (`lying_dragon_mountain`, `mo_da_nui_voi`) cùng 64 cạnh liên quan (`982` POI / `13.811` cạnh).
  - **Xác minh**: `24/24` file test (`349/349` test) PASS, `validate:data:strict` `0/0`, `e2e` `OK`, `check_architecture.py` `PASS (FAIL: 0, WARN: 0)`, kiểm thử trình duyệt trực tiếp cả 2 trang `0` console/network error.
- Quyết định mới: Chi phí di chuyển liên tỉnh lưu theo đơn vị mỗi xe (`costVnd`) để giữ bất biến `dayBudget.transportVnd === transport[i].totalCostVnd * vehicles`; nút áp dụng nhanh ngân sách đề xuất mức có biên an toàn `1,5×` cận dưới ăn+ở (làm tròn 100k) để tránh vòng lặp thất bại khi thiếu vé/di chuyển.
- Bẫy cần tránh:
  - Không khởi tạo lặp nhiều `new TripPlannerFacade()` mặc định (34 tỉnh) trong test mới để tránh kéo `shortestPaths.test.js` sát timeout 5000ms; chạy Vitest tuần tự file bằng `npx vitest run --fileParallelism=false`.
  - Khi thêm nút điền tự động vào `<input type="number">`, luôn kiểm tra đồng bộ `min`/`step` HTML5 và tránh đặt trùng tên khóa object (`step` vs `inputStep`).
- Còn mở (mức Low, xem chi tiết tại `docs/bugfix-report-phase2.md`): `thai_nguyen` chưa có POI `pharmacy`, nhãn `"Hồ Chí Minh City"` trong `provinces.json`, rà soát thêm vài quán ăn sáng có tên dạng bar/chữ thường, tách Q4 loại nhóm vs điều kiện bổ trợ, và tinh chỉnh nhãn bản đồ Bắc Ninh/Quảng Ninh.

## Sửa tám bước (D, 22/12/2026)
- Đã xong: knapsack hai chiều (giờ và tiền), một bảng chia ví dùng chung (`budgetPlan`), mỗi tỉnh có ít nhất một ngày, Held-Karp có giờ đóng cửa, Validate không trả lịch thiếu ngày, giường, bữa hay tỉnh. Trang hậu trường nói rõ vì sao mỗi bước ra kết quả đó.
- Số đo (`npm run health`, 304 chuyến): lịch ok mà hỏng 76 xuống 0, lịch lành 191 lên 228, điểm chọn rồi bị bỏ 53,8% xuống 9,2%.
- Bẫy cần tránh: bộ dữ liệu giả trong test phải có ít nhất một quán ăn, nếu không sẽ gặp `MEAL_MISSING`.
- Còn mở: A xác nhận `C(p)` nhân `headcount`; `lai_chau` chưa có chỗ ngủ trong dữ liệu nên chuyến qua đêm ở đó bị từ chối.

## Hoàn thiện dữ liệu 34 tỉnh, StayZones, Buổi tối & UI Nature Organic Eco (23–29/12/2026)
- Đã xong:
  - **Dữ liệu 34 tỉnh đầy đủ**: nâng lên **`1.775` POI** (đủ 8 loại, đã bổ sung chỗ ngủ cho `lai_chau`), **`46.262` cạnh nội tỉnh** (`n(n-1)/2` mỗi tỉnh, 0 cạnh liên tỉnh) và **`408` dòng context** (`34 × 12` tháng); `validate:data:strict` đạt `0 lỗi / 0 cảnh báo`.
  - **Buổi tối & StayZones (`PR #56`, `#58`, `#59`)**: bổ sung đồng hồ buổi tối thứ 2 (`evening.js`, `21:30` / `22:30` / `23:30`), chi phí đổi khách sạn trong tỉnh (`hotelTransferBetween`), và chọn vùng lưu trú trước khi chạy 2D Knapsack (`stayZones.js`: Union-Find ≤ 30 phút + DP tối đa 3 vùng, ngưỡng lời ≥ 5%).
  - **Đo sức khỏe & kiểm thử**: `npm run health` trên `304` chuyến đạt **`250` lịch thành công / `0` lịch hỏng / `54` từ chối** (tỉ lệ điểm bị bỏ giảm từ **`53,8%` → `8,7%`**); bộ kiểm thử hiện có **`34` file test Vitest** (thêm `provinceGame.test.js`, `stayZones.test.js`, `stayZonesPipeline.test.js`, `evening.test.js`, ...).
  - **Giao diện tiếng Anh, Algorithm Backstage & Theme mới (`PR #61`, `#62`, nhánh `style/nature-organic-eco-map-colors`)**: chuyển toàn bộ giao diện người dùng và **Algorithm Backstage** (`/#backstage`) sang tiếng Anh, áp dụng theme **Nature Organic Eco** (màu nền `#F5F1E8`, xanh rêu `#2D5A3D`, font `Fraunces` + `Plus Jakarta Sans`), mở chơi tự do 34 tỉnh kèm nút `Quick solve` (`web/provinceGame.js`, reset tiến độ mỗi lần tải lại trang), sửa câu báo ngân sách & gửi Wishlist vào lập lịch.
  - **Tài liệu & README (`29/12/2026`)**: viết lại hoàn chỉnh `README.md` kèm hướng dẫn chạy trên Windows PowerShell, 4 ảnh chụp thực tế và demo GIF (`docs/screenshots/vntrip-demo.gif`); đồng bộ các file `.md` trong `docs/`.
- Còn mở (ghi nhận minh bạch): `1.124/1.775` POI (~63,3%) chưa có `popularity` (mặc định `0.5`); `0` cạnh liên tỉnh (ước lượng qua `interProvinceTravel.js`); `Validate` chiếm ~45% thời gian chạy (~55 ms cho 5 tỉnh × 7 ngày); tỉ lệ bỏ điểm vì tiền còn `5,1%` (mục tiêu `5%`); `PrefixTrie` và `NN + 2-opt` hiện chạy trong test/benchmark/Backstage; `config/score.json` và `paceConfig.js` vẫn giữ hai nguồn cho số điểm/ngày (`balanced: 3.5` vs `[3, 4]`).
