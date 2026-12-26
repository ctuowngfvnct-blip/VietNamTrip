# Tài liệu Thuật toán & Hợp đồng Tích hợp (Giai đoạn 4)


Tài liệu này mô tả chi tiết **input, output, cấu trúc dữ liệu và độ phức tạp** cho các bước thuật toán của vai trò **A** ở Giai đoạn 3–4, giúp **B (Game/Data)**, **C (GUI)** và **D (API/Integration)** kết nối trực tiếp qua `TripPlannerFacade`.


---


## 1. Cách tích hợp toàn bộ 8 bước qua `TripPlannerFacade`


Factory dùng chung nằm tại [`src/VietNamTrip.Core/pipelineSteps.js`](../src/VietNamTrip.Core/pipelineSteps.js):


```js
import { TripPlannerFacade } from "./facade.js";
import { createFullPipelineSteps } from "./pipelineSteps.js";


const facade = new TripPlannerFacade({
    steps: createFullPipelineSteps({ edges }) // truyền mảng cạnh từ data/edges.json
});
const result = facade.plan(tripProfile);
```


> **Lưu ý cho D khi nối mặc định trong `repository.js` & `facade.js`:**
> 1. Thêm `JsonEdgeRepository` đọc `data/edges.json` và truyền `edges` vào `ctx` trong `TripPlannerFacade.plan()`.
> 2. Trong `buildResult()` của `facade.js`, bổ sung `orderedDays`, `scheduledDays`, `validation` theo hợp đồng [schema.md](./schema.md) mục 9.3 (`plan` và `days` đã có sẵn).
> 3. Khi một cạnh trong `edges.json` thiếu `minutes` (ví dụ `dao_co_to`), [`travelGraph.js`](../src/VietNamTrip.Core/travelGraph.js) tự động fallback sang khoảng cách Haversine (`detour = 1.3`, tốc độ ước lượng `40 km/h`) và gắn cờ `estimated: true`.


---


## 2. Chi tiết từng bước Giai đoạn 4 (Input / Output / Độ phức tạp)


### Bước 4: `GroupStep` — Phân cụm ngày ([`group.js`](../src/VietNamTrip.Core/group.js))
- **Hàm chính / Class:** `groupPois(selected, profile, edges, options)` · `new GroupStep(options)`
- **Reads (`ctx`):**
  - `selected`: `Poi[]` (từ `KnapsackSelector`)
  - `profile`: `{ days, pace, provinceIds }`
  - `edges`: `Edge[]` (tùy chọn)
- **Writes (`ctx`):**
  - `days`: `Poi[][]` (đúng `profile.days` mảng, mỗi phần tử là danh sách POI của 1 ngày)
  - `groupMeta`: `{ clusterTravelMinutes: number[], warnings: Warning[] }`
- **Thuật toán:**
  1. Khởi tạo tâm cụm tất định (*Farthest-First* dựa trên Haversine, phá vỡ hòa theo `id`).
  2. K-Means trên `(lat, lon)` tối đa 20 vòng lặp, vá cụm rỗng và sắp thứ tự cụm theo chuỗi gần nhất để hạn chế đi ngược tỉnh.
  3. Cân bằng lại (*Rebalance*) bằng chuyển điểm biên sang ngày khác nếu cụm vượt trần `maxTravelMinutes` hoặc `effectiveActiveMinutes` của nhịp Q6. Giờ đi đường được đoán từ đúng khách sạn mà Order sẽ chọn ([`lodgingChoice.js`](../src/VietNamTrip.Core/lodgingChoice.js)), mỗi cụm chỉ tính một lần rồi nhớ lại ([`paceConfig.js`](../src/VietNamTrip.Core/paceConfig.js)).
- **Độ phức tạp:** ($n = |selected|$, $k = days$, $t \le 20$ vòng lặp)
  - **Time:** Best $O(n \cdot k)$ · Average $O(t \cdot n \cdot k + n^2)$ (rebalance) · Worst $O(t \cdot n \cdot k + n^2 \cdot k)$
  - **Space:** $O(n + k)$


---


### Bước 5: `OrderStep` — Tối ưu thứ tự trong ngày ([`order.js`](../src/VietNamTrip.Core/order.js), [`routeOptimizers.js`](../src/VietNamTrip.Core/routeOptimizers.js))
- **Hàm chính / Class:** `orderDays(days, edges, lodgings, profile, options)` · `new OrderStep(options)` · Strategy `IRouteOptimizer` (`HeldKarpOptimizer`, `NearestNeighborTwoOptOptimizer`)
- **Reads (`ctx`):**
  - `days`: `Poi[][]`
  - `edges`: `Edge[]`
  - `validPois` / `pois`: dùng để chọn `lodging` cho từng ngày (giữ khách sạn hôm trước theo BR 7.2.1 chừng nào vòng đi trong ngày còn dưới `maxTravelMinutes`; nếu không thì lấy cái gần các điểm nhất trong trần giá của `budgetPlan`).
- **Writes (`ctx`):**
  - `orderedDays`: Array các ngày `{ day, lodging, stops: Poi[], travelMinutes, algorithm }`
  - `orderMeta`: `{ totalTravelMinutes, warnings }`
- **Thuật toán (Strategy Pattern `IRouteOptimizer`):**
  - Khi số điểm trong ngày $m \le 15$: **`HeldKarpOptimizer`** (Bitmask DP `dp[mask][last]`, nghiệm tối ưu tuyệt đối cho chu trình `lodging -> stops -> lodging`).
  - Khi $m > 15$: **`NearestNeighborTwoOptOptimizer`** (tham lam láng giềng gần nhất + hoán đổi cạnh 2-opt cải thiện cục bộ).
  - Nếu đường ngắn nhất trúng giờ đóng cửa: **Held-Karp có cửa sổ thời gian** ([`timeWindowRoute.js`](../src/VietNamTrip.Core/timeWindowRoute.js)). Trạng thái vẫn là (tập đã ghé, điểm cuối), nhưng giá trị là *giờ rời điểm cuối sớm nhất*. Tới sớm không bao giờ thiệt vì cùng lắm là chờ, nên giữ giờ sớm nhất là đủ.
