/** Asks every site what it has, all at once. */
import { Neighborhoods } from "./geo";
import { type Client, HttpError, refused } from "./http";
import type { Details, Raw, Row } from "./model";
import { type Json, message, type Result, type Source } from "./sources/base";
import { inCity } from "./track";

/** How long to spend opening listings on each site. The rest are opened when you look at them. */
const READ_FOR = 30_000;
/** The same for finding out why listings disappeared. */
const CHECK_FOR = 15_000;

export interface Collected {
  /** One for each source, in order. An error means the site gave us nothing. */
  results: (Result | Error)[];
  /** What the listings' own pages added. */
  learned: Details;
  /** Listings that were taken down: true if they were flagged. */
  fates: Record<string, boolean>;
}

/** What is already known, so that nothing is opened twice. */
interface Known {
  rows: Row[];
  details: Details;
  saved: Set<string>;
}

export async function collect(
  client: Client, sources: Source[], geojson: Promise<Json>, known: Known, done: () => void,
): Promise<Collected> {
  const learned: Details = {};
  const fates: Record<string, boolean> = {};
  const visit = async (source: Source): Promise<Result> => {
    const result = await source.fetch(client);
    /** After a refusal, the site is left alone and you are told why. What was found before it stays. */
    const stop = (doing: string) => (error: unknown) => {
      console.warn(`stopped ${doing}:`, message(error));
      if (!refused(error)) return;
      result.refused = true;
      result.warnings.push(`stopped ${doing}: ${message(error)}`);
    };
    if (source.flagged && !result.refused) {
      const found = new Set(result.listings.map((l) => l.id));
      const missing = known.rows.filter((r) => r.source === source.name && r.active && !found.has(r.id));
      Object.assign(fates, await ask(client, source.flagged, missing, stop("checking old listings")));
    }
    if (source.details && !result.refused) {
      const local = inCity(result.listings, new Neighborhoods(await geojson));
      Object.assign(learned, await read(client, source.details, local, known, stop("opening listings")));
    }
    return result;
  };
  const results = await Promise.all(
    sources.map((source) =>
      visit(source)
        .catch((error) => (error instanceof Error ? error : new Error(message(error))))
        .finally(done),
    ),
  );
  return { results, learned, fates };
}

/** A removed page is not requested again. Other failures may be temporary. */
export function taken(error: unknown): Partial<Row> {
  if (error instanceof HttpError && [404, 410].includes(error.status)) return {};
  throw error;
}

/** Asks a site why listings disappeared. Ones that are still up, just missing from the search, are left out. */
async function ask(client: Client, flagged: NonNullable<Source["flagged"]>, missing: Row[], stop: (error: unknown) => void) {
  const fates: Record<string, boolean> = {};
  const end = Date.now() + CHECK_FOR;
  for (const { id, url } of missing) {
    if (Date.now() > end) break;
    try {
      const fate = await flagged(client, url);
      if (fate !== null) fates[id] = fate;
    } catch (error) {
      stop(error);
      break;
    }
  }
  return fates;
}

/** Rents below this are usually per week or for a short stay, which only the full text explains. */
const UNLIKELY_RENT = 700;

/** Opens the listings nobody has opened yet: saved ones first, then those with an unlikely or suspiciously low rent, then the newest. */
async function read(client: Client, open: NonNullable<Source["details"]>, listings: Raw[], { details, saved }: Known, stop: (error: unknown) => void) {
  const learned: Details = {};
  const rents = new Map<number | null, number[]>();
  for (const l of listings) if (l.price_min) rents.set(l.beds_min, [...(rents.get(l.beds_min) ?? []), l.price_min]);
  const middle = new Map([...rents].map(([beds, all]) => [beds, all.sort((a, b) => a - b)[all.length >> 1]]));
  const urgency = (l: Raw) => (saved.has(l.id) ? 3 : l.price_min && l.price_min < UNLIKELY_RENT ? 2 : l.price_min && l.price_min < 0.6 * middle.get(l.beds_min)! ? 1 : 0);
  const waiting = listings
    .filter((l) => !(l.id in details))
    .sort((a, b) => urgency(b) - urgency(a) || (b.posted_at ?? "").localeCompare(a.posted_at ?? ""));
  const end = Date.now() + READ_FOR;
  for (const { id, url } of waiting) {
    if (Date.now() > end) break;
    try {
      learned[id] = await open(client, url).catch(taken);
    } catch (error) {
      stop(error);
      break;
    }
  }
  return learned;
}
