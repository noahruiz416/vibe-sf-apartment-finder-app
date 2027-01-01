/** The data types shared by all modules. */
export type Kind = "apartment" | "room" | "sublet" | "affordable";
export type Status = "saved" | "hidden" | null;
export type Point = { lat: number; lng: number };

/** What a source returns. */
export interface Raw {
  id: string;
  source: string;
  url: string;
  title: string;
  kind: Kind;
  price_min: number | null;
  price_max: number | null;
  beds_min: number | null;
  beds_max: number | null;
  baths: number | null;
  /** The most baths, when a building offers several floor plans. */
  baths_max?: number | null;
  sqft: number | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  neighborhood: string | null;
  image: string | null;
  posted_at: string | null;
  available: string | null;
  pets: boolean | null;
  amenities: string[];
  description: string | null;
  note: string | null;
}

/** A stored listing: what the source said, plus history and enrichment. */
export interface Row extends Raw {
  first_seen: string;
  last_seen: string;
  active: boolean;
  /** When it was first missing from any search, and from a full one. Null once it is back. */
  missing_since?: string | null;
  missed_at?: string | null;
  /** Every price this post has had, oldest first. */
  history: { at: string; price: number }[];
  group_id: string;
  /** The smaller area within the neighborhood, such as Lower Nob Hill. Listings without a position have none. */
  area?: string | null;
  muni_m: number | null;
  bart_m: number | null;
  bart_name: string | null;
  incidents: number | null;
  incidents_pct: number | null;
  /** The building's year, number of homes and open housing violations, when the city has it. */
  built: number | null;
  units: number | null;
  violations: number | null;
  /** What recent tenants nearby pay for the same number of bedrooms: the range that holds the median. */
  tenants?: { low: number; high: number | null; homes: number } | null;
  /** Eviction notices on the block in three years, and how many were for an owner moving in or leaving the rental business. */
  evictions?: { notices: number; no_fault: number } | null;
  /** Places within 400 m with a noise complaint in the last year. */
  noise?: number | null;
  noise_pct?: number | null;
  /** Unfinished new buildings, demolitions and large alterations within 100 m. */
  projects?: number | null;
  median_price: number | null;
  median_scope: string | null;
  vs_median: number | null;
}

/** What we learned later, by listing. It only fills gaps, so the site's own search results always win. */
export type Details = Record<string, Partial<Row>>;
export function fill(row: Row, more: Partial<Row> | undefined): Row {
  if (!more) return row;
  const empty = (value: unknown) => value === null || value === undefined || (Array.isArray(value) && !value.length);
  return { ...row, ...Object.fromEntries(Object.entries(more).filter(([key]) => empty(row[key as keyof Row]))) };
}

/** Listings stored before prices were tracked have no history, so start one from what we know. */
export const historyOf = (row: Partial<Row>): Row["history"] =>
  row.history ?? (row.price_min ? [{ at: row.first_seen!, price: row.price_min }] : []);

/** Somewhere you go often, such as work. The first one decides the order when you sort by it. */
export interface Place {
  name: string;
  lat: number;
  lng: number;
}

/** From a home to one of your places. */
export interface Trip {
  to: string;
  miles: number;
  /** By transit on a weekday morning, or on foot if there are no lines. Null if neither gets you there. */
  minutes: number | null;
  lines: string[];
}

/** A home on screen: one or more rows that turned out to be the same place. */
export interface Listing extends Row {
  previous_price: number | null;
  /** Appeared in the last 24 hours. */
  is_new: boolean;
  /** The estimated probability that it is a scam. 0 or 1 once you have reviewed it. */
  scam: number;
  reasons: { text: string; bad: boolean }[];
  review: "legitimate" | "scam" | null;
  /** Offered for less than four weeks, so its price is not a monthly rent. */
  short: boolean;
  /** One for each of your places, in their order. Empty if the home has no position. */
  trips: Trip[];
  status: Status;
  mark_note: string;
  offers: (Pick<Row, "id" | "source" | "url" | "history" | "first_seen"> & { price: number | null; gone: string | null; /** This page has a sign of a scam, even if the home is real. */ risky?: boolean })[];
}

/** Typical rent on one day for a studio, 1, 2 and 3 bedrooms. */
export interface Trend {
  day: string;
  homes: number;
  medians: (number | null)[];
}

/** A post you add yourself, from a site Vibe cannot read. */
export interface Post {
  url: string;
  title: string;
  kind: Kind;
  price: number | null;
  beds: number | null;
  /** An address or a neighborhood. */
  place: string;
  text: string;
}

