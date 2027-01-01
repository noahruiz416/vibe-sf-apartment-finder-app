/** Merges duplicates into one home, then filters and sorts. */
import { conversion, isShort } from "./terms";
import { flight, type Transit } from "./commute";
import { NICKNAMES } from "./geo";
import { rentControlled } from "./buildings";
import { safety } from "./safety";
import { EMPTY, type Filters, historyOf, reversedRent, type Listing, type Place, type Row, type Status } from "./model";
import { type Clues, distinct, investigate, classify, LIKELY_SCAM, type Review, type Reviews, risky, signals, train } from "./trust";

type Mark = { status: Status; note: string };
export type Marks = Record<string, Mark>;

/** Copies of one home can disagree when they were merged after you marked them. Losing a saved home is the worst outcome. */
const strongest = (marks: Mark[]): Mark | undefined =>
  marks.find((m) => m.status === "saved") ?? marks.find((m) => m.status) ?? marks[0];

/** Gives every copy of a home what you said about any of them, so it survives when one copy disappears. */
export function spread<T>(all: Record<string, T>, rows: Row[], pick: (said: T[]) => T | undefined = (said) => said[0]): Record<string, T> {
  const groups = new Map<string, T[]>();
  for (const row of rows) if (all[row.id]) groups.set(row.group_id, [...(groups.get(row.group_id) ?? []), all[row.id]]);
  const missing = rows.filter((r) => !all[r.id] && groups.has(r.group_id));
  return missing.length ? { ...all, ...Object.fromEntries(missing.map((r) => [r.id, pick(groups.get(r.group_id)!)!])) } : all;
}
export const spreadMarks = (marks: Marks, rows: Row[]) => spread(marks, rows, strongest);

const DAY = 86_400_000;

// Which copy of a duplicated home to show: closest to the landlord first.
const PREFERENCE = [
  "dahlia", "appfolio", "rentsfnow", "avalonbay", "rentdotcom", "apartmentlist", "rentable", "roomies", "spareroom",
  "craigslist", "added", "rentcast",
];
const FILL = ["address", "sqft", "baths", "pets", "image", "description", "available", "posted_at", "built", "units", "violations", "neighborhood", "evictions", "projects"] as const;
/** These describe one point, so they are taken together. */
const PLACE = ["lat", "lng", "neighborhood", "area", "muni_m", "bart_m", "bart_name", "incidents", "incidents_pct", "noise", "noise_pct", "tenants"] as const;
const FEATURES: Record<string, RegExp> = {
  laundry:
    /in[- ]?unit (laundry|washer|w\/?d)|(laundry|washer.{0,12}dryer|w\/d) in[- ]?(the )?unit|in[- ]home (laundry|washer)/,
  parking: /\b(parking|garage|carport)\b/,
  dishwasher: /\bdish ?washer\b/,
  outdoor: /\b(balcony|patio|private deck|backyard|terrace)\b/,
  // "Unfurnished" has no word break before "f".
  furnished: /\bfurnished\b/,
};
// Negation must recognize every spelling the feature filters accept.
// Laundry also needs bare terms for phrases such as "no in-unit laundry".
const THING = `(?:${[
  FEATURES.parking.source,
  FEATURES.dishwasher.source,
  FEATURES.outdoor.source,
  FEATURES.furnished.source,
  "laundry|washer(?: ?/ ?| and | & )dryer|washer|w/d",
].join("|")})`;
const SORT = "(?:(?:off|on)[- ]?(?:st|street|site) |garage |private |assigned |dedicated |in[- ]?unit |in[- ]home )*";
/** "Not included, but available for $200" is still an offer. */
const FOR_A_FEE = "(?!(?: in (?:the )?(?:rent|price))?[ ,;:(-]*(?:(?:but|however)[ ,]*(?:it is |can be )?(?:available|added)|available (?:for (?!move)|at |separately|on request)|extra|optional|\\$\\d))";
/** Features that a post says it lacks. Every home has parking on the street, so that does not count either. */
const WITHOUT = new RegExp([
  `\\b(?:does not|doesn['’]?t|not) includ(?:e|ing) ${SORT}${THING}\\b${FOR_A_FEE}`,
  `\\b${SORT}${THING}(?: in[- ]?unit| spaces?| spots?)?(?:: ?(?:no|none|not included|not available)\\b|(?: is| are)? not (?:included|available|provided|offered)\\b| (?:is|are)n['’]?t (?:included|available|provided|offered)\\b)${FOR_A_FEE}`,
  `\\b(?:or )?(?:no|not|without|isn['’]?t) ${SORT}${THING}\\b`,
  "\\b(?:off[- ])?street parking\\b",
].join("|"), "gi");
/** "Off-street parking" and "with or without parking" stay. */
const offered = (text: string) => text.replace(WITHOUT, (found) => (/^(or |off[- ]street parking$)/i.test(found) ? found : ""));

