/** Merges duplicates into one home, then filters and sorts. */
import { meters } from "./geo";
import { type Filters, historyOf, type Listing, type Point, type Row, type Status } from "./model";

export type Marks = Record<string, { status: Status; note: string }>;

// Which copy of a duplicated home to show: closest to the landlord first.
const PREFERENCE = [
  "dahlia", "appfolio", "avalonbay", "rentdotcom", "apartmentlist", "rentable", "roomies", "spareroom",
  "craigslist", "added", "rentcast",
];
const FILL = ["address", "sqft", "baths", "pets", "image", "description", "available", "posted_at"] as const;
const FEATURES: Record<string, RegExp> = {
  laundry:
    /in[- ]?unit (laundry|washer|w\/?d)|(laundry|washer.{0,12}dryer|w\/d) in[- ]?(the )?unit|in[- ]home (laundry|washer)/,
  parking: /\b(parking|garage|carport)\b/,
  dishwasher: /\bdish ?washer\b/,
  outdoor: /\b(balcony|patio|private deck|backyard|terrace)\b/,
  // No lookbehind: iOS before 16.4 cannot parse it. "Unfurnished" has no word break before "f".
  furnished: /(^|[^t]|[^o]t|[^n]ot) ?\bfurnished\b/,
};
const LOW_PRICE = -0.5; // asking under half the typical rent deserves a warning

function merge(members: Row[], marks: Marks, baseline: Map<string, string>): Listing {
  const rank = (r: Row) =>
    (r.active ? 0 : 100) + (r.price_min === null ? 50 : 0) + PREFERENCE.indexOf(r.source);
  members.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
  const home: Row = { ...members[0], history: historyOf(members[0]) };
  for (const other of members.slice(1))
    for (const key of FILL) if (home[key] === null) Object.assign(home, { [key]: other[key] });
  // A source's first import says nothing about age, so only later arrivals get a date.
  const first = members.map((m) => m.first_seen).sort()[0];
  const arrived = first > (baseline.get(home.source) ?? first);
  if (!home.posted_at && arrived) home.posted_at = first;
  const mark = members.map((m) => marks[m.id]).find(Boolean);
  return {
    ...home,
    active: members.some((m) => m.active),
    is_new: arrived && Date.now() - Date.parse(first) < 86_400_000,
    low_price: home.vs_median !== null && home.vs_median <= LOW_PRICE,
    miles: null,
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
    })),
  };
}

export function toHomes(rows: Row[], marks: Marks): Listing[] {
  const baseline = new Map<string, string>();
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const known = baseline.get(row.source);
    if (!known || row.first_seen < known) baseline.set(row.source, row.first_seen);
    if (!row.active && marks[row.id]?.status !== "saved") continue;
    groups.set(row.group_id, [...(groups.get(row.group_id) ?? []), row]);
  }
  return [...groups.values()].map((members) => merge(members, marks, baseline));
}

function matches(home: Listing, f: Filters): boolean {
  if (f.view === "saved" || f.view === "hidden" ? home.status !== f.view : home.status === "hidden" || !home.active)
    return false;
  if (f.view === "new" && !home.is_new) return false;
  if (f.kind.length && !f.kind.includes(home.kind)) return false;
  if (f.source.length && !home.offers.some((o) => f.source.includes(o.source))) return false;
  if (f.neighborhood.length && !f.neighborhood.includes(home.neighborhood ?? "")) return false;
  if (f.price_min && (home.price_min === null || home.price_max! < Number(f.price_min))) return false;
  if (f.price_max && (home.price_min === null || home.price_min > Number(f.price_max))) return false;
  if (f.beds.length) {
    const { beds_min: low, beds_max: high } = home;
    if (low === null || high === null) return false;
    if (!f.beds.map(Number).some((b) => (low <= b && b <= high) || (b === 4 && high >= 4))) return false;
  }
  if (f.baths_min && (home.baths ?? 0) < Number(f.baths_min)) return false;
  if (f.pets && home.pets !== true) return false;
  if (f.bart_max_m && (home.bart_m === null || home.bart_m > Number(f.bart_max_m))) return false;
  if (f.sqft_min && (home.sqft ?? 0) < Number(f.sqft_min)) return false;
  if (f.hide_low && home.low_price) return false;
  if (f.max_age_days) {
    const oldest = Date.now() - Number(f.max_age_days) * 86_400_000;
    if (!home.posted_at || new Date(home.posted_at).getTime() < oldest) return false;
  }
  if (f.q || f.feature.length) {
    const text = [home.title, home.address, home.neighborhood, home.description, ...home.amenities]
      .filter(Boolean)
      .join(", ")
      .toLowerCase();
    if (!f.feature.every((name) => FEATURES[name]?.test(text))) return false;
    if (!f.q.toLowerCase().split(/\s+/).every((word) => text.includes(word))) return false;
  }
  return true;
}

export function search(homes: Listing[], filters: Filters, near: Point | null): Listing[] {
  const found = homes
    .filter((h) => matches(h, filters))
    .map((h) =>
      near && h.lat !== null
        ? { ...h, miles: Math.round(meters(near.lat, near.lng, h.lat, h.lng!) / 160.9344) / 10 }
        : h,
    );
  const value: Record<string, (h: Listing) => number | null> = {
    newest: (h) => (h.posted_at ? -new Date(h.posted_at).getTime() : null),
    price: (h) => h.price_min,
    price_desc: (h) => (h.price_min === null ? null : -h.price_min),
    value: (h) => (h.low_price ? null : h.vs_median), // suspiciously cheap is not good value
    distance: (h) => h.miles,
    drop: (h) => (h.previous_price && h.price_min && h.price_min < h.previous_price ? h.price_min / h.previous_price : null),
  };
  const key = value[filters.sort] ?? value.newest;
  return found.sort((a, b) => (key(a) ?? Infinity) - (key(b) ?? Infinity) || 0);
}
