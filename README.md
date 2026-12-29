# VietNamTrip

> Hệ thống lập lịch trình du lịch Việt Nam tự động trên bản đồ tương tác **34 tỉnh**, kết hợp trò chơi ghép hình trượt **3×3 (8-Puzzle)** và lõi thuật toán tối ưu hóa **8 bước** (*Algorithms & Data Structures — IT013IU*, Trường Đại học Quốc tế – ĐHQG TP.HCM).

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-2D5A3D?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.3.0-2C6E8A)
![Vitest](https://img.shields.io/badge/Tests-Vitest%205.0.4-6E9F18)
![Leaflet](https://img.shields.io/badge/Map-Leaflet%201.9.4-199900)
![Dataset](https://img.shields.io/badge/Data-34%20Provinces%20%7C%201%2C775%20POIs-B86B4B)

---

## Mục lục

1. [Tổng quan dự án](#1-tổng-quan-dự-án)
2. [Giao diện Web (Screenshots)](#2-giao-diện-web-screenshots)
3. [Tính năng chính](#3-tính-năng-chính)
4. [Kiến trúc Pipeline 8 bước & Thuật toán DSA](#4-kiến-trúc-pipeline-8-bước--thuật-toán-dsa)
5. [Hướng dẫn cài đặt & Chạy dự án](#5-hướng-dẫn-cài-đặt--chạy-dự-án)
6. [Các lệnh kiểm thử, kiểm tra dữ liệu & Benchmark](#6-các-lệnh-kiểm-thử-kiểm-tra-dữ-liệu--benchmark)
7. [API Endpoints](#7-api-endpoints)
8. [Cấu trúc thư mục & Quy mô dữ liệu](#8-cấu-trúc-thư-mục--quy-mô-dữ-liệu)
9. [Kết quả thực nghiệm & Hạn chế đã ghi nhận](#9-kết-quả-thực-nghiệm--hạn-chế-đã-ghi-nhận)
10. [Thành viên nhóm & Tài liệu liên quan](#10-thành-viên-nhóm--tài-liệu-liên-quan)

---

## 1. Tổng quan dự án

Tự lên lịch trình du lịch tốn nhiều thời gian vì phải cân bằng đồng thời nhiều ràng buộc: **ngân sách**, **thời gian di chuyển**, **giờ mở cửa**, **sở thích**, **nhóm đi** (trẻ nhỏ, người lớn tuổi, thú cưng, ăn kiêng) và **vùng lưu trú**.

**VietNamTrip** giải quyết bài toán này bằng một ứng dụng web (giao diện tiếng Anh, phong cách *Nature Organic Eco*) kết nối chặt chẽ:
- **Khám phá bản đồ & Gamification**: Bản đồ Việt Nam 34 tỉnh (Leaflet + Turf.js), mở khóa tỉnh qua trò chơi ghép hình trượt 3×3 (đảm bảo 100% ván sinh ra đều giải được), xem POI hotspot và lưu **Wishlist**.
- **Engine lập lịch 8 bước tất định (Deterministic)**: Tách bài toán NP-khó thành 8 trạm độc lập với mẫu thiết kế *Facade + Chain of Responsibility*, cho kết quả **giải thích được** (phân rã 6 thành phần điểm `I, G, S, R, U, C`), **tái lập được** và **không bao giờ trả lịch hỏng**.
- **Algorithm Backstage (`/#backstage`)**: Trang hậu trường ẩn dành cho trình bày/kiểm thử, hiển thị phễu 8 bước, số liệu *live* của chuyến đi hiện tại, bảng đo 304 kịch bản và đồ thị benchmark trực tiếp trên trình duyệt.

---

## 2. Giao diện Web (Demo GIF & Screenshots)

<p align="center">
  <img src="docs/screenshots/vntrip-demo.gif" alt="Demo luồng sử dụng VietNamTrip" width="100%">
</p>
<p align="center">
  <sub>Luồng demo: Bản đồ 34 tỉnh &amp; Form Q1–Q7 → Game ghép hình 3×3 → Lịch trình (<code>Schedule</code>) → Chi phí (<code>Money</code>) → Di chuyển (<code>Travel</code>) → <strong>Algorithm Backstage</strong>.</sub>
</p>

| Bản đồ 34 tỉnh (đã mở khóa) & Form lập lịch (Q1–Q7) | Trò chơi ghép hình trượt 3×3 mở khóa tỉnh |
| :---: | :---: |
| ![Bản đồ 34 tỉnh và form lập lịch VietNamTrip](docs/screenshots/01-map-planner.png) | ![Trò chơi ghép hình trượt 3x3 mở khóa tỉnh Lâm Đồng](docs/screenshots/02-puzzle-game.png) |

| Lịch trình & Biểu đồ tương tác (`Schedule` / `Money` / `Travel`) | Hậu trường thuật toán (`Algorithm Backstage`) |
| :---: | :---: |
| ![Lịch trình Lâm Đồng 3 ngày và biểu đồ tương tác](docs/screenshots/03-itinerary-charts.png) | ![Algorithm Backstage với phễu 8 bước và chi tiết 2D Knapsack](docs/screenshots/04-backstage-dsa.png) |

---

## 3. Tính năng chính

- **Bản đồ tương tác 34 tỉnh**: Vẽ từ `data/boundaries.geojson`, tự đặt nhãn tỉnh bằng Turf.js `pointOnFeature`, hỗ trợ hover, phóng to/thu nhỏ và bay vào tỉnh đã mở khóa.
- **Trò chơi ghép hình trượt 3×3 (`8-Puzzle`)**: Trộn mảng bằng *Park–Miller LCG* + *Fisher–Yates*, kiểm tra **tính chẵn lẻ nghịch thế** để loại bỏ 50% trạng thái vô nghiệm. Có nút **Quick solve** (hiện đang bật qua cờ `HIEN_NUT_GIAI_NHANH = true` trong `web/map.js` để tiện demo).
- **POI Hotspots & Wishlist**: 8 loại địa điểm (*Sights, Experiences, Food, Stays, Shopping, Stations & airports, Hospitals, Pharmacies*) kèm bộ lọc theo loại, xem giờ mở cửa/giá/độ khó và đánh sao lưu **Wishlist** (tối đa 30 điểm, mẫu *Observer* trong `localStorage`).
- **Form khảo sát Q1–Q7 & 11 phần lịch trình**: Nhập ngày đi, số ngày (1–14), ngân sách, tỉnh, loại nhóm + số người, tối đa 3 sở thích, nhịp độ (`relaxed` / `balanced` / `packed`) và cách tính đêm cuối (`N - 1 nights` / `N nights`). Kết quả hiển thị qua 4 tab ARIA: **By day**, **Route**, **Timetable**, **Full itinerary** (11 mục bắt buộc).
- **Biểu đồ tương tác & Chỉnh sửa trực tiếp**: 3 biểu đồ (**Schedule**, **Money**, **Travel**); click vào từng điểm để xem lý do chọn (`explainReason`), ghim bắt buộc, xóa, hoặc đổi sang điểm dự phòng trong nhà khi trời mưa; hỗ trợ thay đổi nhanh số ngày / nhịp độ / ngân sách kèm **Undo stack**.
- **Xử lý quá ngân sách & Nới lỏng ràng buộc**: Khi không tìm được lịch khả thi, API tự nới lỏng ràng buộc mềm (tối đa 6 lần gọi). Nếu vẫn thiếu tiền, giao diện hiển thị thẻ **`budgetAdvice`** với cận dưới ăn + ở và nút áp dụng nhanh.
- **Algorithm Backstage (`/#backstage`)**: Hiển thị phễu lọc 8 bước của chuyến đi vừa lập, 15 thẻ thuật toán kèm phân tích *"What decides the output?"*, so sánh 304 chuyến trước/sau sửa lỗi và đồ thị SVG đo tốc độ thực thi ngay trên trình duyệt.

---

## 4. Kiến trúc Pipeline 8 bước & Thuật toán DSA

### Luồng thực thi tổng thể

```text
[Khởi động server]  edges.json ──► All-Pairs Dijkstra (MinHeap xóa lười) ──► Bảng cạnh thỏa bất đẳng thức tam giác
                                                                                 │
TripProfile ──► relaxation.js (nới lỏng mềm tối đa 6 lượt) ──► TripPlannerFacade.plan()
                                                                 │
  ┌──────────────────────────────────────────────────────────────▼──────────────────────────────────┐
  │ 1. Filter     : Quét tuyến tính + Set (loại vi phạm cứng)                                       │
  │ 2. Score      : Tổng có trọng số (I, G, S, R, U, -C) + dựng tripFrame & budgetPlan              │
  │ 3. Select     : StayZones (Union-Find + DP) ─► Evening ─► Pinned ─► Jaccard ─► 2D 0/1 Knapsack  │
  │ 4. Group      : K-Means tất định (Farthest-First) + Leo đồi 2 pha (move / swap ≤ 35 km)         │
  │ 5. Order      : Strategy TSP: Held-Karp (≤ 15 điểm) / Time-Window HK / NN + 2-opt (> 15 điểm)   │
  │ 6. Schedule   : Mô phỏng đồng hồ (08:00, tự dời ≤ 11:00) + nghỉ trưa + đồng hồ tối thứ 2        │
  │ 7. Attach     : MinHeap Top-K (ăn uống, bệnh viện, trú mưa, quà lưu niệm) ─► 11 phần plan       │
  │ 8. Validate   : Sửa tham lam 4 bậc + Restore ─► ok: true (hoặc từ chối trung thực, 0 lịch hỏng) │
  └─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Bảng tổng hợp thuật toán & cấu trúc dữ liệu

| Giai đoạn | File chính (`src/VietNamTrip.Core/`) | Thuật toán / Cấu trúc dữ liệu | Độ phức tạp |
| :--- | :--- | :--- | :--- |
| Tiền xử lý đường đi | `shortestPaths.js`, `travelGraph.js`, `interProvinceTravel.js` | **All-Pairs Dijkstra** (binary `MinHeap`, lazy deletion), `Map` khóa chuẩn hóa `A\|B`, Haversine fallback & ước lượng đường bộ/bay liên tỉnh | $O(V(V+E)\log V)$ / tỉnh (~0,4s cho 34 tỉnh); tra cạnh $O(1)$ |
| 1. Filter | `filter.js` | Linear scan + `Set` (nguyên tắc *"không chắc thì coi như không"*) | $O(P \times \text{rules})$ |
| 2. Score & Frame | `score.js`, `scoreConfig.js`, `tripFrame.js`, `budgetPlan.js` | Tổng trọng số 6 thành phần (`config/score.json`), Largest Remainder chia ngày, bảng chia ví theo `COMFORT_LEVELS` | $O(P \cdot d) + O(P\log P + dP + cL)$ |
| 3. Select | `stayZones.js`, `knapsackSelector.js`, `knapsackDp.js`, `evening.js` | **StayZones** (Union-Find ≤ 30 phút + DP tối đa 3 vùng), lọc **Jaccard ≥ 0,6**, **2D 0/1 Knapsack DP** duyệt ngược (có trọng lượng sàn) | $O(n^2 + \sum n_s T_s M)$ (trần bảng `keep` 16 MiB) |
| 4. Group | `group.js`, `groupBalance.js`, `lodgingChoice.js` | **K-Means tất định** (tâm Farthest-First, ≤ 20 vòng) + **Leo đồi 2 pha** | $O(I \cdot n \cdot k)$ + ≤ $2n$ bước / pha |
| 5. Order | `order.js`, `routeOptimizers.js`, `timeWindowRoute.js` | **Held-Karp Bitmask DP** (≤ 15 điểm), **Time-Window Held-Karp**, **NN + 2-opt** (> 15 điểm) | $O(n^2 2^n)$ (HK) / $O(n^2)$ / lượt (2-opt) |
| 6. Schedule | `schedule.js`, `openingHours.js`, `evening.js` | Mô phỏng rời rạc theo đồng hồ (trưa 60p, đổi KS/tỉnh, buổi tối `21:30`/`22:30`/`23:30`) | $O(n)$ / ngày |
| 7. Attach | `attach.js`, `attachSections.js`, `spatialStructures.js`, `explain.js` | **MinHeap Top-K** (đảo comparator), **PrefixTrie** bỏ dấu tiếng Việt, sinh `explainReason` | $O(N \log K)$ Top-K; $O(L+M)$ Trie |
| 8. Validate & Relaxation | `validate.js`, `restore.js`, `relaxation.js` | Sửa tham lam 4 bậc (`LOWERED_COMFORT` → `PRUNED_POI` theo `score/savedVnd` → `SWAPPED_POI` → `FILLED_DAY`) + `restore` + nới lỏng tối đa 6 lượt | ~45% thời gian chạy (~55 ms cho 5 tỉnh × 7 ngày) |
| Game & Validator | `puzzle.js`, `progress.js`, `wishlist.js`, `dataValidator.js` | **Park–Miller LCG** + **Fisher–Yates** + chẵn lẻ nghịch thế; Hash bucket phát hiện trùng POI ≤ 100 m | $O(n)$ / $O(n^2)$ puzzle; $\approx O(N)$ validator |

---

## 5. Hướng dẫn cài đặt & Chạy dự án

### Yêu cầu môi trường
- **Node.js `>= 20`** (khuyến nghị Node 20–24 LTS; đã kiểm chứng chạy ổn trên Node `v24.22.0`).
- **npm** đi kèm Node.js.
- Trình duyệt hiện đại (Chrome / Edge / Firefox) có kết nối mạng để tải Leaflet, Turf.js và Google Fonts từ CDN.

### Bước 1: Cài đặt thư viện
Mở terminal tại thư mục gốc của repo (nơi chứa `package.json`):

```bash
npm install
```
*(Hoặc dùng `npm ci` để cài đúng phiên bản trong `package-lock.json`.)*

### Bước 2: Cấu hình môi trường (tùy chọn)
Dự án **chạy được ngay không cần file `.env`**. Nếu muốn đổi cổng mặc định hoặc cấu hình khóa Google Maps, sao chép từ [`.env.example`](.env.example):

```bash
cp .env.example .env
```

Nội dung `.env.example`:
```env
PORT=3000
GOOGLE_MAPS_API_KEY=
```

### Bước 3: Khởi động server Web & API

- **macOS / Linux / Git Bash / CMD:**
  ```bash
  npm start
  ```

- **Windows PowerShell** *(nếu gặp lỗi chặn script `npm.ps1`)*:
  ```powershell
  npm.cmd start
  ```
  hoặc chạy trực tiếp bằng Node:
  ```powershell
  node src/VietNamTrip.Api/server.js
  ```

- **Đổi cổng khi cổng `3000` đang bận:**
  ```powershell
  # PowerShell
  $env:PORT=3001; node src/VietNamTrip.Api/server.js
  ```
  ```bash
  # macOS / Linux
  PORT=3001 npm start
  ```

Khi terminal in ra `http://localhost:3000`, server đã sẵn sàng! (Nhấn `Ctrl + C` để tắt.)

### Đường dẫn truy cập nhanh
| URL | Mô tả |
| :--- | :--- |
| `http://localhost:3000` | Giao diện chính (Bản đồ 34 tỉnh, Game ghép hình, Wishlist, Form lập lịch & Biểu đồ) |
| `http://localhost:3000/#backstage` | Hiện nút **Backstage** để mở **Algorithm Backstage** (phễu 8 bước & benchmark trực tiếp) |
| `http://localhost:3000/api/health` | Kiểm tra trạng thái server (`{"ok":true}`) |

### Kịch bản dùng thử nhanh (Quick Walkthrough)
1. **Mở khóa tỉnh**: Click **Lâm Đồng** trên bản đồ → bấm **Quick solve** → **Close** (hoặc tự kéo các ô để giải).
2. **Lịch chuẩn (khả thi)**: Điền `2026-12-20`, `3` ngày, ngân sách `10000000`, chọn **Lâm Đồng**, nhóm **Friends**, `2` người, sở thích **Nature** & **Food**, nhịp **Balanced**, **N - 1 nights** → bấm **Create itinerary**.  
   *Kết quả chuẩn:* **11 địa điểm**, tổng chi phí **8,189,000 VND**, còn dư **1,811,000 VND**.
3. **Xem hậu trường thuật toán**: Truy cập `http://localhost:3000/#backstage` → bấm **Backstage** → chọn `3. Select: 2D knapsack` hoặc `5. Order: traveling salesperson (TSP)`.
4. **Thử trường hợp thiếu ngân sách**: Đổi ngân sách thành `1000000` → bấm **Create itinerary** → hệ thống từ chối trung thực và báo cận dưới ăn + ở **1,490,000 VND**.

---

## 6. Các lệnh kiểm thử, kiểm tra dữ liệu & Benchmark

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm test` | Chạy toàn bộ unit & integration test bằng Vitest (`34` file test) |
| `npx vitest run --fileParallelism=false` | Chạy test tuần tự (khuyên dùng trên Windows nếu `shortestPaths.test.js` sát timeout 5s khi chạy song song) |
| `npm run validate:data` | Kiểm tra chất lượng dữ liệu trong `data/` theo schema & BR-11.3 |
| `npm run validate:data:strict` | Kiểm tra nghiêm ngặt (mọi cảnh báo đều tính là lỗi) |
| `npm run e2e` | Chạy kiểm thử end-to-end luồng lập lịch |
| `npm run benchmark` | Đo hiệu năng pipeline và so sánh Held-Karp vs NN + 2-opt (xuất kết quả vào `docs/benchmark.md`) |
| `npm run health` | Đo sức khỏe pipeline trên **304** kịch bản (34 tỉnh đơn + 4 tổ hợp đa tỉnh × 2/4 ngày × 2/6 người × 6M/15M VND) |

> **Lưu ý Windows PowerShell:** Nếu `npm run ...` bị chặn bởi execution policy, thay `npm` bằng `npm.cmd` (ví dụ `npm.cmd test`, `npm.cmd run health`).

---

## 7. API Endpoints

Định nghĩa tại [`src/VietNamTrip.Api/app.js`](src/VietNamTrip.Api/app.js):

| Method | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Kiểm tra trạng thái server (`{ ok: true }`) |
| `GET` | `/api/provinces` | Lấy danh sách toàn bộ 34 tỉnh |
| `GET` | `/api/provinces/:id` | Lấy thông tin chi tiết 1 tỉnh (`404` nếu không tồn tại) |
| `GET` | `/api/pois?province=a,b&type=x,y` | Lọc POI theo mã tỉnh và loại (`400` nếu `type` sai, `404` nếu tỉnh sai) |
| `GET` | `/api/edges` | Trả về bảng cạnh gốc từ `data/edges.json` *(planner dùng bảng đã chạy Dijkstra)* |
| `GET` | `/api/context?province=a,b&month=1..12` | Lấy dữ liệu thời tiết / độ đông theo tỉnh và tháng |
| `GET` | `/api/boundaries` | Trả về GeoJSON ranh giới 34 tỉnh |
| `GET` | `/api/questionnaire` | Lấy cấu hình câu hỏi từ `data/questionnaire.json` |
| `POST` | `/api/plan` | Nhận `TripProfile` JSON, chạy pipeline 8 bước qua `planWithRelaxation`, serialize `scores`/`scoreDetails` và trả về lịch trình (hoặc lý do từ chối + `budgetAdvice`) |

---

## 8. Cấu trúc thư mục & Quy mô dữ liệu

```text
VietNamTrip/
├── config/
│   └── score.json                 # Trọng số & tham số chấm điểm Score (wi, wg, ws, wr, wu, wc)
├── data/
│   ├── provinces.json             # 34 tỉnh/thành (màu bản đồ, tọa độ, ảnh ghép hình)
│   ├── pois.json                  # 1.775 địa điểm đủ 8 loại
│   ├── edges.json                 # 46.262 cạnh nội tỉnh vô hướng (đầy đủ n(n-1)/2 mỗi tỉnh)
│   ├── context.json               # 408 bản ghi ngữ cảnh (34 tỉnh × 12 tháng)
│   ├── boundaries.geojson         # Đa giác ranh giới 34 tỉnh cho Leaflet
│   └── questionnaire.json         # Cấu hình câu hỏi wizard
├── docs/
│   ├── screenshots/               # Ảnh chụp giao diện Web dùng trong README
│   ├── algorithms.md              # Đặc tả chi tiết thuật toán
│   ├── spec.md                    # Đặc tả yêu cầu & quy tắc nghiệp vụ (BR)
│   ├── schema.md                  # Schema dữ liệu
│   └── benchmark.md               # Bảng số liệu benchmark
├── picture/                       # 34 ảnh .webp cho game ghép hình trượt 3×3
├── scripts/                       # validate-data.js, run-e2e.js, benchmark.js, do-pipeline.mjs
├── src/
│   ├── VietNamTrip.Api/           # Express 5 server (server.js, app.js, dataStore.js)
│   └── VietNamTrip.Core/          # Toàn bộ lõi DSA & pipeline 8 bước (38 module JS)
├── tests/VietNamTrip.Tests/       # 34 file test Vitest (unit, regression, API, data validator)
├── web/                           # Frontend thuần HTML/CSS/ES Modules (Leaflet, Turf.js, Backstage)
├── .env.example
├── package.json
├── PROGRESS.md
└── README.md
```

**Phân bố 1.775 POI theo loại:** `attraction` (682) · `restaurant` (368) · `experience` (238) · `lodging` (200) · `hospital` (95) · `transport_hub` (68) · `pharmacy` (62) · `shop` (62).

---

## 9. Kết quả thực nghiệm & Hạn chế đã ghi nhận

### Số liệu nổi bật
- **Sức khỏe Pipeline (`npm run health`, 304 chuyến thử):** Sau khi nâng cấp 1D → 2D Knapsack, bảng chia ví chung `budgetPlan` và `StayZones`, số lịch lỗi lọt qua `Validate` giảm từ **76 → 0**, số lịch thành công đạt **250/304** (54 từ chối do hết tiền / nhiều tỉnh hơn ngày / thiếu điểm), và tỉ lệ điểm bị cắt sau khi chọn giảm từ **53,8% → 8,7%**.
- **So sánh định tuyến ngày (`Held-Karp` vs `NN + 2-opt`, Lâm Đồng):** Ở `n = 15` điểm, Held-Karp tốn **22,48 ms** (tuyến 315 phút), NN + 2-opt tốn **0,39 ms** (tuyến 318 phút, lệch **0,95%**).
- **Tốc độ tổng thể:** Kịch bản 5 tỉnh × 7 ngày chạy trung vị **40,20 ms** (cao nhất **68,31 ms** ở cấu hình 3 tỉnh × 7 ngày *packed*), thấp hơn rất nhiều so với ngưỡng mục tiêu 5.000 ms.
- **Chất lượng dữ liệu:** `npm run validate:data:strict` đạt **0 lỗi, 0 cảnh báo**; Dijkstra xử lý **5.800 cặp** đi vòng nhanh hơn đường thẳng và đưa vi phạm bất đẳng thức tam giác ở Lâm Đồng về **0%**.

### Hạn chế hiện tại (ghi nhận minh bạch)
- **Độ phủ `popularity`**: `1.124 / 1.775` POI (~63,3%) chưa có điểm độ nổi tiếng nên tạm dùng giá trị trung lập `0.5`.
- **Di chuyển liên tỉnh**: `edges.json` hiện có `0` cạnh liên tỉnh; mọi chặng giữa hai tỉnh được ước lượng bằng công thức Haversine (đường bộ ≤ 500 km, máy bay > 500 km) trong `interProvinceTravel.js`.
- **Chi phí thời gian của `Validate`**: Bước `Validate` chiếm ~45% tổng thời gian chạy (~55 ms) vì mỗi lần sửa chạy lại `Order → Schedule → Attach`.
- **Tỉ lệ bỏ điểm vì tiền**: Đạt **5,1%** (sát mục tiêu 5%) do tiền phòng/ăn/chặng ở bước `Select` vẫn là số ước lượng trước khi ghép quán và khách sạn thật.
- **Module chưa chạy ở luồng chính**: `PrefixTrie` (chưa có ô tìm kiếm trên trang chủ) và `NN + 2-opt` (chưa ngày thực nào vượt 15 điểm; ngày đông nhất là 6 điểm) hiện được dùng trong test, benchmark và `Algorithm Backstage`.
- **Dữ liệu cục bộ**: Tiến độ game và Wishlist lưu trên `localStorage` của trình duyệt; dữ liệu thời tiết/giá vé là dữ liệu tĩnh.

---

## 10. Thành viên nhóm & Tài liệu liên quan

### Thành viên thực hiện (Môn IT013IU — Algorithms & Data Structures)
| Thành viên | MSSV | Vai trò chính |
| :--- | :--- | :--- |
| **Hồ Ngọc Tường Vân** | ITCSIU25051 | Role B — Data, Game 8-Puzzle, Filter & Score |
| **Nguyễn Vũ Thanh Trúc** | ITITIU25037 | Role A — Select (2D Knapsack, StayZones) & Group (K-Means + Hill Climbing) |
| **Trần Hoàng Thảo Ngân** | ITCSIU25039 | Role C — Order (Held-Karp / 2-opt), Schedule, Evening & UI |
| **Võ Ngọc Cát Tường** | ITITIU25042 | Role D — Dijkstra, API, Attach (MinHeap Top-K), Validate & Relaxation |

### Tài liệu tham khảo trong repo
- [`docs/algorithms.md`](docs/algorithms.md) — Giải thích chi tiết từng thuật toán và các quyết định thiết kế.
- [`docs/spec.md`](docs/spec.md) — Đặc tả nghiệp vụ và ràng buộc hệ thống.
- [`docs/schema.md`](docs/schema.md) — Cấu trúc JSON của các file dữ liệu.
- [`docs/benchmark.md`](docs/benchmark.md) — Kết quả đo hiệu năng chi tiết.
- [`docs/TESTING_GUIDE.md`](docs/TESTING_GUIDE.md) — Hướng dẫn kiểm thử thủ công.
- [`PROGRESS.md`](PROGRESS.md) — Nhật ký tiến độ qua các giai đoạn.