/** The best copy, with its gaps filled from the others. Sorts `members` best first. */
function merged(members: Row[]): Row {
  const rank = (r: Row) =>
    (r.active ? 0 : 100) + (r.price_min === null ? 50 : 0) + PREFERENCE.indexOf(r.source);
  members.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
  const home: Row = { ...members[0], history: historyOf(members[0]) };
  for (const other of members.slice(1))
    for (const key of FILL) if ((home[key] ?? null) === null) Object.assign(home, { [key]: other[key] });
  const placed = home.lat === null && members.find((m) => m.lat !== null);
  if (placed) for (const key of PLACE) Object.assign(home, { [key]: placed[key] });
  for (const key of FILL) home[key] ??= null; // it may be older than the newest fields
  home.amenities = [...new Set(members.flatMap((m) => m.amenities))];
  return monthly(home);
}

/** Converts weekly and nightly prices to a monthly rent, so that all rents can be compared. */
function monthly(home: Row): Row {
  if (isShort(home)) return { ...home, vs_median: null };
  const per = conversion(home);
  if (!per) return home;
  const convert = (price: number) => Math.round(price * per.times);
  const price_min = convert(home.price_min!);
  return {
    ...home,
    price_min,
    price_max: home.price_max && convert(home.price_max),
    history: home.history.map((h) => ({ ...h, price: convert(h.price) })),
    vs_median: home.median_price && price_min / home.median_price - 1,
    note: [`The post asks $${home.price_min} per ${per.unit}. The rent shown is the monthly equivalent.`, home.note].filter(Boolean).join(" "),
  };
}

interface Context {
  marks: Marks;
  reviews: Reviews;
  /** When each source was first collected. */
  baseline: Map<string, string>;
  clues: Clues;
  weights: number[];
}

function merge(members: Row[], { marks, reviews, baseline, clues, weights }: Context): Listing {
  const home = merged(members);
  // A source's first import says nothing about age, so only later arrivals get a date.
  const first = members.map((m) => m.first_seen).sort()[0];
  const arrived = first > (baseline.get(home.source) ?? first);
  if (!home.posted_at && arrived) home.posted_at = first;
  const mark = strongest(members.map((m) => marks[m.id]).filter(Boolean));
  const review = members.map((m) => reviews[m.id]).find(Boolean);
  const { scam, reasons } = classify(weights, signals(home, members, clues));
  return {
    ...home,
    active: members.some((m) => m.active),
    // An old post can be found late, when the search improves. It is not new.
    is_new: arrived && Date.now() - Date.parse(first) < DAY && Date.now() - Date.parse(home.posted_at ?? first) < 3 * DAY,
    scam: review ? Number(review.fake) : scam,
    reasons,
    review: review ? (review.fake ? "scam" : "legitimate") : null,
    short: isShort(home),
    trips: [],
    status: mark?.status ?? null,
    mark_note: mark?.note ?? "",
    previous_price: home.history.at(-2)?.price ?? null,
    offers: members.map((m) => ({
      id: m.id,
      source: m.source,
      url: m.url,
      price: m.price_min,
      history: historyOf(m),
      first_seen: m.first_seen,
      gone: m.active ? null : m.last_seen,
      risky: risky(m, members, clues),
    })),
  };
}

export function toHomes(rows: Row[], marks: Marks, reviews: Reviews, outcomes: Reviews = {}): Listing[] {
  const baseline = new Map<string, string>();
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const known = baseline.get(row.source);
    if (!known || row.first_seen < known) baseline.set(row.source, row.first_seen);
    if (!row.active && marks[row.id]?.status !== "saved") continue;
    groups.set(row.group_id, [...(groups.get(row.group_id) ?? []), row]);
  }
  const context = { marks, reviews, baseline, clues: investigate(rows, reviews), weights: train(distinct(reviews), Object.values(outcomes)) };
  return [...groups.values()].map((members) => merge(members, context));
}

/** What a review should remember about a home. */
export function evidence(rows: Row[], group: string, clues: Clues): Omit<Review, "fake"> {
  const members = rows.filter((r) => r.group_id === group);
  const home = merged(members);
  return { signals: signals(home, members, clues), text: home.description };
}