export interface Meta {
  refreshing: boolean;
  checked: number;
  new_homes: number;
  last_refresh: string | null;
  /** Why the last refresh failed altogether, if it did. */
  problem: string | null;
  neighborhoods: string[];
  /** The smaller areas that have listings, under the neighborhood where most of those listings are. */
  areas: { neighborhood: string; names: string[] }[];
  sources: { name: string; label: string; count: number; ok: boolean | null; /** It refused during the last search, though it may have listed homes first. */ refused: boolean; message: string }[];
}

export const EMPTY = {
  q: "",
  kind: [] as string[],
  neighborhood: [] as string[],
  area: [] as string[],
  /** Places to leave out. They win over the two above. */
  not_neighborhood: [] as string[],
  not_area: [] as string[],
  source: [] as string[],
  /** Leaves out homes that no other site has. */
  not_source: [] as string[],
  beds: [] as string[],
  price_min: "",
  price_max: "",
  baths_min: "",
  bart_max_m: "",
  /** The lowest level in safety.ts. */
  safety_min: "",
  sqft_min: "",
  max_age_days: "",
  feature: [] as string[],
  hide_fake: false,       // hides likely scams; saved searches use this name
  pets: false,
  view: "all" as "all" | "new" | "saved" | "hidden",
  sort: "newest",
};
export type Filters = typeof EMPTY;

export function reversedRent({ price_min, price_max }: Filters) {
  return !!price_min && !!price_max && Number(price_min) > Number(price_max);
}

export type Input = Partial<Omit<Raw, "id">> & { source: string; external_id: string; url: string; title: string };

const isHttp = (url: string | null | undefined) => /^https?:\/\//.test(url ?? "");

export function clean(text: string | null | undefined, limit: number): string | null {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`;
}

const SIZES = ["one", "two", "three", "four", "five", "six"];
/** Bedrooms in a headline, such as "2br/1ba", "Two bedroom" or "studio". Half bedrooms round down. */
export function bedsIn(text: string): number | null {
  const found = /(?:^|[^\d.])(\d)(?:\.\d)? ?-? ?(?:bed|bd|br\b|br\/|b\d?b)/i.exec(text) ?? /\b(one|two|three|four|five|six)[ -]?(?:bed|bd|br)/i.exec(text);
  if (found) return SIZES.includes(found[1].toLowerCase()) ? SIZES.indexOf(found[1].toLowerCase()) + 1 : Number(found[1]);
  return /\bstudio\b/i.test(text) ? 0 : null;
}

/** Baths in a headline, such as "2br/1.5ba" or "2 baths". */
export function bathsIn(text: string): number | null {
  const found = /(?:^|[^\d.])(\d(?:\.5)?) ?-? ?(?:ba|baths?|bathrooms?)\b/i.exec(text) ?? /\d ?br?(\d(?:\.5)?) ?ba?\b/i.exec(text);
  return Number(found?.[1]) || null;
}

/** Parse 2500, "$2,500" or "$2,500 - $3,000" (first number). */
export function toInt(value: unknown): number | null {
  if (typeof value === "number") return Math.trunc(value);
  const match = /\d[\d,]*/.exec(typeof value === "string" ? value : "");
  return match ? Number(match[0].replaceAll(",", "")) : null;
}

export function listing({ external_id, ...input }: Input): Raw {
  // Links and images come from third parties and end up in href/src.
  if (!isHttp(input.url)) throw new Error(`unsafe url ${input.url}`);
  let price_min = input.price_min ?? null;
  let price_max = input.price_max ?? price_min;
  if (price_min !== null && price_min < 200) price_min = price_max = null; // "$1" placeholders
  const beds_min = input.beds_min ?? null;
  return {
    source: input.source,
    id: `${input.source}:${external_id}`,
    url: input.url,
    title: clean(input.title, 160) ?? "Untitled listing",
    kind: input.kind ?? "apartment",
    price_min,
    price_max,
    beds_min,
    beds_max: input.beds_max ?? beds_min,
    baths: input.baths ?? null,
    baths_max: input.baths_max ?? input.baths ?? null,
    sqft: input.sqft ?? null,
    address: input.address ?? null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    neighborhood: input.neighborhood ?? null,
    image: isHttp(input.image) ? input.image! : null,
    posted_at: input.posted_at ?? null,
    available: input.available ?? null,
    pets: input.pets ?? null,
    amenities: input.amenities ?? [],
    description: clean(input.description, 600),
    note: input.note ?? null,
  };
}