- **Độ phức tạp (cho mỗi ngày $m$ điểm):**
  - `HeldKarpOptimizer` ($m \le 15$): Time Best/Avg/Worst **$O(m^2 \cdot 2^m)$** · Space **$O(m \cdot 2^m)$**
  - `NearestNeighborTwoOptOptimizer`: Time Best **$O(m^2)$** · Avg/Worst **$O(m^2 \cdot p)$** ($p$ số vòng cải thiện 2-opt; mỗi lần đảo chỉ so 2 cạnh bỏ và 2 cạnh thêm, $O(1)$) · Space **$O(m)$**


---


### Bước 6: `ScheduleStep` — Lập lịch giờ đến / đi ([`schedule.js`](../src/VietNamTrip.Core/schedule.js))
- **Hàm chính / Class:** `scheduleDays(orderedDays, profile, edges, options)` · `new ScheduleStep(options)`
- **Reads (`ctx`):** `orderedDays`, `profile` (`startDate`, `days`, `pace`), `edges`
- **Writes (`ctx`):**
  - `scheduledDays`: `ScheduledStop[][]` — mỗi điểm gồm `{ poi, arrive, depart, arriveMinutes, departMinutes, waitMinutes, travelMinutesFromPrev, visitMinutes, date, weekday, closedViolation, violationReason }` (`arrive`/`depart` dạng `"HH:MM"`).
  - `scheduleMeta`: `{ days: [{ day, date, weekday, lodgingId, startTime, returnTime, totalTravelMinutes, totalVisitMinutes, totalWaitMinutes, bufferMinutes, maxActiveMinutes, totalSpanMinutes, closedViolations, hotelTransfer?, evening? }], warnings }` (hai mục cuối: xem mục 8)
- **Thuật toán:**
  - Tra thứ trong tuần từ `startDate + (day - 1)` ([`openingHours.js`](../src/VietNamTrip.Core/openingHours.js)), duyệt tham lam theo thứ tự TSP, ghi nhận `waitMinutes` nếu đến trước giờ mở cửa, đánh dấu `closedViolation` nếu `depart > openEnd` hoặc đóng cửa cả ngày.
  - Nếu điểm đầu phải chờ $> 30$ phút, tự động dời giờ xuất phát (tối đa tới `11:00`) nếu giúp giảm tổng thời gian chờ mà không làm trễ điểm sau.
- **Độ phức tạp** ($m$ điểm/ngày, $N$ tổng số điểm):
  - **Time:** Best/Avg/Worst **$O(N)$** (mỗi ngày tối đa 2 lượt mô phỏng tuyến tính)
  - **Space:** **$O(N)$**


---


### Bước 7: `AttachStep` — Gắn 11 thành phần lịch trình ([`attach.js`](../src/VietNamTrip.Core/attach.js), [`attachSections.js`](../src/VietNamTrip.Core/attachSections.js), [`spatialStructures.js`](../src/VietNamTrip.Core/spatialStructures.js))
- **Hàm chính / Class:** `attachItinerary(input)` · `buildPoiSearchTrie(pois)` · `new AttachStep(options)` · `MinHeap` · `PrefixTrie`
- **Reads (`ctx`):** `scheduledDays`, `orderedDays`, `validPois`/`pois`, `edges`, `contextRecords`, `profile`, `scoreDetails`
- **Writes (`ctx`):**
  - `plan`: đủ **11 thành phần** theo `docs/schema.md`:
    1. `route` · 2. `activities` · 3. `food` · 4. `lodging` · 5. `transport`
    6. `healthcare` · 7. `budget` · 8. `context` · 9. `backup` · 10. `practicalGuide` · 11. `souvenirs`
- **Thuật toán & CTDL:**
  - **`MinHeap` (`topKNearest`)**: giữ Max-Heap kích thước $K$ để tìm $K$ quán ăn (tránh lặp trùng quán trong cùng ngày, chỉ chọn quán mở trong khung bữa ăn), bệnh viện 24h/nhà thuốc gần nhất và điểm trong nhà dự phòng (*rain-plan*) cho mọi điểm `outdoor`.
  - **`PrefixTrie` (`buildPoiSearchTrie`)**: chuẩn hóa tiếng Việt không dấu để tìm kiếm tên địa điểm theo tiền tố từ.
- **Độ phức tạp:**
  - `topKNearest` qua `MinHeap` ($P$ ứng viên, lấy $K$): Time **$O(P \log K)$** · Space **$O(K)$**
  - `PrefixTrie` ($L$ độ dài chuỗi truy vấn, $M$ tổng ký tự lưu): Insert **$O(L)$**, Search **$O(L + R)$** ($R$ kết quả trả về) · Space **$O(M)$**


---


### Bước 8: `ValidateStep` — Kiểm tra toàn vẹn & sửa kế hoạch ([`validate.js`](../src/VietNamTrip.Core/validate.js), [`restore.js`](../src/VietNamTrip.Core/restore.js))
- **Hàm chính / Class:** `validateAndRepairPlan(ctx, options)` · `collectPlanViolations(...)` · `new ValidateStep(options)`
- **Reads (`ctx`):** `plan`, `profile`, `scheduledDays`, `orderedDays`, `scheduleMeta`, `scores`, `validPois`/`pois`, `edges`, `contextRecords`
- **Writes (`ctx`):**
  - `validation`: `{ ok: boolean, violations: Violation[], prunedPoiIds: string[], repairActions: Action[] }`. `prunedPoiIds` chỉ gồm các điểm bị bỏ hẳn; `repairActions` ghi `LOWERED_COMFORT`, `PRUNED_POI` (kèm `reason`), `SWAPPED_POI`, `FILLED_DAY` và `RESTORED_POI` (kèm `day`).
  - Cập nhật lại `days`, `orderedDays`, `scheduledDays`, `scheduleMeta`, `plan` nếu có tỉa bớt điểm; nếu vẫn vi phạm (hoặc không còn hoạt động hợp lệ) thì gán `ctx.error` và `ctx.errorReason` để `TripPlannerFacade` chặn trả về plan lỗi (`ok: false`).
