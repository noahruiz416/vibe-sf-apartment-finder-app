/**
 * What the Python server does, for the iPhone app, which has no server to talk to.
 * Mirrors vibe/pipeline.py and vibe/db.py.
 */
import type { Filters, Listing, Meta, Point, Status } from "../api";
import { Agents } from "./agents";
import { enrich } from "./enrich";
import { geocode, type LatLng, Neighborhoods, OpenData, PointGrid } from "./geo";
import { Client } from "./http";
import type { Raw, Row } from "./model";
import { type Marks, search, toHomes } from "./search";
import { SOURCES } from "./sources";
import { message, type Result, type Source } from "./sources/base";
import { deviceStorage, type Storage } from "./storage";

const DAY = 86_400_000;
const STALE_DAYS = 5;
const FORGET_DAYS = 60;
const REFRESH_AFTER = 6 * 3_600_000;
const MIN_GAP = 5 * 60_000;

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

const BLANK = {
  previous_price: null, muni_m: null, bart_m: null, bart_name: null, incidents: null,
  incidents_pct: null, median_price: null, median_scope: null, vs_median: null,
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
    const changed = old?.price_min && item.price_min && old.price_min !== item.price_min;
    rows.set(item.id, {
      ...BLANK,
      group_id: item.id,
      first_seen: seen,
      ...old,
      ...item,
      active: true,
      last_seen: seen,
      previous_price: changed ? old.price_min : (old?.previous_price ?? null),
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
  readonly agents: Agents;
  private state: State = { rows: [], runs: {}, geocodes: {} };
  private marks: Marks = {};
  private homes: Listing[] | null = null;
  private loading: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private checked = 0;
  private newHomes: number | null = null;

  constructor(
    private storage: Storage = deviceStorage,
    private makeClient: () => Client = () => new Client(),
    private sources: Source[] = SOURCES,
  ) {
    this.agents = new Agents(storage);
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      this.state = (await this.storage.read<State>("state")) ?? this.state;
      this.marks = (await this.storage.read<Marks>("marks")) ?? {};
    })();
    return this.loading;
  }

  private lastRefresh(): string | null {
    return Object.values(this.state.runs).map((r) => r.finished_at).sort().at(-1) ?? null;
  }

  private age(): number {
    const last = this.lastRefresh();
    return last ? Date.now() - new Date(last).getTime() : Infinity;
  }

  async getListings(filters: Filters, near: Point | null) {
    await this.load();
    this.homes ??= toHomes(this.state.rows, this.marks);
    const listings = search(this.homes, filters, near);
    return { total: listings.length, listings };
  }

  async getMeta(): Promise<Meta> {
    await this.load();
    const active = this.state.rows.filter((r) => r.active);
    const hoods = new Set(active.map((r) => r.neighborhood).filter((n): n is string => n !== null));
    return {
      refreshing: this.running !== null,
      checked: this.checked,
      new_homes: this.newHomes,
      last_refresh: this.lastRefresh(),
      neighborhoods: [...hoods].sort(),
      sources: this.sources.map(({ name, label }) => ({
        name,
        label,
        enabled: true,
        count: active.filter((r) => r.source === name).length,
        ok: this.state.runs[name]?.ok ?? null,
        message: this.state.runs[name]?.message ?? "",
      })),
    };
  }

  async setMark(id: string, status: Status, note: string) {
    await this.load();
    const group = this.state.rows.find((r) => r.id === id)?.group_id;
    if (!group) throw new Error("No such listing");
    // A mark belongs to the home, so clear it from every copy before setting it on one.
    for (const row of this.state.rows) if (row.group_id === group) delete this.marks[row.id];
    if (status || note.trim()) this.marks[id] = { status, note: note.trim() };
    this.homes = null;
    await this.storage.write("marks", this.marks);
  }

  async startRefresh() {
    await this.load();
    if (this.running) return;
    if (this.age() < MIN_GAP)
      throw new Error("Listings were refreshed less than 5 minutes ago, so they are up to date");
    this.begin();
  }

  /** Called when the app opens or returns to the front: refreshes once a new day, or 6 hours, has passed. */
  async refreshIfOld(): Promise<boolean> {
    await this.load();
    const last = this.lastRefresh();
    const today = last !== null && new Date(last).toDateString() === new Date().toDateString();
    if (this.running || (today && this.age() < REFRESH_AFTER)) return false;
    this.begin();
    return true;
  }

  private begin() {
    this.checked = 0;
    this.newHomes = null;
    this.running = this.refresh()
      .catch((error) => console.error("refresh failed", error))
      .finally(() => {
        this.running = null;
      });
  }

  async refresh() {
    await this.load();
    const client = this.makeClient();
    const data = new OpenData(client, this.storage);
    const grid = (points: Promise<LatLng[]>) => points.catch(() => []).then((p) => new PointGrid(p));
    const [geojson, stops, incidents, results] = await Promise.all([
      data.neighborhoods(),
      grid(data.muniStops()),
      grid(data.incidents()),
      Promise.all(
        this.sources.map((source) =>
          source
            .fetch(client)
            .catch((error): Error => (error instanceof Error ? error : new Error(message(error))))
            .finally(() => this.checked++),
        ),
      ),
    ]);
    const hoods = new Neighborhoods(geojson);
    const geocodes = { ...this.state.geocodes };
    await locate(client, results.filter((r): r is Result => !(r instanceof Error)).flatMap((r) => r.listings), geocodes);

    const now = new Date();
    const rows = new Map(this.state.rows.map((r) => [r.id, r]));
    const known = new Set(this.state.rows.map((r) => r.source));
    const runs = { ...this.state.runs };
    results.forEach((result, i) => {
      const { name } = this.sources[i];
      const finished_at = now.toISOString();
      if (result instanceof Error) {
        runs[name] = { finished_at, ok: false, found: 0, message: result.message };
        return;
      }
      const kept = inCity(result.listings, hoods);
      store(rows, name, kept, result.complete, now);
      runs[name] = { finished_at, ok: kept.length > 0, found: kept.length, message: result.warnings.join("; ") };
    });
    // If nothing answered we are offline: keep the old times so opening the app tries again.
    if (results.every((r) => r instanceof Error)) throw new Error("no source could be reached");

    const forget = new Date(now.getTime() - FORGET_DAYS * DAY).toISOString();
    const all = [...rows.values()].filter((r) => r.active || r.last_seen > forget || this.marks[r.id]);
    enrich(all.filter((r) => r.active), stops, incidents);
    const fresh = all.filter((r) => r.active && known.has(r.source) && r.first_seen === now.toISOString());
    this.newHomes = new Set(fresh.map((r) => r.group_id)).size;
    this.state = { rows: all, runs, geocodes };
    this.homes = null;
    await this.storage.write("state", this.state);
  }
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
