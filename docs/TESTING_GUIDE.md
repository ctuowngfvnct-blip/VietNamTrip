# VietNamTrip – Testing Guide

Hướng dẫn chạy kiểm thử tự động và kiểm thử thủ công trên giao diện Web mới nhất (`http://localhost:3000`).

---

## 1. Automated Tests & Checks

Mở terminal tại thư mục gốc của repo (nơi chứa `package.json`):

```bash
# Chạy toàn bộ 34 file test Vitest
npm test

# Khuyên dùng trên Windows nếu shortestPaths.test.js sát timeout 5s khi chạy song song
npx vitest run --fileParallelism=false

# Kiểm tra chất lượng dữ liệu (data/)
npm run validate:data
npm run validate:data:strict

# Kiểm thử end-to-end, benchmark và sức khỏe pipeline (304 kịch bản)
npm run e2e
npm run benchmark
npm run health
```

> **Windows PowerShell:** Nếu gặp lỗi chặn script `npm.ps1`, thay `npm` bằng `npm.cmd` (ví dụ `npm.cmd test`, `npm.cmd start`, `npm.cmd run health`).

---

## 2. Start Local Server

```bash
npm start
# Hoặc chạy trực tiếp bằng Node:
node src/VietNamTrip.Api/server.js
```

Mở trình duyệt tại `http://localhost:3000` (kiểm tra nhanh API tại `http://localhost:3000/api/health` → `{"ok":true}`).

---

## 3. Manual Testing Checklist

### Test 1: Bản đồ 34 tỉnh & Game ghép hình 3×3
1. Mở `http://localhost:3000`. Xác nhận bản đồ Leaflet hiển thị đủ **34 tỉnh** cùng nhãn tên, chú thích 8 loại POI và form **Plan your trip** (Q1–Q7).
2. Click một tỉnh bất kỳ (ví dụ **Lâm Đồng**). Xác nhận pop-up ghép hình trượt 3×3 (`#cua-so`) mở ra với 8 mảnh ảnh, 1 ô trống và 2 nút `Quick solve` / `Close`.
3. Thử bấm một ô **không kề** ô trống → bàn cờ không đổi.
4. Bấm một ô **kề** ô trống → ô trượt sang ô trống.
5. Bấm **Quick solve** (chế độ demo `HIEN_NUT_GIAI_NHANH = true`) → thông báo mở khóa thành công, tỉnh chuyển màu xanh rêu trên bản đồ và trạng thái chuyển sang `Unlocked`.
6. Tải lại trang (`F5`) → xác nhận tiến độ game được reset về ban đầu (`resetProgress()` trong `web/map.js`), còn **Wishlist** vẫn được giữ nguyên.

*(Lưu ý: Logic mở khóa tuần tự 5 tỉnh demo `lam_dong → thai_nguyen → bac_ninh → quang_ninh → ninh_binh` vẫn tồn tại trong Core `src/VietNamTrip.Core/progress.js` và được kiểm thử riêng trong `progress.test.js`.)*

### Test 2: POI Hotspots & Wishlist
1. Phóng to vào một tỉnh (zoom `>= 8`) → xác nhận các điểm POI hiện thành ghim màu theo 8 loại.
2. Bấm các nút trong thanh chú thích (`#chu-thich`) ở đáy màn hình → ẩn/hiện đúng loại POI.
3. Bấm một ghim POI → khung chi tiết mở ra (giờ mở cửa, thời gian tham quan, giá, độ khó, độ nổi tiếng).
4. Bấm `☆ Add to wishlist` → nút `★ Wishlist (1)` cập nhật ngay. Tải lại trang → danh sách Wishlist vẫn còn (lưu trong `localStorage` khóa `vietnamtrip_wishlist`, tối đa 30 điểm).

### Test 3: Lập lịch chuẩn & Biểu đồ tương tác
1. Điền form **Plan your trip**:
   - Start date: `2026-12-20`, Days: `3`, Budget: `10000000`
   - Province: **Lâm Đồng**
   - Group: **Friends**, People: `2`
   - Interests: **Nature**, **Food**
   - Pace: **Balanced**, Lodging nights: **N - 1 nights**
2. Bấm **Create itinerary**.
3. Kết quả kỳ vọng: **11 địa điểm**, tổng chi phí **`8,189,000 VND`**, còn dư **`1,811,000 VND`**.
4. Chuyển qua 3 tab biểu đồ (**Schedule**, **Money**, **Travel**) và 4 tab chi tiết (**By day**, **Route**, **Timetable**, **Full itinerary**).
5. Bấm vào 1 điểm trong `Schedule` → xem `explainReason`, thử xóa/đổi điểm rồi bấm **Undo** để kiểm tra hoàn tác.

### Test 4: Xử lý quá ngân sách (`budgetAdvice`)
1. Giữ nguyên cấu hình Lâm Đồng 3 ngày ở Test 3, đổi Budget thành `1000000`.
2. Bấm **Create itinerary**.
3. Kết quả kỳ vọng: Hệ thống từ chối trung thực (`ok: false`, không trả lịch lỗi) và báo mức tối thiểu ăn + ở là **`1,490,000 VND`**.

### Test 5: Algorithm Backstage (`/#backstage`)
1. Truy cập `http://localhost:3000/#backstage` (sau khi đã lập lịch Lâm Đồng).
2. Bấm nút **Backstage** trên thanh tiêu đề.
3. Xác nhận **Algorithm Backstage** hiển thị:
   - Phễu 8 bước (`1. Filter: 65 → 2. Score: 65 → 3. Select: 11 → ... → 8. Validate: 11`).
   - Thanh **8-step health check**.
   - Danh sách 15 thẻ thuật toán bằng tiếng Anh (chọn `3. Select: 2D knapsack` hoặc `5. Order: traveling salesperson (TSP)`) kèm đồ thị SVG đo tốc độ trực tiếp.
   - Bấm **Back to Map** hoặc phím `Escape` để đóng.

---

## 4. Expected Results Summary

- Tất cả bài test Vitest pass và `validate:data:strict` báo `0` lỗi / `0` cảnh báo.
- Không có lịch hỏng lọt qua bước `Validate` (`0` broken plans trên `304` kịch bản `npm run health`).
- Khi thiếu ngân sách hoặc không khả thi, giao diện giải thích rõ lý do và hiển thị `budgetAdvice`.
- Xem thêm các kịch bản hồi quy chi tiết tại [`docs/test-cases.md`](test-cases.md).