- **Thuật toán:**
  - Kiểm tra đủ 11 thành phần, `mustAvoid`, giờ đóng cửa, giới hạn di chuyển & giờ hoạt động mỗi ngày, và trần ngân sách `budgetVnd`.
  - Kiểm cả những thứ *không được thiếu*: `EMPTY_DAY`, `NIGHT_WITHOUT_LODGING`, `PROVINCE_DROPPED`, `MEAL_MISSING`, `DAY_PAST_MIDNIGHT`.
  - Sửa theo thứ tự ít đau trước: hạ mức phòng và bữa ăn một lần, bỏ điểm không bị ghim, đổi lấy điểm rẻ hơn, đắp điểm vào ngày rỗng. Mỗi lần đều chạy lại `Order -> Schedule -> Attach`. Quá tiền thì bỏ điểm theo tỉ số (mục 7.4).
  - Khi plan đã hợp lệ, `restorePrunedPois` thử thêm lại từng điểm đã bỏ (Score cao trước) vào ngày còn chỗ (ít điểm nhất trước). Mỗi lần thử đều chạy lại `Order -> Schedule -> Attach` và kiểm tra toàn bộ luật; còn vi phạm thì bỏ lần thử đó.
- **Độ phức tạp** ($r$ số điểm bị cắt $\le n$, $d$ số ngày):
  - **Time:** Best **$O(N)$** (hợp lệ ngay lần đầu) · Worst **$O((r + r \cdot d) \cdot (T_{\text{Order}} + T_{\text{Schedule}} + T_{\text{Attach}}))$**. Phần $r \cdot d$ có trần 400 lần thử, và giảm dần khi số địa điểm vượt 150.
  - **Space:** **$O(N + \text{Order})$**
- **Vì sao có lượt thêm lại:** đo 216 chuyến (4 nhóm tỉnh × 3, 5, 7 ngày × 3 nhịp × 3 kiểu người dùng × ngân sách 15 và 60 triệu), tổng Score các điểm còn lại tăng từ 294,5 lên 408,4 ở mức 15 triệu và từ 576,1 lên 635,5 ở mức 60 triệu. Số chuyến lập được không đổi.
- **Số đo của lượt thêm lại ở trên và hai phương án từng bị loại** (siết knapsack theo trần số điểm; bỏ điểm tốn kém trước) là của bản knapsack một chiều. Khi Select chưa biết tính tiền thì cả hai đúng là làm lịch tệ hơn. Khi đã biết, chúng trở thành phần chính của cách mới; số đo ở mục 7.5.
- **Ví dụ thật (Ninh Bình, 3 ngày từ 25/12/2026, balanced, 5 triệu, 2 người):** bỏ Lotus Lake Board Walk, bỏ Bảo tàng Dệt may Việt Nam vì quá tiền, rồi thêm lại Lotus Lake vào ngày 1 vì lúc này đã vừa ví.


---|---|---|---|
| 1 | Bỏ | Bảo tàng Lịch Sử Phan Thiết (0,389) | Ngày đó đi đường quá 180 phút |
| 2 | Bỏ | Bảo tàng Hồ Chí Minh (0,539) | Như trên |
| 3 | Bỏ | Chợ Hòa Ninh (0,376) | Như trên |
| 4 | Bỏ | Biệt thự Hằng Nga (0,384) | Ngày đó quá 4 điểm |
| 5 | Bỏ | Chợ Đà Lạt (0,391) | Như trên |
| 6 | Thêm lại | Chợ Đà Lạt vào ngày 1 | Ngày 1 lúc này mới có 2 điểm, thêm vào vẫn đúng luật |
| 7 | Thêm lại | Biệt thự Hằng Nga vào ngày 1 | Ngày 1 còn đúng 1 chỗ trống |

  Chọn 14 điểm; trước đây còn 9 (2, 3, 4 điểm mỗi ngày), giờ còn 11 (4, 3, 4). Bảo tàng Hồ Chí Minh có Score cao nhất nên được thử trước, nhưng ở quá xa nên vẫn bị loại.


---


## 3. Tóm tắt độ phức tạp các bước GĐ3 (tham chiếu nhanh)


| Bước | Module | Time (Best / Avg / Worst) | Space |
|---|---|---|---|
| 1. Filter | [`filter.js`](../src/VietNamTrip.Core/filter.js) | O(P) / O(P) / O(Pd) (d: ngày đi) | O(P) |
| 2. Score | [`score.js`](../src/VietNamTrip.Core/score.js) | O(P) / O(Pd) / O(Pd) | O(P) |
| 3. Select | [`knapsackSelector.js`](../src/VietNamTrip.Core/knapsackSelector.js), [`knapsackDp.js`](../src/VietNamTrip.Core/knapsackDp.js) | O(n) / O(nTM) / O(n² + nTM) (T: ô thời gian, M: ô tiền) | O(nTM) byte (`keep`, trần 16 MB) + O(TM) (`dp`) |




---


## 4. B (Game/Data) — Planner Gate

### 4.1. Planner Gate — Cổng mở lập kế hoạch

**Module:** `src/VietNamTrip.Core/progress.js`

**Hàm:** `getPlannerGate(provinces, completedProvinceIds)`

**Mục đích:** Chỉ mở chức năng lập kế hoạch khi người chơi đã mở khóa đủ 5 tỉnh demo.

