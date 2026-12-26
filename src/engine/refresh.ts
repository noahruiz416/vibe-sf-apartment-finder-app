/** The data pipeline: collect, place, track, compare, save. docs/pipeline.md explains each step. */
import { collect } from "./collect";
import { enrich } from "./enrich";
import { type LatLng, Neighborhoods, PointGrid } from "./geo";
import { locate } from "./geocode";
import type { Client } from "./http";
import { type Details, fill, historyOf, type Row, type Trend } from "./model";
import { OpenData } from "./opendata";
import { evidence, type Marks } from "./search";
import { message, type Result, type Source } from "./sources/base";
import type { Storage } from "./storage";
import { check, expire, inCity, store } from "./track";
import { investigate, type Reviews } from "./trust";

const DAY = 86_400_000;
const FORGET_DAYS = 60;
/** How many removed posts the fake detector remembers. */
const OUTCOMES = 500;

export interface Run {
  finished_at: string;
  ok: boolean;
  found: number;
  message: string;
  /** The first of the failures in a row, if the last run failed. */
  failing_since?: string;
}
export interface State {
  rows: Row[];
  runs: Record<string, Run>;
  geocodes: Record<string, LatLng | null>;
}

/** Everything Vibe has stored. */
export interface Saved {
  state: State;
  marks: Marks;
  reviews: Reviews;
  outcomes: Reviews;
  details: Details;
}

/** What one refresh did. */
export interface Summary {
  listings: number;
  homes: number;
  added: number;
  repriced: number;
  gone: number;
  /** Listings with coordinates, so with a neighborhood, transit and police reports. */
  placed: number;
  opened: number;
}

/** `load` is called again after collecting, because you may have saved something in the meantime. */
export async function refresh(
  client: Client, storage: Storage, sources: Source[], load: () => Promise<Saved>, done: () => void,
): Promise<Summary> {
  const before = await load();
  const data = new OpenData(client, storage);
  const grid = (points: Promise<LatLng[]>) => points.catch(() => []).then((p) => new PointGrid(p));
  const saved = new Set(before.state.rows.filter((r) => before.marks[r.id]?.status === "saved").map((r) => r.id));

  // 1. Collect
  const geojson = data.neighborhoods();
  const [shapes, stops, incidents, buildings, { results, learned, fates }] = await Promise.all([
    geojson,
    grid(data.muniStops()),
    grid(data.incidents()),
    data.buildings(),
    collect(client, sources, geojson, { rows: before.state.rows, details: before.details, saved }, done),
  ]);
  // If nothing answered we are offline. Change nothing, so opening the app tries again.
  if (results.every((r) => r instanceof Error)) throw new Error("no source could be reached");

  // 2. Place
  const { state, marks, details } = await load();
  const geocodes = { ...state.geocodes };
  await locate(client, results.flatMap((r) => (r instanceof Error ? [] : r.listings)), geocodes);
  const hoods = new Neighborhoods(shapes);

  // 3. Track
  const now = new Date();
  const finished_at = now.toISOString();
  const rows = new Map(state.rows.map((r) => [r.id, r]));
  const runs = { ...state.runs };
  results.forEach((result: Result | Error, i) => {
    const { name } = sources[i];
    try {
      if (result instanceof Error) throw result;
      const found = inCity(result.listings, hoods);
      const warnings = check([...rows.values()].filter((r) => r.source === name && r.active), found);
      store(rows, name, found, result.complete, now);
      runs[name] = { finished_at, ok: found.length > 0, found: found.length, message: [...result.warnings, ...warnings].join("; ") };
    } catch (error) {
      const last = runs[name];
      const failing_since = last && !last.ok ? (last.failing_since ?? last.finished_at) : finished_at;
      expire(rows, name, failing_since, now);
      runs[name] = { finished_at, ok: false, found: 0, message: message(error), failing_since };
    }
  });
  for (const id of Object.keys(fates)) rows.set(id, { ...rows.get(id)!, active: false });

  // 4. Compare
  const forget = new Date(now.getTime() - FORGET_DAYS * DAY).toISOString();
  const known = { ...details, ...learned };
  const all = [...rows.values()]
    .filter((r) => r.active || r.last_seen > forget || marks[r.id])
    .map((r) => fill(r, known[r.id]));
  const active = all.filter((r) => r.active);
  const medians = enrich(active, stops, incidents, buildings);

  // 5. Save
  await storage.write("details", Object.fromEntries(all.filter((r) => known[r.id]).map((r) => [r.id, known[r.id]])));
  await storage.write("state", { rows: all, runs, geocodes });
  await remember(storage, before, fates);
  const today: Trend = {
    day: now.toLocaleDateString("en-CA"), // 2030-01-31, in local time
    homes: new Set(active.map((r) => r.group_id)).size,
    medians: [0, 1, 2, 3].map((beds) => medians.get(`apartment ${beds}`) ?? null),
  };
  const trends = (await storage.read<Trend[]>("trends")) ?? [];
  await storage.write("trends", [...trends.filter((t) => t.day !== today.day), today]);

  const old = new Map(state.rows.map((r) => [r.id, r]));
  return {
    listings: active.length,
    homes: today.homes,
    added: active.filter((r) => !old.has(r.id)).length,
    repriced: active.filter((r) => old.has(r.id) && historyOf(old.get(r.id)!).length < r.history.length).length,
    gone: all.filter((r) => !r.active && old.get(r.id)?.active).length,
    placed: active.filter((r) => r.lat !== null).length,
    opened: Object.keys(learned).length,
  };
}

/** Keeps what removed posts looked like, for the fake detector to learn from. */
async function remember(storage: Storage, { state: { rows }, reviews, outcomes }: Saved, fates: Record<string, boolean>) {
  if (!Object.keys(fates).length) return;
  const clues = investigate(rows, reviews);
  const fresh = Object.entries(fates).map(([id, fake]) => {
    const { signals } = evidence(rows, rows.find((r) => r.id === id)!.group_id, clues);
    return [id, { fake, signals }];
  });
  await storage.write("outcomes", Object.fromEntries([...Object.entries(outcomes), ...fresh].slice(-OUTCOMES)));
}
