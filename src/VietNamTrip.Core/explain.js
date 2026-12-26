import { loadScoreConfig, effectiveWeights } from "./scoreConfig.js";
import { interestMatch } from "./score.js";

// Thứ tự cố định, dùng để phá hòa (BR 8.3.4)
const ORDER = ["I", "G", "S", "R"];
const WEIGHT_KEY = { I: "wi", G: "wg", S: "ws", R: "wr" };
const EPS = 1e-9;

const INTEREST_LABEL = {
  nature: "nature", culture: "culture", food: "food", beach: "beaches",
  adventure: "adventure", spiritual: "spiritual sites", photography: "photography",
  wellness: "wellness", nightlife: "nightlife", shopping: "shopping",
};
const GROUP_LABEL = {
  solo: "solo travelers", couple: "couples", friends: "friends", family: "families",
  children: "children", seniors: "seniors", pets: "pets",
};
const WEEKDAY_LABEL = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday",
  fri: "Friday", sat: "Saturday", sun: "Sunday",
};

const MONTH_LABEL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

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
    return hit ? `your interest in ${INTEREST_LABEL[hit] ?? hit}` : null;
  }
  if (key === "G") {
    const g = profile.groupTypes?.[0];
    return g ? `its appeal to ${GROUP_LABEL[g] ?? g}` : null;
  }
  if (key === "S") {
    const month = Number(stop?.date?.slice(5, 7));
    return month ? `the ${MONTH_LABEL[month - 1]} season` : null;
  }
  return "its popularity";
}

export function openingPhrase(stop) {
  const day = WEEKDAY_LABEL[stop?.weekday];
  return day ? `open ${day} at ${stop.arrive}` : null;
}

export function buildExplainReason(poi, detail, stop, profile, config = loadScoreConfig()) {
  if (!detail) return "Chosen for its overall score";
  const p = profile ?? {};
  const weights = effectiveWeights(config, p.landmarks ?? "few");
  const reasons = topTwo(contributions(detail, weights))
    .map((key) => phraseFor(key, poi, p, stop, config))
    .filter(Boolean);

  const parts = [reasons.join(" and ") || "its overall score", openingPhrase(stop)].filter(Boolean).join(", ");
  let text = detail.pinned ? `You starred this. Picked for ${parts}` : `Chosen for ${parts}`;
  if (detail.stale) text += " (details may have changed)";
  return text.length > 120 ? text.slice(0, 119) + "…" : text;
}