import { loadScoreConfig, effectiveWeights } from "./scoreConfig.js";
import { interestMatch } from "./score.js";

// Thứ tự cố định, dùng để phá hòa (BR 8.3.4)
const ORDER = ["I", "G", "S", "R"];
const WEIGHT_KEY = { I: "wi", G: "wg", S: "ws", R: "wr" };
const EPS = 1e-9;

const INTEREST_LABEL = {
  nature: "thiên nhiên", culture: "văn hóa", food: "ẩm thực", beach: "biển",
  adventure: "phiêu lưu", spiritual: "tâm linh", photography: "chụp ảnh",
  wellness: "thư giãn", nightlife: "cuộc sống về đêm", shopping: "mua sắm",
};
const GROUP_LABEL = {
  solo: "đi một mình", couple: "cặp đôi", friends: "bạn bè", family: "gia đình",
  children: "trẻ em", seniors: "người lớn tuổi", pets: "thú cưng",
};
const WEEKDAY_LABEL = {
  mon: "thứ Hai", tue: "thứ Ba", wed: "thứ Tư", thu: "thứ Năm",
  fri: "thứ Sáu", sat: "thứ Bảy", sun: "Chủ nhật",
};

export function contributions(detail, weights) {
  return ORDER.map((key) => ({
    key,
    value: weights[WEIGHT_KEY[key]] * detail[key],
  }));
}

export function topTwo(list) {
  return list
    .filter((c) => c.value > EPS)
    .sort((a, b) => {
      const diff = b.value - a.value;
      if (Math.abs(diff) > EPS) return diff;
      return ORDER.indexOf(a.key) - ORDER.indexOf(b.key);
    })
    .slice(0, 2)
    .map((c) => c.key);
}

export function phraseFor(key, poi, profile, stop, config) {
  if (key === "I") {
    const hit = (profile.interests ?? []).find((i) => interestMatch(poi, [i], config) > 0);
    return hit ? `hợp sở thích ${INTEREST_LABEL[hit] ?? hit}` : null;
  }
  if (key === "G") {
    const g = profile.groupTypes?.[0];
    return g ? `hợp nhóm ${GROUP_LABEL[g] ?? g}` : null;
  }
  if (key === "S") {
    const month = Number(stop?.date?.slice(5, 7));
    return month ? `đúng mùa tháng ${month}` : null;
  }
  return "được đánh giá cao";
}

export function openingPhrase(stop) {
  const day = WEEKDAY_LABEL[stop?.weekday];
  return day ? `mở cửa ${day} lúc ${stop.arrive}` : null;
}

export function buildExplainReason(poi, detail, stop, profile, config = loadScoreConfig()) {
  if (!detail) return "Được chọn theo điểm tổng hợp";
  const p = profile ?? {};
  const weights = effectiveWeights(config, p.landmarks ?? "few");
  const reasons = topTwo(contributions(detail, weights))
    .map((key) => phraseFor(key, poi, p, stop, config))
    .filter(Boolean);

  const parts = [reasons.join(" và "), openingPhrase(stop)].filter(Boolean).join(", ");
  let text;
  if (detail.pinned) text = parts ? `Bạn đã đánh sao, ${parts}` : "Bạn đã đánh sao";
  else text = parts ? `Chọn vì ${parts}` : "Được chọn theo điểm tổng hợp";
  if (detail.stale) text += " (thông tin có thể đã thay đổi)";
  return text.length > 120 ? text.slice(0, 119) + "…" : text;
}