> **Trạng thái hiện tại:** hàm này vẫn có trong Core và vẫn có test, nhưng giao diện web **không dùng** nó.
> - Bấm tỉnh nào trong 34 tỉnh cũng chơi được ngay, không theo thứ tự (`web/provinceGame.js`).
> - Biểu mẫu lập lịch luôn mở và chọn được cả 34 tỉnh, không cần giải ghép hình trước.
> - Mỗi lần tải lại trang, tiến độ mở khóa về 0; danh sách Wishlist vẫn giữ.
>
> Các quy tắc và ví dụ bên dưới mô tả riêng hàm trong Core.

**Input:**
- `provinces`: danh sách tỉnh.
- `completedProvinceIds`: danh sách ID tỉnh đã hoàn thành.

**Output:**
```js
{
    open: boolean,
    unlockedCount: number,
    remaining: number,
    plannableProvinceIds: string[]
}
```

**Quy tắc:**
- Chỉ xét 5 tỉnh demo theo thứ tự `DEMO_PROVINCE_IDS`.
- Lam Đồng được mở khóa mặc định.
- Hoàn thành một tỉnh sẽ mở khóa tỉnh tiếp theo.
- Planner mở khi `unlockedCount >= PLANNER_GATE`.
- Khi Planner chưa mở, `plannableProvinceIds` là mảng rỗng.

**Danh sách 5 tỉnh demo:**
```js
[
    "lam_dong",
    "thai_nguyen",
    "bac_ninh",
    "quang_ninh",
    "ninh_binh"
]
```

**Ví dụ thủ công:**

Trường hợp 1 — Chưa hoàn thành tỉnh nào:
```js
completedProvinceIds = [];

unlockedCount = 1;
remaining = 4;
open = false;
plannableProvinceIds = [];
```

Trường hợp 2 — Hoàn thành 4 tỉnh đầu tiên:
```js
completedProvinceIds = [
    "lam_dong",
    "thai_nguyen",
    "bac_ninh",
    "quang_ninh"
];

unlockedCount = 5;
remaining = 0;
open = true;
plannableProvinceIds = [
    "lam_dong",
    "thai_nguyen",
    "bac_ninh",
    "quang_ninh",
    "ninh_binh"
];
```

**Độ phức tạp:**
- Time: O(n + p), với n là số ID hoàn thành và p là số tỉnh demo.
- Space: O(p), với Set chứa các ID tỉnh demo đã hoàn thành.

---

## 5. A (Thuật toán GĐ5) — Cận dưới ngân sách & Nới lỏng ràng buộc mềm (Task A1)

**Module:** `src/VietNamTrip.Core/relaxation.js`

### 5.1. Cận dưới ngân sách khả thi (`estimateMinFeasibleBudget`)
- **Công thức:** `rooms = ceil(headcount / 2)`, `nights = 0` nếu `days <= 1` (ngược lại `days - 1` theo mặc định `n_minus_1` hoặc `days` theo `n_nights`), `perDayFoodVnd = sum(3 quán ăn rẻ nhất) * headcount`, `perNightLodgingVnd = minLodging * rooms`, `minBudgetVnd = nights * perNightLodgingVnd + days * perDayFoodVnd`, `perDayVnd = round(minBudgetVnd / days)`. Số ngày gợi ý `suggestedDays = floor(budgetVnd / (perDayFoodVnd + perNightLodgingVnd))` cho chế độ `n_nights`, hoặc `floor((budgetVnd + perNightLodgingVnd) / (perDayFoodVnd + perNightLodgingVnd))` cho chế độ `n_minus_1` (bằng `0` nếu `budgetVnd < perDayFoodVnd` hoặc không có dữ liệu giá). Khớp hoàn toàn với `buildBudgetSection` (`attach.js`) và `budgetRules.js`.
- **Độ phức tạp:** Time **$O(n + k)$** (duyệt tuyến tính 1 lượt `pois`, giữ top-3 quán ăn rẻ nhất trong $O(1)$, $k = |provinceIds|$), Space **$O(k)$**.

### 5.2. Nới lỏng ràng buộc mềm có thứ tự (`planWithRelaxation`)
- **Thuật toán (Tìm kiếm tham lam có thứ tự & cộng dồn):** Chạy `planFn(profile)`. Nếu thất bại, nới cộng dồn đúng thứ tự BR 8.3.2:
  1. `dietary`: bỏ `dietary` nếu có (giữ nguyên `allergies`).
  2. `lodging_type`: `TripProfile` chưa có trường này nên ghi `{ rule: "lodging_type", skipped: true }`, không gọi lại `planFn`.
  3. `pace`: hạ từng nấc `packed -> balanced -> relaxed`.
  4. `interests`: bỏ dần sở thích cuối cùng nếu còn nhiều hơn 1.
- Dừng ngay khi `ok: true`, tổng số lần gọi `planFn` tối đa là **6**. Nếu vẫn thất bại, trả về kết quả thất bại của **lần chạy đầu tiên** kèm `relaxations` và `budgetAdvice` (khi lỗi là `BUDGET_EXCEEDED` hoặc `NO_FEASIBLE_SET`).
- **Vì sao không chọn vét cạn $2^4 = 16$ tổ hợp:** Tốn tới 16 lần chạy pipeline và có thể làm mất thứ tự ưu tiên mà BR 8.3.2 quy định.
- **Độ phức tạp:** Time **$O(K \cdot T_{\text{pipeline}} + n)$** với $K \le 6$, Space **$O(k)$** ngoài dữ liệu kết quả pipeline.

### 5.3. Ví dụ tính tay (Task A1)

