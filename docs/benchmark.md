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
| 1 | 1 | relaxed | 3.82 | 14.97 | true | 3 | 0 |
| 1 | 1 | balanced | 3.32 | 3.92 | true | 4 | 0 |
| 1 | 1 | packed | 2.94 | 3.32 | true | 5 | 0 |
| 1 | 3 | relaxed | 6.80 | 9.05 | true | 9 | 1 |
| 1 | 3 | balanced | 8.87 | 11.89 | true | 11 | 1 |
| 1 | 3 | packed | 7.93 | 10.13 | true | 12 | 0 |
| 1 | 7 | relaxed | 5.52 | 6.44 | true | 11 | 0 |
| 1 | 7 | balanced | 5.40 | 5.97 | true | 12 | 0 |
| 1 | 7 | packed | 5.08 | 5.64 | true | 12 | 0 |
| 3 | 1 | relaxed | 1.66 | 2.05 | false | 0 | 0 |
| 3 | 1 | balanced | 1.55 | 1.94 | false | 0 | 0 |
| 3 | 1 | packed | 1.51 | 1.53 | false | 0 | 0 |
| 3 | 3 | relaxed | 5.69 | 6.74 | true | 9 | 0 |
| 3 | 3 | balanced | 8.59 | 9.51 | true | 11 | 1 |
| 3 | 3 | packed | 13.82 | 13.98 | true | 15 | 2 |
| 3 | 7 | relaxed | 12.33 | 12.70 | true | 20 | 1 |
| 3 | 7 | balanced | 9.77 | 10.33 | true | 26 | 0 |
| 3 | 7 | packed | 66.33 | 68.31 | true | 34 | 0 |
| 5 | 1 | relaxed | 2.14 | 2.77 | false | 0 | 0 |
| 5 | 1 | balanced | 1.96 | 2.08 | false | 0 | 0 |
| 5 | 1 | packed | 1.90 | 2.61 | false | 0 | 0 |
| 5 | 3 | relaxed | 2.23 | 2.63 | false | 0 | 0 |
| 5 | 3 | balanced | 2.29 | 2.55 | false | 0 | 0 |
| 5 | 3 | packed | 2.33 | 2.46 | false | 0 | 0 |
| 5 | 7 | relaxed | 11.07 | 13.75 | true | 21 | 0 |
| 5 | 7 | balanced | 40.20 | 42.78 | true | 26 | 1 |
| 5 | 7 | packed | 29.39 | 29.52 | true | 33 | 1 |

## 3. Bảng 2 — So sánh Held-Karp với NN + 2-opt (tỉnh `lam_dong`)

| n | Held-Karp (ms) | NN + 2-opt (ms) | Held-Karp (phút) | NN + 2-opt (phút) | Chênh lệch (%) |
|---:|---:|---:|---:|---:|---:|
| 5 | 0.02 | 0.04 | 259 | 259 | 0.00% |
| 8 | 0.09 | 0.12 | 264 | 264 | 0.00% |
| 10 | 0.42 | 0.08 | 265 | 266 | 0.38% |
| 12 | 2.12 | 0.12 | 266 | 268 | 0.75% |
| 15 | 22.48 | 0.39 | 315 | 318 | 0.95% |

## 4. Nhận xét đối chiếu dự đoán

- **Đạt chuẩn BR 8.3.5:** 18/27 kịch bản ra lịch, phần còn lại bị từ chối vì nhiều tỉnh hơn số ngày; trường hợp lâu nhất (3 tỉnh × 7 ngày, nhịp `packed`) chỉ tốn **68.31 ms**, thấp hơn rất nhiều so với giới hạn 5.000 ms (5 giây).
- **Tốc độ tăng của Held-Karp khớp dự đoán hàm mũ $O(n^2 \cdot 2^n)$:** Khi tăng từ $n = 12$ lên $n = 15$ (thêm 3 điểm), thời gian Held-Karp tăng khoảng **10.6 lần** (từ 2.12 ms lên 22.48 ms), trung bình hơn 2 lần mỗi khi thêm 1 điểm.
- **NN + 2-opt rất nhanh nhưng đánh đổi độ tối ưu nhỏ:** Thời gian chạy của NN + 2-opt luôn dưới **0.39 ms** (gần như phẳng theo $n$), với độ lệch tối đa so với nghiệm tối ưu Held-Karp là **0.95%**.
- **Cơ sở biện luận ngưỡng 15 điểm:** Tại $n = 15$, Held-Karp vẫn nằm trong vùng chấp nhận được (~22.48 ms) và cho nghiệm chính xác tuyệt đối trên ma trận đường ngắn nhất đã xử lý Dijkstra (D1); vượt quá 15 điểm chi phí bộ nhớ/thời gian tăng bội số theo $2^n$ nên chuyển sang NN + 2-opt là hợp lý.
