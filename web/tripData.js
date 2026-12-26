// Dữ liệu cho biểu đồ chuyến đi, không đụng HTML nên test được bằng Vitest.
// buildTrip gom những gì lõi đã trả về theo từng ngày; editProfile đổi yêu cầu để tám bước chạy lại.

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MEAL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const RAIN = (mm) => (mm >= 150 ? "often rainy, bring a raincoat" : mm >= 60 ? "some rain" : "little rain");
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

export const dong = (n) => `${Number(n ?? 0).toLocaleString("en-US")} VND`;
export const duration = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);

export function buildTrip(result, provinceNames = new Map()) {
  const { plan, profile } = result;
  const nameOf = new Map();
  for (const d of plan.activities) for (const s of d.stops) nameOf.set(s.poiId, s.name);
  for (const d of plan.lodging) if (d.lodging) nameOf.set(d.lodging.id, d.lodging.name);
  for (const d of result.orderedDays ?? []) if (d.lodging) nameOf.set(d.lodging.id, d.lodging.name);
  const inTrip = new Set(plan.activities.flatMap((d) => d.stops.map((s) => s.poiId)));
  const place = (id) => nameOf.get(id) ?? "your stay";
  const province = (id) => provinceNames.get(id) ?? id;

  const days = plan.activities.map((act, i) => {
    const [y, m, dd] = profile.startDate.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, dd + i)); // tính theo UTC để múi giờ máy không làm lệch ngày
    const provinceIds = [...new Set(act.stops.map((s) => s.provinceId))];
    const health = plan.healthcare.byDay?.[i];
    const month = date.getUTCMonth() + 1;
    return {
      day: act.day,
      date: `${WEEKDAY[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH[month - 1]}`,
      provinces: provinceIds.map(province),
      stops: act.stops.map((s) => ({
        id: s.poiId, name: s.name, start: minutesOf(s.arrive), end: minutesOf(s.depart), arrive: s.arrive, depart: s.depart, evening: Boolean(s.evening),
        price: s.priceVnd, reason: s.explainReason, wait: s.waitMinutes,
        rainPlan: plan.backup.items?.find((b) => b.day === act.day && b.outdoorPoiId === s.poiId)?.alternatives.find((a) => !inTrip.has(a.id)) ?? null,
      })),
      meals: (plan.food[i]?.meals ?? []).filter((m) => m.chosen).map((m) => ({
        label: MEAL[m.meal] ?? m.meal, name: m.chosen.name, price: m.chosen.priceVnd, window: m.window, start: m.startMinutes, end: m.endMinutes,
      })),
      moves: (plan.transport[i]?.segments ?? []).map((s) => ({
        from: s.isInterProvince ? province(s.fromProvinceId) : place(s.from), to: s.isInterProvince ? province(s.toProvinceId) : place(s.to),
        minutes: s.minutes, km: s.km, cost: s.costVnd, far: Boolean(s.isInterProvince || s.isHotelTransfer), fly: s.mode === "flight",
        start: s.departMinutes, end: s.arriveMinutes, window: s.depart ? `${s.depart}-${s.arrive}` : "",
      })),
      minutes: plan.transport[i]?.totalMinutes ?? 0,
      km: plan.transport[i]?.totalKm ?? 0,
      money: plan.budget.perDay[i],
      hotel: plan.lodging[i]?.lodging ?? null,
      hospital: health?.nearestHospital ?? null,
      weather: plan.context.weatherRecords?.filter((w) => provinceIds.includes(w.province_id) && w.month === month)
        .map((w) => `${province(w.province_id)} about ${Math.round(w.avg_temp_c)}°C, ${RAIN(w.rain_mm)}`) ?? [],
    };
  });
  return {
    days,
    stopCount: days.reduce((n, d) => n + d.stops.length, 0),
    provinceCount: new Set(days.flatMap((d) => d.provinces)).size,
    minutes: days.reduce((n, d) => n + d.minutes, 0),
    km: Math.round(days.reduce((n, d) => n + d.km, 0)),
    total: plan.budget.totalVnd,
    remaining: plan.budget.remainingVnd,
    emergency: plan.healthcare.emergencyNumbers,
    // Trục giờ chung cho mọi ngày, nới ra nếu có ngày đi sớm hoặc về muộn
    from: Math.min(420, ...days.flatMap((d) => d.stops.map((s) => s.start))),
    to: Math.max(1260, ...days.flatMap((d) => d.stops.map((s) => s.end))),
  };
}

// Trả về yêu cầu mới, không sửa cái cũ (để còn hoàn tác).
export function editProfile(profile, action) {
  const avoid = new Set(profile.mustAvoid ?? []);
  const keep = new Set(profile.mustVisit ?? []);
  const next = { ...profile };
  if (action.type === "remove") { avoid.add(action.id); keep.delete(action.id); }
  if (action.type === "restore") avoid.delete(action.id);
  if (action.type === "keep") keep.add(action.id);
  if (action.type === "unkeep") keep.delete(action.id);
  if (action.type === "swap") { avoid.add(action.id); keep.delete(action.id); keep.add(action.to); avoid.delete(action.to); }
  if (action.type === "set") next[action.field] = action.value;
  return { ...next, mustAvoid: [...avoid], mustVisit: [...keep] };
}

// Lõi giữ chặt mọi điểm đã đánh sao, nên đánh sao nhiều chỗ đắt hoặc xa có thể làm cả chuyến không xếp được.
// Khi đó xếp lại một lần không có Wishlist, để đánh sao không bao giờ làm mất lịch trình. `send` gửi yêu cầu lên máy chủ.
export async function planWithWishlist(send, profile) {
  const first = { ...(await send(profile)), profile, note: "" };
  if (first.ok || !profile.wishlist?.length) return first;
  const plain = { ...profile, wishlist: [] };
  const second = await send(plain);
  const note = second.ok ? "Your starred places did not all fit these choices, so this plan was made without giving them priority. " : "";
  return { ...second, profile: plain, note };
}

// Một câu cho biết lần tính lại vừa rồi đã làm thay đổi những gì.
export function describeChange(before, after) {
  const names = (t) => new Map(t.days.flatMap((d) => d.stops.map((s) => [s.id, s.name])));
  const a = names(before), b = names(after);
  const added = [...b].filter(([id]) => !a.has(id)).map(([, n]) => n);
  const gone = [...a].filter(([id]) => !b.has(id)).map(([, n]) => n);
  const list = (x) => (x.length > 3 ? `${x.slice(0, 3).join(", ")} and ${x.length - 3} more` : x.join(", "));
  const money = after.total - before.total;
  const parts = [];
  if (added.length) parts.push(`added ${list(added)}`);
  if (gone.length) parts.push(`removed ${list(gone)}`);
  if (money) parts.push(`${money > 0 ? "costs" : "saves"} ${dong(Math.abs(money))}${money > 0 ? " more" : ""}`);
  return parts.length ? `Plan updated: ${parts.join("; ")}.` : "Plan recalculated, nothing changed.";
}
