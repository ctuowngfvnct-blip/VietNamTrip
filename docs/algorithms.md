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
  3. Cân bằng lại (*Rebalance*) bằng chuyển điểm biên sang ngày khác nếu cụm vượt trần `maxTravelMinutes` hoặc `maxActiveHours` của nhịp Q6 ([`paceConfig.js`](../src/VietNamTrip.Core/paceConfig.js)).
- **Độ phức tạp:** ($n = |selected|$, $k = days$, $t \le 20$ vòng lặp)
  - **Time:** Best $O(n \cdot k)$ · Average $O(t \cdot n \cdot k + n^2)$ (rebalance) · Worst $O(t \cdot n \cdot k + n^2 \cdot k)$
  - **Space:** $O(n + k)$


---


### Bước 5: `OrderStep` — Tối ưu thứ tự trong ngày ([`order.js`](../src/VietNamTrip.Core/order.js), [`routeOptimizers.js`](../src/VietNamTrip.Core/routeOptimizers.js))
- **Hàm chính / Class:** `orderDays(days, edges, lodgings, profile, options)` · `new OrderStep(options)` · Strategy `IRouteOptimizer` (`HeldKarpOptimizer`, `NearestNeighborTwoOptOptimizer`)
- **Reads (`ctx`):**
  - `days`: `Poi[][]`
  - `edges`: `Edge[]`
  - `validPois` / `pois`: dùng để chọn `lodging` cho từng ngày (ưu tiên giữ cùng khách sạn qua nhiều đêm trong một tỉnh theo BR 7.2.1 và hợp ngân sách `budgetVnd`).
- **Writes (`ctx`):**
  - `orderedDays`: Array các ngày `{ day, lodging, stops: Poi[], travelMinutes, algorithm }`
  - `orderMeta`: `{ totalTravelMinutes, warnings }`
- **Thuật toán (Strategy Pattern `IRouteOptimizer`):**
  - Khi số điểm trong ngày $m \le 15$: **`HeldKarpOptimizer`** (Bitmask DP `dp[mask][last]`, nghiệm tối ưu tuyệt đối cho chu trình `lodging -> stops -> lodging`).
  - Khi $m > 15$: **`NearestNeighborTwoOptOptimizer`** (tham lam láng giềng gần nhất + hoán đổi cạnh 2-opt cải thiện cục bộ).
- **Độ phức tạp (cho mỗi ngày $m$ điểm):**
  - `HeldKarpOptimizer` ($m \le 15$): Time Best/Avg/Worst **$O(m^2 \cdot 2^m)$** · Space **$O(m \cdot 2^m)$**
  - `NearestNeighborTwoOptOptimizer`: Time Best **$O(m^2)$** · Avg/Worst **$O(m^2 \cdot p)$** ($p$ số vòng cải thiện 2-opt) · Space **$O(m)$**


---


### Bước 6: `ScheduleStep` — Lập lịch giờ đến / đi ([`schedule.js`](../src/VietNamTrip.Core/schedule.js))
- **Hàm chính / Class:** `scheduleDays(orderedDays, profile, edges, options)` · `new ScheduleStep(options)`
- **Reads (`ctx`):** `orderedDays`, `profile` (`startDate`, `days`, `pace`), `edges`
- **Writes (`ctx`):**
  - `scheduledDays`: `ScheduledStop[][]` — mỗi điểm gồm `{ poi, arrive, depart, arriveMinutes, departMinutes, waitMinutes, travelMinutesFromPrev, visitMinutes, date, weekday, closedViolation, violationReason }` (`arrive`/`depart` dạng `"HH:MM"`).
  - `scheduleMeta`: `{ days: [{ day, date, weekday, lodgingId, startTime, returnTime, totalTravelMinutes, totalVisitMinutes, totalWaitMinutes, bufferMinutes, maxActiveMinutes, totalSpanMinutes, closedViolations }], warnings }`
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
  - `validation`: `{ ok: boolean, violations: Violation[], prunedPoiIds: string[], repairActions: Action[] }`. `prunedPoiIds` chỉ gồm các điểm bị bỏ hẳn; `repairActions` ghi đủ cả `PRUNED_POI` (kèm `reason`) và `RESTORED_POI` (kèm `day`).
  - Cập nhật lại `days`, `orderedDays`, `scheduledDays`, `scheduleMeta`, `plan` nếu có tỉa bớt điểm; nếu vẫn vi phạm (hoặc không còn hoạt động hợp lệ) thì gán `ctx.error` và `ctx.errorReason` để `TripPlannerFacade` chặn trả về plan lỗi (`ok: false`).
