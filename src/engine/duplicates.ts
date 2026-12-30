/** Finds listings that are the same home, within one site and across sites. */
import { otherUnit, sameStreet, streetKey, streetStem, unitOf } from "./address";
import { meters } from "./geo";
import type { Row } from "./model";

/** Sites that list a building with one starting price per bedroom count. */
const BUILDING_SOURCES = new Set(["apartmentlist", "avalonbay", "rentable", "rentdotcom"]);

/**
 * Landlords repeatedly post the same Craigslist home under new headlines. The rent already matches here.
 * The same photo is sufficient, as is the same location on the map with the same size or an unusual rent like $3,599.
 */
const reposted = (a: Row, b: Row) =>
  a.source === "craigslist" && a.sqft === b.sqft &&
  ((a.image !== null && a.image === b.image) ||
    (a.lat !== null && a.lat === b.lat && a.lng === b.lng && (a.sqft !== null || a.price_min! % 5 !== 0)));

const words = (title: string) => (title.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).join(" ");

/** Parts of a row that are slow to work out, so each is worked out once. */
interface Read {
  row: Row;
  key: string | null;
  unit: string | undefined;
  title: string;
}
const readRow = (row: Row): Read => ({ row, key: streetKey(row.address), unit: unitOf(row.address), title: words(row.title) });

function sameHome({ row: a, key: keyA, unit: unitA, title: titleA }: Read, { row: b, key: keyB, unit: unitB, title: titleB }: Read): boolean {
  if (a.kind !== b.kind || a.beds_min !== b.beds_min || a.beds_max !== b.beds_max) return false;
  if (otherUnit(unitA, unitB)) return false;
  if (keyA && keyB && !sameStreet(keyA, keyB)) return false;
  // Starting prices differ between portals because some add fees, so ignore them.
  if (a.source !== b.source && BUILDING_SOURCES.has(a.source) && BUILDING_SOURCES.has(b.source))
    return Boolean(keyA && keyB);
  if (!a.price_min || !b.price_min) return false;
  if (a.source === b.source) return a.price_min === b.price_min && (titleA === titleB || reposted(a, b));
  if (keyA && keyB) return Math.abs(a.price_min - b.price_min) <= 0.02 * a.price_min;
  if (a.lat === null || b.lat === null || a.price_min !== b.price_min) return false;
  // Craigslist pins are approximate, so also require the exact price.
  return meters(a.lat, a.lng!, b.lat, b.lng!) <= 60;
}

/** `sameHome` is only ever true for two rows that share one of these: the street address or the exact rent. */
function clues({ row, key }: Read): string[] {
  const type = `${row.kind} ${row.beds_min}`;
  return [key && `${type} at ${streetStem(key)}`, row.price_min && `${type} for ${row.price_min}`].filter((clue): clue is string => Boolean(clue));
}

/** Gives every row for the same home the same `group_id`. */
export function groupDuplicates(rows: Row[]) {
  const order = (r: Row) => `${r.first_seen} ${r.id}`;
  const groups: Read[][] = [];
  /** The groups with each clue, by position. Comparing every row with every group takes seconds on a phone. */
  const index = new Map<string, Set<number>>();
  for (const row of [...rows].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    const read = readRow(row);
    const mine = clues(read);
    // Oldest group first
    const likely = [...new Set(mine.flatMap((clue) => [...(index.get(clue) ?? [])]))].sort((a, b) => a - b);
    let at = likely.find((i) => {
      const matches = groups[i].map((m) => sameHome(m, read));
      // Two distinct posts on one site are two units, even if both match a third post.
      return matches.includes(true) && !groups[i].some((m, j) => (m.row.source === row.source && !matches[j]) || otherUnit(m.unit, read.unit));
    });
    if (at === undefined) at = groups.push([read]) - 1;
    else groups[at].push(read);
    for (const clue of mine) {
      const known = index.get(clue);
      if (known) known.add(at);
      else index.set(clue, new Set([at]));
    }
    row.group_id = groups[at][0].row.id;
  }
}
