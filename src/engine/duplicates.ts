/** Finds listings that are the same home, within one site and across sites. */
import { differentUnits, sameStreet, streetKey } from "./address";
import { meters } from "./geo";
import type { Row } from "./model";

/** Sites that list a building with one starting price per bedroom count. */
const BUILDING_SOURCES = new Set(["apartmentlist", "avalonbay", "rentable", "rentdotcom"]);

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
  if (differentUnits(a.address, b.address)) return false;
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

/** Gives every row for the same home the same `group_id`. */
export function groupDuplicates(rows: Row[]) {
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
      return matches.includes(true) && !members.some((m, i) => (m.source === row.source && !matches[i]) || differentUnits(m.address, row.address));
    });
    if (group) group.push(row);
    else groups.push((group = [row]));
    row.group_id = group[0].id;
  }
}
