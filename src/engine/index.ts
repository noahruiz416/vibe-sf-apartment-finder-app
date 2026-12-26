/** Collects listings, stores them and answers questions about them. Runs on the iPhone or in Node. */
import type { AgentInput, Message } from "../agents";
import { Agents } from "./agents";
import { enrich } from "./enrich";
import { geocode, type LatLng, Neighborhoods, OpenData, PointGrid } from "./geo";
import { Client, HttpError } from "./http";
import { type Details, fill, type Filters, historyOf, type Listing, listing, type Meta, type Point, type Post, type Raw, type Row, type Status, type Trend } from "./model";
import { evidence, type Marks, search, toHomes } from "./search";
import { SOURCES } from "./sources";
import { emptyResult, message, type Result, type Source } from "./sources/base";
import { deviceStorage, type Storage } from "./storage";
import { investigate, report, type Reviews } from "./trust";

const DAY = 86_400_000;
const STALE_DAYS = 5;
const FORGET_DAYS = 60;
const REFRESH_AFTER = 6 * 3_600_000;
const MIN_GAP = 5 * 60_000;
/** How long a refresh spends opening listings on each site. The rest are opened when you look at them. */
const READ_FOR = 30_000;
/** The same for finding out why listings disappeared, and how many answers to learn from. */
const CHECK_FOR = 15_000;
const OUTCOMES = 500;

interface Run {
  finished_at: string;
  ok: boolean;
  found: number;
  message: string;
}
interface State {
  rows: Row[];
  runs: Record<string, Run>;
  geocodes: Record<string, LatLng | null>;
}

const NO_STATE: State = { rows: [], runs: {}, geocodes: {} };
const NO_MARKS: Marks = {};
const NO_REVIEWS: Reviews = {};
const NO_DETAILS: Details = {};

/** What the interface may call. The server exposes exactly these. */
export const METHODS = [
  "getListings", "getMeta", "startRefresh", "refreshIfOld", "lookCloser", "setMark", "review", "getReport", "addPost", "getTrends",
  "getAgents", "putAgent", "deleteAgent", "askAgent",
] as const;
export type Api = Pick<Engine, (typeof METHODS)[number]>;

const ADDED = { name: "added", label: "Added by you" };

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

export class Engine {
  private agents: Agents;
  private view: { state: State; marks: Marks; reviews: Reviews; outcomes: Reviews; details: Details; homes: Listing[] } | null = null;
  private running: Promise<void> | null = null;
  private checked = 0;

  constructor(
    private storage: Storage = deviceStorage,
    private sources: Source[] = SOURCES,
    private makeClient: () => Client = () => new Client(),
    private afterRefresh = async () => {},
  ) {
    this.agents = new Agents(storage);
  }

  /** Reads through storage every time, because a scheduled job may have written new listings. */
  private async load() {
    const state = (await this.storage.read<State>("state")) ?? NO_STATE;
    const marks = (await this.storage.read<Marks>("marks")) ?? NO_MARKS;
    const reviews = (await this.storage.read<Reviews>("reviews")) ?? NO_REVIEWS;
    const details = (await this.storage.read<Details>("details")) ?? NO_DETAILS;
    const outcomes = (await this.storage.read<Reviews>("outcomes")) ?? NO_REVIEWS;
    const { view } = this;
    if (view?.state !== state || view.marks !== marks || view.reviews !== reviews || view.outcomes !== outcomes || view.details !== details) {
      const rows = state.rows.map((r) => fill(r, details[r.id]));
      this.view = { state: { ...state, rows }, marks, reviews, outcomes, details, homes: toHomes(rows, marks, reviews, outcomes) };
    }
    const last_refresh = this.sources.map((s) => state.runs[s.name]?.finished_at ?? "").sort().at(-1) || null;
    return { ...this.view!, last_refresh, age: last_refresh ? Date.now() - Date.parse(last_refresh) : Infinity };
  }

  async getListings(filters: Filters, near: Point | null) {
    return search((await this.load()).homes, filters, near);
  }

