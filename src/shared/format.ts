import type { Listing, Trip } from "../engine/model";
import { LIKELY_SCAM } from "../engine/trust";

export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export function price(l: Listing): string {
  if (l.price_min === null) return "Price not listed";
  if (l.price_max !== null && l.price_max > l.price_min)
    return `${dollars(l.price_min)}–${dollars(l.price_max)}`;
  return dollars(l.price_min);
}

export function shortPrice(l: Listing): string {
  if (l.price_min === null) return "?";
  return `$${(l.price_min / 1000).toFixed(1).replace(/\.0$/, "")}k`;
}

export function size(l: Listing): string {
  const parts: string[] = [];
  if (l.kind === "room") parts.push("Private room");
  else if (l.beds_min === 0 && l.beds_max === 0) parts.push("Studio");
  else if (l.beds_min !== null)
    parts.push(l.beds_max !== l.beds_min ? `${l.beds_min}–${l.beds_max} bed` : `${l.beds_min} bed`);
  if (l.baths !== null) parts.push(`${l.baths}${(l.baths_max ?? 0) > l.baths ? `–${l.baths_max}` : ""} bath`);
  if (l.sqft !== null) parts.push(`${l.sqft.toLocaleString("en-US")} sq ft`);
  return parts.join(" · ");
}

/** Street and neighborhood. Some listings give a neighborhood as their address, which is not worth saying twice. */
export const place = (l: Listing) =>
  [...new Set([l.address?.split(",")[0].trim(), l.neighborhood].filter((part) => part && !/^san francisco$/i.test(part)))].join(", ");

/** The neighborhood, and the smaller area if that says more. */
export const neighborhood = (l: Listing) =>
  l.area && l.area !== l.neighborhood ? [l.neighborhood, l.area].filter(Boolean).join(" · ") : l.neighborhood;

export function ago(iso: string): string {
  const minutes = Math.max(0, (Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 60 / 24)}d ago`;
}

export function distance(meters: number): string {
  const miles = meters / 1609.344;
  return miles < 0.1 ? `${Math.round((meters * 3.281) / 10) * 10} ft` : `${miles.toFixed(1)} mi`;
}

/** "28 min, 14 then BART" */
export const route = ({ minutes, lines }: Trip) => `${minutes} min, ${lines.length ? lines.join(" then ") : "on foot"}`;

/** The range that holds the median rent of recent tenants nearby. */
export const tenantRent = ({ low, high }: NonNullable<Listing["tenants"]>) => (high === null ? `${dollars(low)} or more` : `${dollars(low)}–${dollars(high)}`);

export function comparison(l: Listing): string | null {
  if (l.vs_median === null || l.median_price === null) return null;
  const percent = Math.round(Math.abs(l.vs_median) * 100);
  const where = `typical in ${l.median_scope} (${dollars(l.median_price)})`;
  if (percent < 3) return `About ${where}`;
  return `${percent}% ${l.vs_median < 0 ? "below" : "above"} ${where}`;
}

/** Never 0% or 100%, because the model only gives an estimate. */
export const percent = (probability: number) => `${Math.min(99, Math.max(1, Math.round(probability * 100)))}%`;

/** Cheaper is good news, up to the point where it needs an explanation. */
export const goodPrice = (l: Listing) => l.vs_median !== null && l.vs_median < -0.03 && l.vs_median > -0.5 && l.scam < LIKELY_SCAM;

/** The comparison in a few words, or null when there is nothing worth saying. */
export function verdict(l: Listing): { tone: "good" | "warn" | "muted"; text: string } | null {
  if (l.scam >= LIKELY_SCAM) return { tone: "warn", text: l.review ? "You marked this a scam" : `Possible scam (${percent(l.scam)})` };
  if (l.short) return { tone: "muted", text: "Short stay" };
  if (l.vs_median === null) return null;
  const off = Math.round(Math.abs(l.vs_median) * 100);
  if (off < 3) return { tone: "muted", text: "Typical price" };
  return { tone: goodPrice(l) ? "good" : "muted", text: `${off}% ${l.vs_median < 0 ? "below" : "above"} typical` };
}

/** What happened to a home and when, across every site it was on. */
export function timeline(l: Listing, label: (offer: Listing["offers"][number]) => string) {
  const events = l.offers.flatMap((o) => [
    { at: o.first_seen, text: `Found on ${label(o)}${o.history[0]?.at === o.first_seen ? ` at ${dollars(o.history[0].price)}` : ""}` },
    ...o.history.flatMap(({ at, price }, i) => {
      if (at === o.first_seen) return [];
      const before = o.history[i - 1]?.price;
      const change = before === undefined ? "Priced at" : price < before ? "Dropped to" : "Went up to";
      return [{ at, text: `${change} ${dollars(price)} on ${label(o)}` }];
    }),
    ...(o.gone ? [{ at: o.gone, text: `Last seen on ${label(o)}` }] : []),
  ]);
  return events.sort((a, b) => a.at.localeCompare(b.at));
}
