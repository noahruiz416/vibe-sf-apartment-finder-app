/** Transit, incidents, price comparison and duplicates. */
import type { Buildings } from "./buildings";
import { BART, meters, type PointGrid } from "./geo";
import type { Row } from "./model";

const INCIDENT_RADIUS = 400;
const MIN_SAMPLE = 8; // fewest comparable listings for a median worth showing
/** Sites that list a building with one starting price per bedroom count. */
const BUILDING_SOURCES = new Set(["apartmentlist", "avalonbay", "rentable", "rentdotcom"]);
const SUFFIXES: Record<string, string> = {
  street: "st", avenue: "ave", boulevard: "blvd", drive: "dr", place: "pl", court: "ct",
  terrace: "ter", road: "rd", lane: "ln", alley: "aly", av: "ave",
};
const SHORT = new Set(Object.values(SUFFIXES));

function locate(rows: Row[], stops: PointGrid, incidents: PointGrid) {
  const placed = rows.filter((r) => r.lat !== null);
  for (const row of placed) {
    const { lat, lng } = row as { lat: number; lng: number };
    const [name, distance] = BART.map(([n, y, x]) => [n, meters(lat, lng, y, x)] as const).reduce(
      (a, b) => (b[1] < a[1] ? b : a),
    );
    const near = stops.distances(lat, lng);
    row.bart_name = name;
    row.bart_m = Math.round(distance);
    row.muni_m = near.length ? Math.round(Math.min(...near)) : null;
    row.incidents = incidents.empty // dataset unavailable: unknown, not zero
      ? null
      : incidents.distances(lat, lng).filter((d) => d <= INCIDENT_RADIUS).length;
    row.incidents_pct = null;
  }
  if (incidents.empty) return;
  const sorted = placed.map((r) => r.incidents!).sort((a, b) => a - b);
  for (const row of placed) {
    const below = sorted.findIndex((n) => n >= row.incidents!);
    row.incidents_pct = Math.round((100 * below) / sorted.length);
  }
}

/** '1660 Sutter Street # 302, San Francisco' -> '1660 sutter st' */
export function streetKey(address: string | null): string | null {
  const match = /^\s*(\d+)[a-z]?(?:-\d*[a-z]?)?\s+([^,#]+)/i.exec(address ?? "");
  if (!match) return null;
  const words: string[] = [];
  for (const word of match[2].toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (["apt", "unit", "suite", "ste"].includes(word)) break;
    words.push(SUFFIXES[word] ?? word);
    if (words.length > 1 && SHORT.has(words.at(-1)!)) break;
  }
  return [match[1], ...words].join(" ");
}

/** RentSFNow writes "2619 Mission" for 2619 Mission St. "1200 3rd" could be a street or an avenue, so that has to be spelled out. */
function sameStreet(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return !/ \d+(st|nd|rd|th)$/.test(short) && long.startsWith(`${short} `) && SHORT.has(long.slice(short.length + 1));
}

/**
 * Landlords post the same Craigslist home again and again under new headlines. The rent already matches here.
 * The same photo settles it, and so does the same spot on the map with the same size or an unusual rent like $3,599.
 */
const reposted = (a: Row, b: Row) =>
  a.source === "craigslist" && a.sqft === b.sqft &&
  ((a.image !== null && a.image === b.image) ||
    (a.lat !== null && a.lat === b.lat && a.lng === b.lng && (a.sqft !== null || a.price_min! % 5 !== 0)));

const words = (title: string) => (title.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).join(" ");

function sameHome(a: Row, b: Row, keys: Map<Row, string | null>): boolean {
  if (a.kind !== b.kind || a.beds_min !== b.beds_min || a.beds_max !== b.beds_max) return false;
  const keyA = keys.get(a);
  const keyB = keys.get(b);
  if (keyA && keyB && !sameStreet(keyA, keyB)) return false;
  // Starting prices differ between portals because some add fees, so ignore them.
  if (a.source !== b.source && BUILDING_SOURCES.has(a.source) && BUILDING_SOURCES.has(b.source))
    return Boolean(keyA && keyB);
  if (!a.price_min || !b.price_min) return false;
  if (a.source === b.source) return a.price_min === b.price_min && (words(a.title) === words(b.title) || reposted(a, b));
  if (keyA && keyB) return Math.abs(a.price_min - b.price_min) <= 0.02 * a.price_min;
  if (a.lat === null || b.lat === null || a.price_min !== b.price_min) return false;
  // Craigslist pins are approximate, so also require the exact price.
  return meters(a.lat, a.lng!, b.lat, b.lng!) <= 60;
}

function groupDuplicates(rows: Row[]) {
  const keys = new Map(rows.map((r) => [r, streetKey(r.address)]));
  const order = (r: Row) => `${r.first_seen} ${r.id}`;
  const buckets = new Map<string, Row[][]>();
  for (const row of [...rows].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    const bucket = `${row.kind} ${row.beds_min}`;
    if (!buckets.has(bucket)) buckets.set(bucket, []);
    const groups = buckets.get(bucket)!;
    let group = groups.find((members) => {
      const matches = members.map((m) => sameHome(m, row, keys));
      // Two distinct posts on one site are two units, even if both match a third post.
      return matches.includes(true) && !members.some((m, i) => m.source === row.source && !matches[i]);
    });
    if (group) group.push(row);
    else groups.push((group = [row]));
    row.group_id = group[0].id;
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

/** Compare each rent with the median for its type and size, nearby if there are enough. Returns the medians. */
function comparePrices(rows: Row[]) {
  const prices = new Map<string, number[]>();
  const counted = new Set<string>();
  const add = (key: string, price: number) => prices.set(key, [...(prices.get(key) ?? []), price]);
  const keyOf = (row: Row) => {
    if (row.kind === "affordable" || !row.price_min) return null;
    const beds = row.beds_min === row.beds_max ? row.beds_min : null;
    return beds === null && row.kind !== "room" ? null : `${row.kind} ${beds}`;
  };
  for (const row of rows) {
    const key = keyOf(row);
    // The same home on several sites should count once.
    if (!key || counted.has(`${row.group_id} ${key}`)) continue;
    counted.add(`${row.group_id} ${key}`);
    add(key, row.price_min!);
    add(`${key} ${row.neighborhood}`, row.price_min!);
  }
  const medians = new Map([...prices].filter(([, p]) => p.length >= MIN_SAMPLE).map(([k, p]) => [k, median(p)]));
  for (const row of rows) {
    const key = keyOf(row);
    const local = row.neighborhood ? medians.get(`${key} ${row.neighborhood}`) : undefined;
    const typical = key ? (local ?? medians.get(key)) : undefined;
    row.median_price = typical ?? null;
    row.median_scope = typical === undefined ? null : local ? row.neighborhood : "San Francisco";
    row.vs_median = typical === undefined ? null : Math.round((row.price_min! / typical - 1) * 1000) / 1000;
  }
  return medians;
}

export function enrich(rows: Row[], stops: PointGrid, incidents: PointGrid, buildings: Buildings | null) {
  if (buildings) for (const row of rows) Object.assign(row, buildings.find(row.address) ?? { built: null, units: null, violations: null });
  locate(rows, stops, incidents);
  groupDuplicates(rows);
  return comparePrices(rows);
}