  async getMeta(): Promise<Meta> {
    const { state, homes, last_refresh } = await this.load();
    const active = state.rows.filter((r) => r.active);
    const hoods = new Set(active.map((r) => r.neighborhood).filter((n): n is string => n !== null));
    return {
      refreshing: this.running !== null,
      checked: this.checked,
      new_homes: homes.filter((h) => h.is_new && h.active && h.status !== "hidden").length,
      last_refresh,
      neighborhoods: [...hoods].sort(),
      sources: [...this.sources, ...(state.rows.some((r) => r.source === ADDED.name) ? [ADDED] : [])].map(({ name, label }) => ({
        name,
        label,
        count: active.filter((r) => r.source === name).length,
        ok: state.runs[name]?.ok ?? null,
        message: state.runs[name]?.message ?? "",
      })),
    };
  }

  /** Opens the listing's own page and looks up its building, unless that's been done. */
  async lookCloser(id: string): Promise<Listing | null> {
    const { homes, details } = await this.load();
    const home = homes.find((h) => h.offers.some((o) => o.id === id));
    if (!home) return null;
    const client = this.makeClient();
    const learned: Details = {};
    for (const offer of home.offers) {
      const source = this.sources.find((s) => s.name === offer.source);
      if (source?.details && !offer.gone && !(offer.id in details))
        learned[offer.id] = await source.details(client, offer.url).catch(taken);
    }
    if (!Object.keys(learned).length) return home;
    const address = home.address ?? Object.values(learned).find((d) => d.address)?.address ?? null;
    Object.assign(Object.values(learned)[0], (await new OpenData(client, this.storage).buildings())?.find(address));
    await this.learn(learned);
    return (await this.load()).homes.find((h) => h.offers.some((o) => o.id === id)) ?? null;
  }

  private async learn(more: Details) {
    await this.storage.write("details", { ...(await this.load()).details, ...more });
  }

  async setMark(id: string, status: Status, note: string) {
    const { state, marks } = await this.load();
    const { rest: changed } = without(marks, state.rows, id);
    if (status || note.trim()) changed[id] = { status, note: note.trim() };
    await this.storage.write("marks", changed);
  }

  /** Teaches the fake detector and returns the home as it looks now. Null takes the review back. */
  async review(id: string, fake: boolean | null): Promise<Listing> {
    const { state, reviews } = await this.load();
    const { rest: changed, group } = without(reviews, state.rows, id);
    if (fake !== null) changed[id] = { fake, ...evidence(state.rows, group, investigate(state.rows, reviews)) };
    await this.storage.write("reviews", changed);
    return (await this.load()).homes.find((h) => h.group_id === group)!;
  }

  async getReport() {
    const { reviews, outcomes } = await this.load();
    return report(reviews, outcomes);
  }

  /** Saves a post, placing and comparing it like any other listing. Adding a link again updates it. */
  async addPost(post: Post) {
    const link = new URL(post.url);
    // Drop tracking, but keep the rest: some Facebook links hold the post's ID there.
    for (const name of [...link.searchParams.keys()])
      if (/^(utm_|ref|share|fbclid|mibextid|rdid|__)/.test(name)) link.searchParams.delete(name);
    const id = link.hostname.replace(/^(www|m)\./, "") + link.pathname.replace(/\/$/, "") + link.search;
    const place = post.place.trim();
    const added = listing({
      source: ADDED.name,
      external_id: id,
      url: post.url,
      title: post.title,
      kind: post.kind,
      price_min: post.price,
      beds_min: post.kind === "room" ? null : post.beds,
      address: /san francisco/i.test(place) ? place : [place, "San Francisco, CA"].filter(Boolean).join(", "),
      neighborhood: place,
      description: post.text,
      posted_at: new Date().toISOString(),
    });
    await this.running;
    const { state } = await this.load();
    const others = state.rows.filter((r) => r.source === ADDED.name && r.id !== added.id);
    await this.start([{ ...ADDED, fetch: async () => ({ ...emptyResult(), listings: [...others, added] }) }]);
    const { homes } = await this.load();
    if (!homes.some((h) => h.offers.some((o) => o.id === added.id))) throw new Error("That address isn't in San Francisco");
    await this.setMark(added.id, "saved", "");
  }

  getTrends = async () => (await this.storage.read<Trend[]>("trends")) ?? [];

