/** Adds what no single listing says: transit, police reports, the building, and how the rent compares. */
import type { Buildings } from "./buildings";
import { groupDuplicates } from "./duplicates";
import { BART, meters, type PointGrid } from "./geo";
import type { Row } from "./model";
import type { Nearby } from "./nearby";
import type { Tenants } from "./tenants";
import { monthlyRent } from "./terms";

const INCIDENT_RADIUS = 400;
const MIN_SAMPLE = 8; // fewest comparable listings for a median worth showing

function describePlace(rows: Row[], stops: PointGrid, incidents: PointGrid) {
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
  const below = new Map<number, number>();
  sorted.forEach((n, i) => { if (!below.has(n)) below.set(n, i); });
  for (const row of placed) row.incidents_pct = Math.round((100 * below.get(row.incidents!)!) / sorted.length);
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
  const add = (key: string, price: number) => {
    const known = prices.get(key);
    if (known) known.push(price);
    else prices.set(key, [price]);
  };
  const rents = new Map(rows.map((row) => [row, monthlyRent(row)]));
  const keyOf = (row: Row) => {
    if (row.kind === "affordable" || !rents.get(row)) return null;
    const beds = row.beds_min === row.beds_max ? row.beds_min : null;
    return beds === null && row.kind !== "room" ? null : `${row.kind} ${beds}`;
  };
  for (const row of rows) {
    const key = keyOf(row);
    // The same home on several sites should count once.
    if (!key || counted.has(`${row.group_id} ${key}`)) continue;
    counted.add(`${row.group_id} ${key}`);
    add(key, rents.get(row)!);
    add(`${key} ${row.neighborhood}`, rents.get(row)!);
  }
  const medians = new Map([...prices].filter(([, p]) => p.length >= MIN_SAMPLE).map(([k, p]) => [k, median(p)]));
  for (const row of rows) {
    const key = keyOf(row);
    const local = row.neighborhood ? medians.get(`${key} ${row.neighborhood}`) : undefined;
    const typical = key ? (local ?? medians.get(key)) : undefined;
    row.median_price = typical ?? null;
    row.median_scope = typical === undefined ? null : local ? row.neighborhood : "San Francisco";
    row.vs_median = typical === undefined ? null : Math.round((rents.get(row)! / typical - 1) * 1000) / 1000;
  }
  return medians;
}

export function enrich(rows: Row[], stops: PointGrid, incidents: PointGrid, buildings: Buildings | null, tenants: Tenants | null = null, nearby: Nearby | null = null) {
  nearby?.describe(rows);
  if (tenants) for (const row of rows) row.tenants = tenants.near(row); // otherwise keep what we knew
  if (buildings) for (const row of rows) Object.assign(row, buildings.find(row.address) ?? { built: null, units: null, violations: null });
  describePlace(rows, stops, incidents);
  groupDuplicates(rows);
  return comparePrices(rows);
}
