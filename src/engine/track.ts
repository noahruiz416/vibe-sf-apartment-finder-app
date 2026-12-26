/** Compares what a site shows now with what it showed before: new, changed and gone listings. */
import type { Neighborhoods } from "./geo";
import { historyOf, type Raw, type Row } from "./model";

const DAY = 86_400_000;
const STALE_DAYS = 5;

const BLANK = {
  muni_m: null, bart_m: null, bart_name: null, incidents: null,
  incidents_pct: null, built: null, units: null, violations: null, median_price: null, median_scope: null, vs_median: null,
};

/** Keep San Francisco listings and give them all the city's neighborhood names. */
export function inCity(listings: Raw[], hoods: Neighborhoods): Raw[] {
  return listings.flatMap((item): Raw[] => {
    if (item.lat === null || item.lng === null) {
      if (!/san francisco/i.test(item.address ?? "")) return [];
      return [{ ...item, lat: null, lng: null, neighborhood: hoods.named(item.neighborhood) }];
    }
    const neighborhood = hoods.find(item.lat, item.lng);
    return neighborhood ? [{ ...item, neighborhood }] : [];
  });
}

/** Merge a source's latest listings into what we already have. */
export function store(rows: Map<string, Row>, source: string, found: Raw[], complete: boolean, now: Date) {
  const seen = now.toISOString();
  const mine = [...rows.values()].filter((r) => r.source === source && r.active);
  for (const item of found) {
    const old = rows.get(item.id);
    const past = old ? historyOf(old) : [];
    const changed = item.price_min !== null && item.price_min !== past.at(-1)?.price;
    rows.set(item.id, {
      ...BLANK,
      group_id: item.id,
      first_seen: seen,
      ...old,
      ...item,
      active: true,
      last_seen: seen,
      history: changed ? [...past, { at: seen, price: item.price_min! }] : past,
    });
  }
  // A complete fetch that skipped a listing means it was taken down. If the result shrank by
  // more than half, distrust it: a broken parser looks just like a wave of removals.
  const ids = new Set(found.map((f) => f.id));
  const kept = mine.filter((r) => ids.has(r.id)).length;
  const trusted = complete && kept >= mine.length / 2;
  const cutoff = new Date(now.getTime() - STALE_DAYS * DAY).toISOString();
  for (const row of mine)
    if (!ids.has(row.id) && (trusted || row.last_seen < cutoff)) rows.set(row.id, { ...row, active: false });
}
