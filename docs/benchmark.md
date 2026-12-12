# Kết quả Benchmark Pipeline & So sánh TSP (Task A2)

- **Dữ liệu:** 5 tỉnh demo (`lam_dong`, `thai_nguyen`, `bac_ninh`, `quang_ninh`, `ninh_binh`), ngân sách `30.000.000đ`, ma trận cạnh đã chạy Dijkstra mọi cặp nội tỉnh (D1).
- **Phương pháp:** Không random; Bảng 1 chạy 5 lần/kịch bản lấy trung vị và giá trị lớn nhất; Bảng 2 dùng 15 POI đầu theo `id` (khác điểm lưu trú đầu làm gốc/đích) của tỉnh `lam_dong`, lấy trung vị 3 lần đo.

## 1. Dự đoán trước khi đo
- Thời gian chạy của `HeldKarpOptimizer` ($O(n^2 \cdot 2^n)$) sẽ tăng gấp khoảng hơn 2 lần mỗi khi thêm 1 điểm; khi tăng thêm 3 điểm (từ $n = 12$ lên $n = 15$) có thể nhảy gấp khoảng 8–12 lần.
- Thời gian chạy của `NearestNeighborTwoOptOptimizer` gần như không đổi (dưới vài ms) ở $n \le 15$, và tại các giá trị $n$ nhỏ thường trùng hoặc rất sát nghiệm tối ưu.
- Toàn bộ pipeline 8 bước ngay cả ở kịch bản 5 tỉnh × 7 ngày sẽ hoàn thành rất xa giới hạn 5.000 ms của BR 8.3.5.

## 2. Bảng 1 — Thời gian chạy toàn bộ pipeline 8 bước

| Số tỉnh | Số ngày | Nhịp độ | Trung vị (ms) | Lớn nhất (ms) | ok | Điểm chọn | Validate bỏ |
|---:|---:|---|---:|---:|:---:|---:|---:|
| 1 | 1 | relaxed | 5.55 | 25.43 | true | 6 | 1 |
| 1 | 1 | balanced | 3.98 | 5.71 | true | 7 | 1 |
| 1 | 1 | packed | 5.29 | 5.87 | true | 8 | 2 |
| 1 | 3 | relaxed | 10.47 | 13.66 | true | 13 | 5 |
| 1 | 3 | balanced | 8.81 | 9.51 | true | 13 | 3 |
| 1 | 3 | packed | 7.25 | 7.81 | true | 13 | 3 |
| 1 | 7 | relaxed | 9.65 | 11.28 | true | 14 | 4 |
| 1 | 7 | balanced | 7.16 | 11.37 | true | 14 | 3 |
| 1 | 7 | packed | 8.50 | 9.44 | true | 14 | 3 |
| 3 | 1 | relaxed | 14.77 | 17.12 | true | 7 | 4 |
| 3 | 1 | balanced | 16.39 | 17.37 | true | 9 | 5 |
| 3 | 1 | packed | 19.31 | 26.25 | true | 11 | 6 |
| 3 | 3 | relaxed | 26.18 | 29.67 | true | 20 | 7 |
| 3 | 3 | balanced | 25.82 | 26.73 | true | 24 | 7 |
| 3 | 3 | packed | 36.74 | 47.58 | true | 26 | 11 |
| 3 | 7 | relaxed | 84.71 | 87.30 | true | 39 | 12 |
| 3 | 7 | balanced | 101.33 | 102.12 | true | 41 | 10 |
| 3 | 7 | packed | 87.00 | 92.95 | true | 41 | 10 |
| 5 | 1 | relaxed | 26.49 | 28.87 | true | 7 | 6 |
| 5 | 1 | balanced | 32.34 | 35.38 | true | 9 | 7 |
| 5 | 1 | packed | 31.65 | 34.74 | true | 11 | 6 |
| 5 | 3 | relaxed | 53.01 | 58.18 | true | 21 | 9 |
| 5 | 3 | balanced | 103.80 | 107.95 | true | 26 | 10 |
| 5 | 3 | packed | 219.37 | 226.32 | true | 30 | 15 |
| 5 | 7 | relaxed | 105.01 | 111.68 | true | 45 | 15 |
| 5 | 7 | balanced | 154.50 | 160.88 | true | 52 | 16 |
| 5 | 7 | packed | 191.25 | 196.44 | true | 57 | 21 |

## 3. Bảng 2 — So sánh Held-Karp với NN + 2-opt (tỉnh `lam_dong`)

| n | Held-Karp (ms) | NN + 2-opt (ms) | Held-Karp (phút) | NN + 2-opt (phút) | Chênh lệch (%) |
|---:|---:|---:|---:|---:|---:|
| 5 | 0.03 | 0.08 | 259 | 259 | 0.00% |
| 8 | 0.14 | 0.37 | 264 | 264 | 0.00% |
| 10 | 0.51 | 0.37 | 265 | 266 | 0.38% |
| 12 | 2.36 | 0.67 | 266 | 268 | 0.75% |
| 15 | 25.39 | 2.72 | 314 | 315 | 0.32% |

## 4. Nhận xét đối chiếu dự đoán

- **Đạt chuẩn BR 8.3.5:** Cả 27/27 kịch bản chạy ổn định; trường hợp lâu nhất (5 tỉnh × 3 ngày, nhịp `packed`) chỉ tốn **226.32 ms**, thấp hơn rất nhiều so với giới hạn 5.000 ms (5 giây).
- **Tốc độ tăng của Held-Karp khớp dự đoán hàm mũ $O(n^2 \cdot 2^n)$:** Khi tăng từ $n = 12$ lên $n = 15$ (thêm 3 điểm), thời gian Held-Karp tăng khoảng **10.8 lần** (từ 2.36 ms lên 25.39 ms), trung bình hơn 2 lần mỗi khi thêm 1 điểm.
- **NN + 2-opt rất nhanh nhưng đánh đổi độ tối ưu nhỏ:** Thời gian chạy của NN + 2-opt luôn dưới **2.72 ms** (gần như phẳng theo $n$), với độ lệch tối đa so với nghiệm tối ưu Held-Karp là **0.75%**.
- **Cơ sở biện luận ngưỡng 15 điểm:** Tại $n = 15$, Held-Karp vẫn nằm trong vùng chấp nhận được (~25.39 ms) và cho nghiệm chính xác tuyệt đối trên ma trận đường ngắn nhất đã xử lý Dijkstra (D1); vượt quá 15 điểm chi phí bộ nhớ/thời gian tăng bội số theo $2^n$ nên chuyển sang NN + 2-opt là hợp lý.