  getAgents = () => this.agents.list();
  putAgent = (id: string, agent: AgentInput) => this.agents.put(id, agent);
  deleteAgent = (id: string) => this.agents.remove(id);
  askAgent = (id: string, messages: Message[]) => this.agents.chat(id, messages);

  async startRefresh() {
    if (this.running) return;
    if ((await this.load()).age < MIN_GAP)
      throw new Error("Listings were refreshed less than 5 minutes ago, so they are up to date");
    this.begin();
  }

  /** Refreshes when it's a new day or 6 hours have passed. */
  async refreshIfOld() {
    const { last_refresh, age } = await this.load();
    const today = last_refresh && new Date(last_refresh).toDateString() === new Date().toDateString();
    if (!this.running && (!today || age >= REFRESH_AFTER)) this.begin();
  }

  private begin() {
    this.start(this.sources).then(this.afterRefresh).catch((error) => console.error("refresh failed", error));
  }

  private start(sources: Source[]): Promise<void> {
    this.checked = 0;
    const run = this.refresh(sources);
    this.running = run.catch(() => {}).finally(() => {
      this.running = null;
    });
    return run;
  }

  async refresh(sources = this.sources) {
    const client = this.makeClient();
    const data = new OpenData(client, this.storage);
    const grid = (points: Promise<LatLng[]>) => points.catch(() => []).then((p) => new PointGrid(p));
    const { state: before, marks: kept, details, reviews, outcomes } = await this.load();
    const wanted = new Set(before.rows.filter((r) => kept[r.id]?.status === "saved").map((r) => r.id));
    const learned: Details = {};
    const fates: Record<string, boolean> = {};
    const geojson = data.neighborhoods();
    const [shapes, stops, incidents, buildings, results] = await Promise.all([
      geojson,
      grid(data.muniStops()),
      grid(data.incidents()),
      data.buildings(),
      Promise.all(
        sources.map((source) =>
          source
            .fetch(client)
            .then(async (result) => {
              if (source.flagged) {
                const found = new Set(result.listings.map((l) => l.id));
                const missing = before.rows.filter((r) => r.source === source.name && r.active && !found.has(r.id));
                Object.assign(fates, await ask(client, source.flagged, missing));
              }
              if (source.details) Object.assign(learned, await read(client, source.details, inCity(result.listings, new Neighborhoods(await geojson)), details, wanted));
              return result;
            })
            .catch((error): Error => (error instanceof Error ? error : new Error(message(error))))
            .finally(() => this.checked++),
        ),
      ),
    ]);
    const hoods = new Neighborhoods(shapes);
    const { state, marks } = await this.load();
    const geocodes = { ...state.geocodes };
    await locate(client, results.filter((r): r is Result => !(r instanceof Error)).flatMap((r) => r.listings), geocodes);

    const now = new Date();
    const rows = new Map(state.rows.map((r) => [r.id, r]));
    const runs = { ...state.runs };
    results.forEach((result, i) => {
      const { name } = sources[i];
      const finished_at = now.toISOString();
      if (result instanceof Error) {
        runs[name] = { finished_at, ok: false, found: 0, message: result.message };
        return;
      }
      const kept = inCity(result.listings, hoods);
      store(rows, name, kept, result.complete, now);
      runs[name] = { finished_at, ok: kept.length > 0, found: kept.length, message: result.warnings.join("; ") };
    });
    for (const id of Object.keys(fates)) rows.set(id, { ...rows.get(id)!, active: false });
    // If nothing answered we are offline: keep the old times so opening the app tries again.
    if (results.every((r) => r instanceof Error)) throw new Error("no source could be reached");

    const forget = new Date(now.getTime() - FORGET_DAYS * DAY).toISOString();
    const known = { ...(await this.load()).details, ...learned };
    const all = [...rows.values()].filter((r) => r.active || r.last_seen > forget || marks[r.id]).map((r) => fill(r, known[r.id]));
    const active = all.filter((r) => r.active);
    const medians = enrich(active, stops, incidents, buildings);
    await this.storage.write("details", Object.fromEntries(all.filter((r) => known[r.id]).map((r) => [r.id, known[r.id]])));
    await this.storage.write("state", { rows: all, runs, geocodes });

    const clues = investigate(before.rows, reviews);
    const fresh = Object.entries(fates).map(([id, fake]) => {
      const { signals } = evidence(before.rows, before.rows.find((r) => r.id === id)!.group_id, clues);
      return [id, { fake, signals }];
    });
    if (fresh.length) await this.storage.write("outcomes", Object.fromEntries([...Object.entries(outcomes), ...fresh].slice(-OUTCOMES)));

    const today: Trend = {
      day: now.toLocaleDateString("en-CA"), // 2030-01-31, in local time
      homes: new Set(active.map((r) => r.group_id)).size,
      medians: [0, 1, 2, 3].map((beds) => medians.get(`apartment ${beds}`) ?? null),
    };
    await this.storage.write("trends", [...(await this.getTrends()).filter((t) => t.day !== today.day), today]);
  }
}