Xét profile đi Hà Nội quá ít ngân sách:
```js
profile = {
  days: 3, startDate: "2026-12-10", budgetVnd: 1000000, provinceIds: ["ha_noi"],
  groupTypes: ["friends"], headcount: 2, allergies: ["peanut"],
  dietary: ["vegetarian"], pace: "packed", interests: ["nature", "culture", "food"]
}
```
Trong `data/pois.json` của `ha_noi`: `lodging` rẻ nhất là `vyan_homestay` (`420.000đ`), 3 `restaurant` rẻ nhất là `xing` (`55.000đ`), `laike_cafe` (`55.000đ`), `dirty_bird` (`120.000đ`). Với `headcount = 2` (`rooms = 1`, mặc định `n_minus_1` cho `days = 3` ⇒ `nights = 2`):
$\Rightarrow$ `perDayFoodVnd = 230.000 × 2 = 460.000đ`; `perNightLodgingVnd = 420.000 × 1 = 420.000đ`; `minBudgetVnd = 2 × 420.000 + 3 × 460.000 = 2.220.000đ > 1.000.000đ`; `perDayVnd = 740.000đ`; `suggestedDays = floor((1.000.000 + 420.000) / 880.000) = 1`.

**Truy vết từng lần thử của `planWithRelaxation` (trường hợp thất bại hoàn toàn do ngân sách):**

| Lần gọi `planFn` | Luật vừa nới | Giá trị profile đổi (cộng dồn) | Kết quả |
|---|---|---|---|
| **1** | *(Chạy gốc)* | `dietary=["vegetarian"], pace="packed", interests=["nature","culture","food"]` | `ok: false` (`BUDGET_EXCEEDED` / `NO_FEASIBLE_SET`) → giữ làm `firstResult` |
| **2** | Bậc 1: `dietary` | `dietary=[]` (giữ `allergies=["peanut"]`) | `ok: false` |
| *(không gọi)* | Bậc 2: `lodging_type` | Không đổi profile, ghi `{ rule: "lodging_type", skipped: true }` | Bỏ qua bước chạy |
| **3** | Bậc 3a: `pace` | `pace="balanced"` | `ok: false` |
| **4** | Bậc 3b: `pace` | `pace="relaxed"` | `ok: false` |
| **5** | Bậc 4a: `interests` | `interests=["nature","culture"]` (bỏ `"food"`) | `ok: false` |
| **6** | Bậc 4b: `interests` | `interests=["nature"]` (bỏ `"culture"`, còn 1 sở thích → dừng giảm) | `ok: false` (đạt trần 6 lần gọi) |

Kết quả trả về: `{ ...firstResult, relaxations: [dietary, lodging_type(skipped), pace(packed->balanced), pace(balanced->relaxed), interests(-food), interests(-culture)], budgetAdvice: { minBudgetVnd: 2220000, perDayVnd: 740000, suggestedDays: 1, headcount: 2, rooms: 1, nights: 2, lodgingNightsMode: "n_minus_1" } }`.

*(Ngược lại, nếu cùng profile trên nhưng `budgetVnd = 6.000.000đ` và chỉ vì `dietary: ["halal"]` khiến bước Filter loại hết quán ăn ở lần 1, thì ngay ở **lần gọi 2** sau khi bỏ `dietary`, `planFn` trả `ok: true` và hàm **dừng sớm** với `relaxations: [{ rule: "dietary", from: ["halal"], to: [] }]`, `budgetAdvice: null`.)*

## 6. C (Giao diện GĐ5) — Giải thích vì sao chọn mỗi điểm (Task C1)

- **Ý tưởng:** câu lý do lấy thẳng từ các thành phần Score đã lưu trong `scoreDetails`, nên luôn khớp với lý do thuật toán thật sự dùng để chọn.
- **Cách làm (`explain.js`):** tính đóng góp `w × giá trị` của I, G, S, R; bỏ thành phần bằng 0; sắp giảm dần, bằng nhau thì theo thứ tự cố định I → G → S → R (BR 8.3.4); lấy 2 cái đầu rồi chuyển thành lời. Thêm "open <thứ> at <giờ đến>", "You starred this" nếu `pinned`, "(details may have changed)" nếu `stale`.
- **Độ phức tạp:** mỗi điểm sắp 4 phần tử, coi như O(1); cả lịch trình O(m) với m là số điểm.

### 6.1. Ví dụ tính tay (Task C1)

Profile 5 tỉnh × 7 ngày (giống test trong `explain.test.js`): `startDate = 2026-12-25`, `interests = ["nature", "culture", "food"]`, `groupTypes = ["friends"]`, `landmarks = "few"`.

POI: **Chợ Đà Lạt** (`cho_da_lat`), tags `local-food, street-food, culture, shopping, market, outdoor`, rơi vào ngày 4 (28/12/2026).

Trọng số trong `config/score.json`: `wi 0.30, wg 0.15, ws 0.15, wr 0.15, wu 0.15, wc 0.10`. Với `landmarks = "few"` hệ số của `wr` là 1.0 nên trọng số giữ nguyên (tổng vẫn bằng 1).

| Thành phần | Giá trị | Vì sao | Trọng số | Đóng góp |
|---|---|---|---|---|
| I | 2/3 ≈ 0,6667 | khớp `culture` (tag culture) và `food` (tag local-food), không khớp `nature`: 2 trên 3 sở thích | 0,30 | **0,2000** |
| G | 0 | không có tag nào trong `groupTags.friends` | 0,15 | 0 |
| S | 0,90 | độ hợp mùa tháng 12 của Lâm Đồng | 0,15 | **0,1350** |
| R | 0,72 | độ nổi tiếng | 0,15 | 0,1080 |
| U | 0 | không được đánh sao | 0,15 | 0 |
| C | 0,0147 | phạt giá (30.000đ so với ngân sách mỗi điểm) | −0,10 | −0,00147 |

Score = 0,2000 + 0 + 0,1350 + 0,1080 + 0 − 0,00147 = **0,44153** (khớp `raw` trong `scoreDetails`).

Câu giải thích chỉ xét {I, G, S, R}: đóng góp lần lượt 0,2000 / 0 / 0,1350 / 0,1080, nên 2 lớn nhất là **I** rồi **S**.
- I → sở thích đầu tiên trong profile mà POI khớp là `culture` → "your interest in culture".
- S → tháng của ngày đi là 12 → "the December season".
- Ngày 4 = 25/12 + 3 ngày = 28/12/2026, thứ Hai (spec mục 10 ý 3); giờ đến từ Schedule là 10:48.

