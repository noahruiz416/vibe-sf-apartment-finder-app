/** Compares what a site shows now with what it showed before: new, changed and gone listings. */
import type { Neighborhoods } from "./geo";
import { historyOf, type Raw, type Row } from "./model";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STALE_DAYS = 5;
const ENOUGH = 20; // listings needed to tell a broken page from a quiet week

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

/**
 * When a site changes its pages, we may still find listings but misread them. If rents or sizes that used to be there
 * are mostly missing, refuse the lot, so good listings aren't overwritten with bad ones.
 */
export function check(before: Row[], found: Raw[]): string[] {
  if (before.length < ENOUGH) return [];
  for (const [field, name] of [["price_min", "rents"], ["beds_min", "bedrooms"]] as const) {
    const share = (all: Raw[]) => all.filter((l) => l[field] !== null).length / all.length;
    if (found.length && share(found) < share(before) / 2) throw new Error(`most ${name} are missing, so the site may have changed`);
  }
  return found.length < before.length / 2 ? [`found ${found.length} listings, down from ${before.length}`] : [];
}

/** A site that has failed for days tells us nothing about its listings, so stop showing the ones we can't confirm. */
export function expire(rows: Map<string, Row>, source: string, failingSince: string, now: Date) {
  const cutoff = new Date(now.getTime() - STALE_DAYS * DAY).toISOString();
  if (failingSince > cutoff) return;
  for (const row of rows.values())
    if (row.source === source && row.active && row.last_seen < cutoff) rows.set(row.id, { ...row, active: false });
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
      missing_since: null,
      missed_at: null,
      last_seen: seen,
      history: changed ? [...past, { at: seen, price: item.price_min! }] : past,
    });
  }
  // Sites sometimes leave out a few listings for no reason, so one is gone when two full searches in a row miss it.
  // Otherwise it takes days, counted from the first miss: you may not have opened Vibe for a week.
  // If the result shrank by more than half, distrust it: a broken page looks just like a wave of removals.
  const ids = new Set(found.map((f) => f.id));
  const kept = mine.filter((r) => ids.has(r.id)).length;
  const trusted = complete && kept >= mine.length / 2;
  const cutoff = new Date(now.getTime() - STALE_DAYS * DAY).toISOString();
  for (const row of mine) {
    if (ids.has(row.id)) continue;
    const missing_since = row.missing_since ?? seen;
    // Two refreshes in a row can hit the same hiccup, so leave an hour between them.
    const again = trusted && Boolean(row.missed_at) && now.getTime() - Date.parse(row.missed_at!) >= HOUR;
    rows.set(row.id, { ...row, missing_since, missed_at: row.missed_at ?? (trusted ? seen : null), active: !again && missing_since > cutoff });
  }
}
