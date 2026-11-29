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