- **Thuật toán:**
  - Kiểm tra đủ 11 thành phần, `mustAvoid`, giờ đóng cửa, giới hạn di chuyển & giờ hoạt động mỗi ngày, và trần ngân sách `budgetVnd`.
  - Khi vi phạm ở điểm không bị ghim (`mustVisit`/`wishlist`), loại bỏ lần lượt điểm gây lỗi/điểm thấp nhất, tự phân cụm lại nếu sinh ngày trống, và chạy lại `Order -> Schedule -> Attach`.
  - Khi plan đã hợp lệ, `restorePrunedPois` thử thêm lại từng điểm đã bỏ (Score cao trước) vào ngày còn chỗ (ít điểm nhất trước). Mỗi lần thử đều chạy lại `Order -> Schedule -> Attach` và kiểm tra toàn bộ luật; còn vi phạm thì bỏ lần thử đó.
- **Độ phức tạp** ($r$ số điểm bị cắt $\le n$, $d$ số ngày):
  - **Time:** Best **$O(N)$** (hợp lệ ngay lần đầu) · Worst **$O((r + r \cdot d) \cdot (T_{\text{Order}} + T_{\text{Schedule}} + T_{\text{Attach}}))$**. Phần $r \cdot d$ có trần 400 lần thử, và giảm dần khi số địa điểm vượt 150.
  - **Space:** **$O(N + \text{Order})$**
- **Vì sao có lượt thêm lại:** đo 216 chuyến (4 nhóm tỉnh × 3, 5, 7 ngày × 3 nhịp × 3 kiểu người dùng × ngân sách 15 và 60 triệu), tổng Score các điểm còn lại tăng từ 294,5 lên 408,4 ở mức 15 triệu và từ 576,1 lên 635,5 ở mức 60 triệu. Số chuyến lập được không đổi.
- **Phương án đã thử và không chọn:** (a) siết Knapsack theo trần số điểm mỗi ngày: lịch cuối ít điểm hơn vì mất điểm dự phòng; (b) khi quá tiền thì bỏ điểm tốn kém nhất trước: ít ngày trống hơn, nhưng tổng Score thấp hơn khi đi kèm lượt thêm lại và làm hỏng thêm 1 chuyến.
- **Ví dụ (Lâm Đồng, 3 ngày từ 25/12/2026, balanced, 15 triệu, 2 người, thích thiên nhiên và văn hóa):**

| Thứ tự | Việc | Điểm (Score) | Vì sao |
|---|---|---|---|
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
| 3. Select | [`knapsackSelector.js`](../src/VietNamTrip.Core/knapsackSelector.js), [`knapsackDp.js`](../src/VietNamTrip.Core/knapsackDp.js) | O(n) / O(nW) / O(n2+nW) (W: phút) | O(nW) (`keep` bit) + O(W) (`dp`) |




---


## 4. B (Game/Data) — Planner Gate

### 4.1. Planner Gate — Cổng mở lập kế hoạch

**Module:** `src/VietNamTrip.Core/progress.js`

**Hàm:** `getPlannerGate(provinces, completedProvinceIds)`

**Mục đích:** Chỉ mở chức năng lập kế hoạch khi người chơi đã mở khóa đủ 5 tỉnh demo.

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
- **Cách làm (`explain.js`):** tính đóng góp `w × giá trị` của I, G, S, R; bỏ thành phần bằng 0; sắp giảm dần, bằng nhau thì theo thứ tự cố định I → G → S → R (BR 8.3.4); lấy 2 cái đầu rồi chuyển thành lời. Thêm "mở cửa <thứ> lúc <giờ đến>", "Bạn đã đánh sao" nếu `pinned`, "(thông tin có thể đã thay đổi)" nếu `stale`.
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
- I → sở thích đầu tiên trong profile mà POI khớp là `culture` → "hợp sở thích văn hóa".
- S → tháng của ngày đi là 12 → "đúng mùa tháng 12".
- Ngày 4 = 25/12 + 3 ngày = 28/12/2026, thứ Hai (spec mục 10 ý 3); giờ đến từ Schedule là 10:48.

Kết quả: **"Chọn vì hợp sở thích văn hóa và đúng mùa tháng 12, mở cửa thứ Hai lúc 10:48"**.

Đối chiếu: **Thác Datanla** cùng ngày có I = 1/3 (đóng góp 0,10) nhưng R = 0,87 (0,1305) và S = 0,90 (0,135), nên câu của nó là "đúng mùa tháng 12 và được đánh giá cao". Đây là hệ quả bậc hai nêu trong task: khi I thấp, điểm được chọn nhờ R, và câu giải thích cho thấy điều đó.