/** So "O’Farrell Street" finds "OFarrell St". */
const plain = (text: string) => text.toLowerCase().replace(/['’]/g, "").replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "ave");

/** The words of a home, worked out once, because a search runs on every key you press. */
const texts = new WeakMap<Listing, { text: string; offers: () => string }>();
function textOf(home: Listing) {
  let known = texts.get(home);
  if (!known) {
    const all = [home.title, home.address, home.neighborhood, home.area, home.description, ...home.amenities].filter(Boolean).join(", ");
    let offers: string | undefined;
    // In this order, because "Folsom St parking" is not on the street
    texts.set(home, (known = { text: plain(all), offers: () => (offers ??= plain(offered(all))) }));
  }
  return known;
}

function matches(home: Listing, f: Filters): boolean {
  // Labeling something a scam also hides it.
  const hidden = home.status === "hidden" || (home.review === "scam" && home.status !== "saved");
  if (f.view === "hidden" ? !hidden : f.view === "saved" ? home.status !== "saved" : hidden || !home.active) return false;
  if (f.view === "new" && !home.is_new) return false;
  if (f.kind.length && !f.kind.includes(home.kind)) return false;
  if (f.source.length && !home.offers.some((o) => f.source.includes(o.source))) return false;
  if (f.not_source.length && home.offers.every((o) => f.not_source.includes(o.source))) return false;
  if ((f.neighborhood.length || f.area.length) && !f.neighborhood.includes(home.neighborhood ?? "") && !f.area.includes(home.area ?? "")) return false;
  // A home whose place is unknown stays, because it may well be somewhere else.
  if (f.not_neighborhood.includes(home.neighborhood ?? "") || f.not_area.includes(home.area ?? "")) return false;
  if (f.price_min && (home.price_min === null || home.price_max! < Number(f.price_min))) return false;
  if (f.price_max && (home.price_min === null || home.price_min > Number(f.price_max))) return false;
  if (f.beds.length) {
    const { beds_min: low, beds_max: high } = home;
    if (low === null || high === null) return false;
    if (!f.beds.map(Number).some((b) => (low <= b && b <= high) || (b === 4 && high >= 4))) return false;
  }
  if (f.baths_min && (home.baths_max ?? home.baths ?? 0) < Number(f.baths_min)) return false;
  if (f.pets && home.pets !== true) return false;
  if (f.bart_max_m && (home.bart_m === null || home.bart_m > Number(f.bart_max_m))) return false;
  if (f.safety_min && (safety(home)?.level ?? 0) < Number(f.safety_min)) return false;
  if (f.sqft_min && (home.sqft ?? 0) < Number(f.sqft_min)) return false;
  if (f.hide_fake && home.scam >= LIKELY_SCAM) return false;
  if (f.max_age_days) {
    const oldest = Date.now() - Number(f.max_age_days) * DAY;
    if (!home.posted_at || new Date(home.posted_at).getTime() < oldest) return false;
  }
  if (f.q || f.feature.length) {
    const { text, offers } = textOf(home);
    const has = f.feature.length ? offers() : "";
    if (!f.feature.every((name) => (name === "rent control" ? rentControlled(home) : Object.hasOwn(FEATURES, name) && FEATURES[name].test(has)))) return false;
    // Punctuation separates words, as in "Mission, laundry"
    const words = plain(f.q).split(/[^\p{L}\p{N}$#./-]+/u).map((word) => word.replace(/^[./-]+|[./-]+$/g, "")).filter(Boolean);
    const found = (word: string) => text.includes(word) || (NICKNAMES[word] && home.neighborhood === NICKNAMES[word]);
    if (!words.every(found)) return false;
  }
  return true;
}

export function search(homes: Listing[], asked: Filters, places: Place[] = [], transit: Transit | null = null): Listing[] {
  const filters = { ...EMPTY, ...asked }; // a tab that was open during an update lacks the filters that came later
  if (reversedRent(filters)) return []; // A building with a wide range could otherwise pass both limits.
  let found = homes
    .filter((h) => matches(h, filters))
    .map((h) =>
      places.length && h.lat !== null
        ? { ...h, trips: places.map((p) => (transit ? transit.trip(h.lat!, h.lng!, p) : flight(h.lat!, h.lng!, p))) }
        : h,
    );
  const value: Record<string, (h: Listing) => number | null> = {
    newest: (h) => (h.posted_at ? -new Date(h.posted_at).getTime() : null),
    // Likely scams and short stays come last, or they would fill the top of the list
    price: (h) => (h.scam >= LIKELY_SCAM || h.short ? null : h.price_min),
    price_desc: (h) => (h.price_min === null ? null : -h.price_min),
    // A rent under half the typical level usually indicates a room, a teaser price or a scam.
    value: (h) => (h.scam >= LIKELY_SCAM || (h.vs_median ?? 0) <= -0.5 ? null : h.vs_median),
    suspicious: (h) => -h.scam,
    distance: (h) => h.trips[0]?.miles ?? null,
    commute: (h) => h.trips[0]?.minutes ?? null,
    drop: (h) => (h.previous_price && h.price_min && h.price_min < h.previous_price ? h.price_min / h.previous_price : null),
  };
  const key = Object.hasOwn(value, filters.sort) ? value[filters.sort] : value.newest;
  // Saved and hidden homes are always all shown
  if (filters.sort === "drop" && (filters.view === "all" || filters.view === "new")) found = found.filter((h) => key(h) !== null);
  return found.sort((a, b) => (key(a) ?? Infinity) - (key(b) ?? Infinity) || (value.newest(a) ?? Infinity) - (value.newest(b) ?? Infinity) || 0);
}