Kết quả: **"Chosen for your interest in culture and the December season, open Monday at 10:48"**.

Đối chiếu: **Thác Datanla** cùng ngày có I = 1/3 (đóng góp 0,10) nhưng R = 0,87 (0,1305) và S = 0,90 (0,135), nên câu của nó là "the December season and its popularity". Đây là hệ quả bậc hai nêu trong task: khi I thấp, điểm được chọn nhờ R, và câu giải thích cho thấy điều đó.


---


## 7. Đợt sửa tám bước (12/2026): Select biết tính tiền

Ý chính: trước đây mỗi bước tự thấy mình hợp lý, cộng lại thì vượt ví. Select chọn dư gấp đôi, Validate cắt tới khi hết quá tiền, cắt cả vào ngày duy nhất của một tỉnh. Một ràng buộc càng được biết sớm thì càng rẻ để giữ.


### 7.1. Knapsack 0/1 hai chiều ([`knapsackDp.js`](../src/VietNamTrip.Core/knapsackDp.js), [`knapsackSelector.js`](../src/VietNamTrip.Core/knapsackSelector.js))

**Bài toán.** Mỗi điểm có giá trị là Score và hai trọng lượng: phút và đồng. Chọn tập có tổng Score lớn nhất mà không vượt sức chứa nào.

**Công thức**, duyệt `t` và `m` từ cao xuống thấp để mỗi điểm chỉ được lấy một lần:

```
dp[t][m] = max(dp[t][m], dp[t - wt][m - wm] + score)
```

**Đổi ra ô.** Thời gian: một ô bằng 1/11 trọng lượng sàn (mục 7.2). Tiền: tối đa 300 ô. Trọng lượng làm tròn lên, sức chứa làm tròn xuống, nên nghiệm luôn vừa với số thật. Nếu lấy hết ứng viên vẫn đủ tiền thì bỏ hẳn chiều tiền cho nhẹ.

**Độ phức tạp.** Thời gian $O(n \cdot T \cdot M)$, bộ nhớ $O(n \cdot T \cdot M)$ byte để lần ngược. Mỗi tỉnh giải một bài riêng nên tỉnh nào cũng có phần.

**Ví dụ tính tay.** Sức chứa 4 ô thời gian, 3 ô tiền.

| Điểm | Thời gian | Tiền | Score |
|---|---|---|---|
| A | 2 | 3 | 0,9 |
| B | 2 | 1 | 0,6 |
| C | 1 | 1 | 0,5 |
| D | 3 | 0 | 0,7 |

| Tập | Thời gian | Tiền | Score | Vừa? |
|---|---|---|---|---|
| A + B | 4 | **4** | 1,5 | Không, quá tiền |
| A + C | 3 | **4** | 1,4 | Không, quá tiền |
| **C + D** | 4 | 1 | **1,2** | Có, tốt nhất |
| B + C | 3 | 2 | 1,1 | Có |
| A | 2 | 3 | 0,9 | Có |

Bản một chiều chỉ thấy cột thời gian nên chọn A + B, rồi Validate phải bỏ bớt. Bản hai chiều ra thẳng C + D.


### 7.2. Trọng lượng sàn: gói luật "tối đa kMax điểm mỗi ngày" vào thời gian ([`paceConfig.js`](../src/VietNamTrip.Core/paceConfig.js))

Thêm chiều thứ ba cho số điểm thì bảng to gấp nhiều lần. Thay vào đó, bắt mỗi điểm nặng ít nhất 1/kMax của một ngày.

Nhịp balanced: 9 giờ trừ đệm 20% còn 432 phút. Tối đa 4 điểm nghĩa là 5 chặng, mỗi chặng 180 / 5 = 36 phút. Chặng về khách sạn không thuộc điểm nào nên trừ thẳng: 432 - 36 = 396. Trọng lượng sàn là 396 / 4 = 99 phút.

```
trọng lượng = max(tham quan + 36, 99)
```

Năm điểm nhẹ nhất cũng nặng 495 phút, hơn 396, nên không thể lọt điểm thứ năm. Tính $O(1)$ mỗi điểm.


### 7.3. `budgetPlan`: chia ví một lần ([`budgetPlan.js`](../src/VietNamTrip.Core/budgetPlan.js), [`tripFrame.js`](../src/VietNamTrip.Core/tripFrame.js))

```
tiền tham quan = ngân sách - phòng - ăn - xe về khách sạn - chuyển tỉnh
```

Mức thường: phòng tối đa 35%, ăn tối đa 30%. Thử từ mức rộng xuống mức chật, dừng ở mức đầu tiên còn đủ tiền đi kín số điểm mỗi ngày. Score, Select, Order, Attach cùng đọc bảng này. $O(P \log P + d \cdot P)$ thời gian vì phải sắp giá, $O(P)$ bộ nhớ.

Ví dụ thật (Quảng Ninh, 4 ngày, 6 người, 15 triệu): 15.000k - phòng 3.780k - ăn 7.080k - xe về 192k = 3.948k cho vé và xe tới từng điểm.

`tripFrame` còn tính cận dưới đường đi: nếu hai lần chặng tới khách sạn gần nhất đã vượt `maxTravelMinutes` thì điểm đó bị loại trước khi vào knapsack.


### 7.4. Bỏ điểm theo tỉ số Score / tiền tiết kiệm ([`validate.js`](../src/VietNamTrip.Core/validate.js), `pickWorstValue`)

Ví dụ: đang vượt 100k.

| Điểm | Score | Tiền | Score trên 100k |
|---|---|---|---|
| Đắt | 0,9 | 300k | **0,3** |
| Vừa | 0,5 | 50k | 1,0 |
| Rẻ | 0,4 | 20k | 2,0 |

