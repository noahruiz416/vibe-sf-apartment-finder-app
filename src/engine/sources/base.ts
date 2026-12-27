import { type Client, HttpError, refused } from "../http";
import { type Input, listing, type Raw } from "../model";

export interface Result {
  listings: Raw[];
  /** True when this is everything the source has, so anything missing has been taken down. */
  complete: boolean;
  warnings: string[];
  /** True when the site refused a later page. It gets no more requests in this search. */
  refused?: boolean;
}
export interface Source {
  name: string;
  label: string;
  fetch: (client: Client) => Promise<Result>;
  /** Why a listing disappeared: true if it was flagged, false if its author took it down, null if it is still up. */
  flagged?: (client: Client, url: string) => Promise<boolean | null>;
  /** Opens one listing's own page for what the search results leave out. */
  details?: (client: Client, url: string) => Promise<Partial<Raw>>;
}
/** Third-party JSON. Parsers run inside `collect`, which catches anything unexpected. */
export type Json = any;

export const emptyResult = (): Result => ({ listings: [], complete: true, warnings: [] });
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const parseHtml = (html: string) => new DOMParser().parseFromString(html, "text/html");
export const textOf = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() || null;

/** Parse items one by one so that one invalid listing does not fail the whole source. */
export function collect<T>(result: Result, items: Iterable<T>, parse: (item: T) => Raw | Raw[] | null) {
  let failed = 0;
  for (const item of items) {
    try {
      const parsed = parse(item);
      if (parsed) result.listings.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      failed++;
    }
  }
  if (failed) {
    result.complete = false;
    result.warnings.push(`${failed} listings could not be parsed`);
  }
}

/** One listing per size. A site's single "from" price belongs to the smallest. */
export const byBedroom = (home: Omit<Input, "external_id">, id: string, beds: (number | null)[], price: number | null) =>
  beds.map((size, i) =>
    listing({
      ...home,
      external_id: size === null ? id : `${id}-${size}`,
      beds_min: size,
      price_min: i === 0 ? price : null,
      note: i > 0 && price ? `Smaller units here start at $${price.toLocaleString("en-US")}` : null,
    }),
  );

/**
 * Walk pages until one brings nothing new. If a later page fails we keep what we already
 * have and mark the result incomplete; a failure on page 1 is an error.
 */
export async function paginate(
  client: Client,
  pageUrl: (page: number) => string,
  maxPages: number,
  parsePage: (html: string) => Result,
  /** Sent as a form, for a site that needs one. */
  form?: (page: number) => string,
): Promise<Result> {
  const result = emptyResult();
  const seen = new Set<string>();
  let repeats = 0;
  for (let page = 1; page <= maxPages; page++) {
    let batch: Result;
    try {
      const options = form && { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form(page) };
      batch = parsePage((await client.request(pageUrl(page), options)).text);
    } catch (error) {
      if (page === 1) throw error;
      if (error instanceof HttpError && error.status === 404) return result; // past the last page
      result.complete = false;
      result.refused = refused(error);
      result.warnings.push(`stopped at page ${page}: ${message(error)}`);
      return result;
    }
    const before = seen.size;
    // A page can repeat a listing, for example as a featured card.
    for (const item of batch.listings) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      result.listings.push(item);
    }
    result.warnings.push(...batch.warnings);
    result.complete &&= batch.complete;
    // Past the last page, sites show nothing or repeat a page. Rentable also repeats in the middle, so check once more.
    repeats = seen.size === before ? repeats + 1 : 0;
    if (repeats === 2 || !batch.listings.length) return result;
  }
  result.complete = false;
  return result;
}

/** Read the JSON object that follows `marker` in a page. */
export function embeddedJson(html: string, marker: string): Json {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error(`page layout changed: ${marker} not found`);
  const start = html.indexOf("{", at + marker.length);
  let depth = 0;
  let quoted = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(html.slice(start, i + 1));
  }
  throw new Error(`page layout changed: ${marker} is cut off`);
}