/** A page that's gone has nothing more to tell us. Anything else may work next time. */
function taken(error: unknown): Partial<Row> {
  if (error instanceof HttpError && [404, 410].includes(error.status)) return {};
  throw error;
}

/** Asks a site why listings disappeared. Ones that are still up, just missing from the search, are left out. */
async function ask(client: Client, flagged: NonNullable<Source["flagged"]>, missing: Row[]) {
  const fates: Record<string, boolean> = {};
  const end = Date.now() + CHECK_FOR;
  for (const { id, url } of missing) {
    if (Date.now() > end) break;
    try {
      const fate = await flagged(client, url);
      if (fate !== null) fates[id] = fate;
    } catch (error) {
      console.warn("stopped checking old listings:", message(error));
      break;
    }
  }
  return fates;
}

/** Opens the listings nobody has opened yet: saved ones first, then suspiciously cheap ones, then the newest. */
async function read(client: Client, open: NonNullable<Source["details"]>, listings: Raw[], known: Details, saved: Set<string>) {
  const learned: Details = {};
  const rents = new Map<number | null, number[]>();
  for (const l of listings) if (l.price_min) rents.set(l.beds_min, [...(rents.get(l.beds_min) ?? []), l.price_min]);
  const middle = new Map([...rents].map(([beds, all]) => [beds, all.sort((a, b) => a - b)[all.length >> 1]]));
  const urgency = (l: Raw) => (saved.has(l.id) ? 2 : l.price_min && l.price_min < 0.6 * middle.get(l.beds_min)! ? 1 : 0);
  const waiting = listings
    .filter((l) => !(l.id in known))
    .sort((a, b) => urgency(b) - urgency(a) || (b.posted_at ?? "").localeCompare(a.posted_at ?? ""));
  const end = Date.now() + READ_FOR;
  for (const { id, url } of waiting) {
    if (Date.now() > end) break;
    try {
      learned[id] = await open(client, url).catch(taken);
    } catch (error) {
      console.warn("stopped opening listings:", message(error));
      break;
    }
  }
  return learned;
}

/** Marks and reviews belong to the home, so clear them from every copy before setting one. */
function without<T>(all: Record<string, T>, rows: Row[], id: string) {
  const group = rows.find((r) => r.id === id)?.group_id;
  if (!group) throw new Error("No such listing");
  const rest = { ...all };
  for (const row of rows) if (row.group_id === group) delete rest[row.id];
  return { rest, group };
}

/** Fill in coordinates for listings that only have a street address. */
async function locate(client: Client, listings: Raw[], known: Record<string, LatLng | null>) {
  const waiting = new Map<string, Raw[]>();
  for (const item of listings) {
    if (item.lat !== null || !/^\d/.test(item.address ?? "")) continue;
    // "165 Turk St. and 249 Eddy St., San Francisco": use the first address
    const [street, ...rest] = item.address!.split(",");
    const address = [street.split(/ and |#/)[0].trim(), ...rest].join(",");
    waiting.set(address, [...(waiting.get(address) ?? []), item]);
  }
  const missing = [...waiting.keys()].filter((address) => !(address in known));
  if (missing.length) {
    try {
      Object.assign(known, Object.fromEntries(await geocode(client, missing)));
    } catch (error) {
      console.warn("geocoding failed, will retry next time", error);
    }
  }
  for (const [address, items] of waiting)
    for (const item of items) [item.lat, item.lng] = known[address] ?? [null, null];
}