Luật cũ bỏ Score thấp trước: Rẻ (còn vượt 80k), Vừa (còn vượt 30k), rồi Đắt. Mất cả ba. Luật mới bỏ Đắt, xong ngay, còn giữ 0,9 Score. Đây là tham lam $O(m \log m)$, không bảo đảm tối ưu, nhưng nhờ 7.1 nên hiếm khi phải dùng. Tiền tiết kiệm gồm cả vé của cả nhóm lẫn tiền xe của đoạn vòng. Không bỏ điểm duy nhất của một ngày.


### 7.5. Số đo trước và sau

Chạy `npm run health` (304 chuyến), hoặc mở "Khám sức khoẻ tám bước" trong trang hậu trường.

| | Trước (75593d0) | Sau |
|---|---|---|
| Lịch báo ok mà hỏng | 76 | 0 |
| Lịch lành | 191 | 228 |
| Từ chối có lý do | 37 | 76 |
| Điểm đã chọn rồi bị Validate bỏ | 53,8% | 9,2% |
| Bỏ vì quá tiền | 20,2% | 4,5% |
| Số điểm trong một lịch lành | 7,0 | 7,5 |


## 8. Buổi tối và chuyến dọn khách sạn (12/2026)

Hai lỗi này cùng một gốc: thuật toán bỏ sót một khoảng thời gian có thật.


### 8.1. Buổi tối là một suất riêng ([`evening.js`](../src/VietNamTrip.Core/evening.js))

**Vấn đề.** Nhịp balanced có 432 phút hoạt động, đi từ 8 giờ thì khoảng 16 giờ là hết. Chợ đêm 17 giờ mới mở. Xếp nó như một điểm bình thường thì khách đứng chờ, giờ chờ bị tính vào 432 phút, và Validate bỏ nó.

**Cách giải.** Không kéo dài ban ngày, vì như vậy ngày nào cũng mệt hơn. Mở thêm một chiếc đồng hồ thứ hai:

```
về khách sạn -> ăn tối (sớm nhất 18:00, 60 phút) -> một chỗ chơi -> về khách sạn
```

Buổi tối không tính vào giờ hoạt động, trần đi đường và trần số điểm của ban ngày. Nó có luật riêng:

- Mỗi đêm có trả tiền phòng thì được tối đa một chỗ. Chuyến một ngày và đêm cuối (`n_minus_1`) không có buổi tối.
- Chỗ đó cách khách sạn không quá 30 phút, và mở cửa đủ lâu để chơi xong.
- Về tới khách sạn trước 21:30 (relaxed), 22:30 (balanced), 23:30 (packed).

**Chỗ nào được đi tối?** Chỗ chỉ mở từ 15 giờ trở đi, hoặc có tag `nightlife`. Phố Bùi Viện ghi mở từ 10 giờ sáng, nhưng không ai tới đó lúc 10 giờ sáng.

**Vì sao Select không cần quy hoạch động ở đây?** Knapsack khó vì mỗi vật nặng một khác: lấy một vật to có thể mất hai vật nhỏ. Buổi tối thì chỗ nào cũng nặng đúng một đêm. Mọi vật nặng bằng nhau thì cứ lấy Score cao xuống thấp là tối ưu. Tính $O(n \cdot d)$, vì mỗi chỗ phải hỏi lại từng đêm có mở cửa không.

Nói cho đúng: điều này chỉ chắc chắn khi xét riêng số đêm. Thêm trần tiền và ngày đóng cửa thì tham lam là xấp xỉ.

**Tiền.** Mỗi ngày có kMax điểm ban ngày và 1 điểm buổi tối, nên buổi tối được tối đa 1/(kMax + 1) phong bì tham quan. Không tiêu hết thì trả lại ban ngày.

**Từng bước làm gì:**

| Bước | Việc với buổi tối |
|---|---|
| Select | Chọn `eveningIds` trước, phần còn lại mới vào knapsack |
| Group | K-means chỉ chia ban ngày. Sau đó đặt từng chỗ tối vào đêm nó mở cửa, rồi đêm ngủ gần nó nhất |
| Order | Đường ngắn nhất chỉ tính ban ngày |
| Schedule | Chạy đồng hồ thứ hai, bắt đầu sau khi ban ngày đã về |
| Attach | Bữa tối 60 phút trước khi đi chơi; tính tiền xe hai lượt |
| Validate | Không vừa (`EVENING_DOES_NOT_FIT`) thì chỉ bỏ buổi tối, rồi thử đêm khác. Ngày chỉ có buổi tối vẫn là `EMPTY_DAY` |

**Ví dụ thật** (TP.HCM, 3 ngày): ban ngày xong lúc trưa, ăn tối 18:00-19:00, 19:03 tới phố đi bộ Nguyễn Huệ, 20:03 về.


### 8.2. Dọn sang khách sạn khác thì phải đi đường ([`schedule.js`](../src/VietNamTrip.Core/schedule.js), `hotelTransferBetween`)

**Vấn đề.** Trước đây chỉ chặng *khác tỉnh* mới tốn giờ. Đổi khách sạn trong cùng tỉnh tốn 0 phút và 0 đồng: tối ngủ Châu Đốc, 8 giờ sáng đã ở Phú Quốc.

**Cách giải.** Sáng hôm đổi chỗ, đồng hồ chạy từ khách sạn cũ: đi sang khách sạn mới rồi mới bắt đầu chơi. Giờ và tiền tra trong đồ thị đường đi, $O(1)$. Giống chặng khác tỉnh, chặng này đẩy giờ xuất phát muộn đi chứ không trừ vào 432 phút.

Hai chỗ khác phải biết theo:

- **Chọn khách sạn khi ví cạn** ([`lodgingChoice.js`](../src/VietNamTrip.Core/lodgingChoice.js)): phòng rẻ hơn 100k mà tiền xe chở đồ 400k thì ở lại.
- **Không dọn vào ngày cuối** ([`group.js`](../src/VietNamTrip.Core/group.js), `avoidMovingOnLastDay`): đêm cuối không ngủ lại, nên dọn hôm đó là đi mấy tiếng mà không được ngủ đêm nào. Nếu đi ngược thứ tự ngày mà tránh được thì đi ngược; quãng đường giữa các cụm vẫn vậy. An Giang 4 ngày nhờ thế mà đi Phú Quốc trước và có một đêm ở đó.


### 8.3. Số đo trước và sau

304 chuyến của `npm run health`, data 34 tỉnh (566169b).

| | Trước | Sau |
|---|---|---|
| Lịch lành theo máy chấm | 248 | 245 |
| trong đó có đổi khách sạn mà tốn 0 phút, 0 đồng | 135 | 0 |
| trong đó tính đủ tiền dọn thì vượt ví | 70 | 0 |
| Chuyến có đi chơi tối | 0 | 85 |
| Số điểm ban ngày mỗi lịch | 8,8 | 8,2 |
| Điểm đã chọn rồi bị Validate bỏ | 14,7% | 21,1% |
| trong đó vì quá tiền | 4,5% | 9,9% |

Hai dòng cuối vượt mục tiêu (15% và 5%). Select chưa biết trước chuyến nào sẽ phải đổi khách sạn, nên chọn dư rồi Validate mới cắt. Đã thử dự trù trước tiền dọn trong `budgetPlan`, nhưng chỉ còn 241 lịch lành nên không dùng.


## 9. Chọn vùng trước, chọn điểm sau ([`stayZones.js`](../src/VietNamTrip.Core/stayZones.js))

**Vấn đề.** Sau sáp nhập, một tỉnh có thể gồm hai nơi cách nhau mấy tiếng, như Đà Lạt và Phan Thiết. Select hỏi "điểm này cách khách sạn gần nhất bao xa?". Đà Lạt có khách sạn, Phan Thiết cũng có, nên điểm nào trông cũng gần. Chuyến xe nối hai nơi thì không nằm trong bảng tính nào. Đo trên 120 chuyến có đổi khách sạn: tiền xe thật vượt dự trù trung bình 4,8 triệu mỗi chuyến, trong khi tiền phòng và tiền ăn đều nằm trong dự trù.

**Cách giải.** Đổi thứ tự câu hỏi, giống người thật lên kế hoạch: ở đâu trước, đi chơi gì sau.

1. **Gom khách sạn thành vùng** bằng union-find: hai khách sạn cách nhau không quá 30 phút thì nối lại, mỗi nhóm liên thông là một vùng. $O(L^2)$, L là số khách sạn của tỉnh.
2. **Chấm từng vùng** bằng một bảng knapsack 2 chiều. Bảng tính cho D ngày chứa sẵn đáp án cho 1, 2, ..., D - 1 ngày, nên chỉ giải một lần rồi tra.
3. **Ghép vùng** bằng quy hoạch động:

```
best[d][m] = max theo d', m' của  best_trước[d - d'][m - m' - tiền xe sang vùng z] + V_z[d' ngày - giờ xe][m']
```

Thử mọi thứ tự của tối đa 3 vùng. Độ phức tạp $O(Z \cdot n \cdot T \cdot M + S \cdot D^2 \cdot M^2)$: Z là số vùng, S là số dãy vùng, D là số ngày, M = 60 ô tiền.

**Tiền của một vùng** gồm vé và chặng tới từng điểm, cộng phần vượt dự trù của `budgetPlan`: phòng đắt hơn, chặng về khách sạn dài hơn, đường từ tỉnh trước vào xa hơn. Phòng rẻ ở xa vì thế không còn được lợi giả.

**Luật phụ.** Qua thêm vùng phải hơn ở yên ít nhất 5% Score. Vùng có điểm đã ghim luôn được ưu tiên. Đã ghim khách sạn thì chỉ ở đó. Ví không đủ cho phương án nào thì lấy vùng rẻ nhất rồi để Validate phán xử.

**Ví dụ tính tay.** 3 ngày, mỗi ngày 2 điểm. Vùng A có 6 điểm Score 0,5. Vùng B có 2 điểm Score 0,9. Ở yên A: 6 x 0,5 = 3,0. A hai ngày rồi B một ngày: 4 x 0,5 + 2 x 0,9 = 3,8, hơn 5% nên đi. Nếu chuyến xe mất nửa ngày thì thứ tự bắt đầu quan trọng: tới B sau thì mất một điểm 0,9, tới B trước thì chỉ mất một điểm 0,5, còn 3,3, vẫn nên đi. Mất trọn một ngày thì còn 2,8, vậy ở yên.

**Chỗ xấp xỉ.** Khi so các dãy nhiều vùng, mỗi điểm chỉ tính cho vùng gần nó nhất, và chỗ chơi tối không được tính vào điểm của vùng.

**Các bước sau** nhận danh sách chặng ở qua `ctx.provinceDays`, mỗi chặng có `poiIds`. Group chia ngày trong từng chặng, và Validate không đắp điểm vùng này vào ngày của vùng kia.

### Số đo trước và sau

304 chuyến của `npm run health`, data 34 tỉnh (566169b). "Trước" là bản ở mục 8.

| | Trước | Sau |
|---|---|---|
| Lịch lành | 245 | 248 |
| Điểm đã chọn rồi bị Validate bỏ (mục tiêu 15%) | 21,1% | 8,8% |
| trong đó vì quá tiền (mục tiêu 5%) | 9,9% | 4,5% |
| Số điểm mỗi lịch, tính cả buổi tối | 8,7 | 9,2 |
| Tổng Score mỗi lịch (245 chuyến cả hai bản đều lập được) | 3,56 | 3,69 |
| Chuyến có đi chơi tối | 85 | 92 |

Không chuyến nào từ lập được thành bị từ chối. Đã thử ngưỡng gộp vùng 45 và 60 phút: 60 phút làm tỉ lệ bỏ điểm tăng lại.
