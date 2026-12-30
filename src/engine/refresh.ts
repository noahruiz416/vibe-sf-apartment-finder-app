/** The data pipeline: collect, place, track, compare, save. docs/pipeline.md explains each step. */
import { collect } from "./collect";
import { Crime } from "./crime";
import { enrich } from "./enrich";
import { type LatLng, Neighborhoods, PointGrid } from "./geo";
import { locate } from "./geocode";
import { type Client, refused } from "./http";
import { type Details, fill, historyOf, type Raw, type Row, type Trend } from "./model";
import type { Nearby } from "./nearby";
import { OpenData } from "./opendata";
import { evidence, type Marks, spread, spreadMarks } from "./search";
import { type Json, message, type Result, type Source } from "./sources/base";
import type { Storage } from "./storage";
import { check, expire, inCity, store } from "./track";
import { investigate, type Reviews } from "./trust";

const DAY = 86_400_000;
const FORGET_DAYS = 60;
/** How many removed posts are kept as training examples. */
const OUTCOMES = 500;

interface Run {
  finished_at: string;
  ok: boolean;
  found: number;
  message: string;
  /** The first of the failures in a row, if the last run failed. */
  failing_since?: string;
  /** Set if the site refused, unless it has answered since. */
  refused_at?: string;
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

/**
 * Saves twice: once when every site has answered the search, so that you see the listings, and again when the
 * listings' own pages have been read. `load` is called again each time, `inTurn`, because you may be saving things
 * in the meantime.
 */
export async function refresh(
  client: Client, storage: Storage, sources: Source[], load: () => Promise<Saved>,
  inTurn: <T>(job: () => Promise<T>) => Promise<T>, done: () => void,
): Promise<Summary> {
  const before = await load();
  const data = new OpenData(client, storage);
  const grid = (points: Promise<LatLng[]>) => points.catch(() => []).then((p) => new PointGrid(p));
  const saved = new Set(before.state.rows.filter((r) => before.marks[r.id]?.status === "saved").map((r) => r.id));

  // 1. Collect
  const geojson = data.neighborhoods();
  const { search, searches, follow } = collect(client, sources, geojson, { rows: before.state.rows, details: before.details, saved }, done);
  const early = before.state.rows.some((r) => r.active) ? null : showEarly(storage, sources, searches, geojson, load, inTurn);
  try {
    const [shapes, smaller, stops, reports, buildings, tenants, results] = await Promise.all([
      geojson.catch((error) => error as Error),
      data.areas().then((map) => new Neighborhoods(map, "name")).catch(() => null),
      grid(data.muniStops()),
      data.incidents().catch(() => []),
      data.buildings(),
      data.tenants(),
      search,
    ]);
    await early;
    if (results.every((r) => r instanceof Error)) {
      // If nothing answered we are offline. Change nothing, so opening the app tries again.
      if (results.filter(refused).length < results.length / 2) throw new Error("Couldn't reach any site. Check your internet connection");
      // A refusal is an answer. Remember only that, so that the next search waits its turn.
      await inTurn(async () => {
        const { state } = await load();
        const refused_at = new Date().toISOString();
        const runs = { ...state.runs };
        results.forEach((error, i) => {
          const { name } = sources[i];
          if (refused(error)) runs[name] = { ...(runs[name] ?? { finished_at: refused_at, ok: false, found: 0, message: message(error) }), refused_at };
        });
        await storage.write("state", { ...state, runs });
      });
      throw new Error("The sites refused the search, so Vibe will wait before the next one");
    }
    if (shapes instanceof Error) throw new Error("Couldn't load the city's map of neighborhoods. Try again in a few minutes");

    // 2. Place
    const geocodes = { ...before.state.geocodes };
    await locate(client, results.flatMap((r) => (r instanceof Error ? [] : r.listings)), geocodes);
    const hoods = new Neighborhoods(shapes);
    const incidents = new PointGrid(reports);
    const crime = reports.length ? new Crime(reports, hoods) : null; // unknown, not zero

    // Asked for last, so that it never keeps you from seeing the listings. A copy from last time is ready at once.
    const surroundings = data.nearby();
    const ready = await Promise.race([surroundings, new Promise<null>((done) => setTimeout(done, 300, null))]);

    /** Steps 4 and 5. Nothing else may change the files meanwhile, so call it `inTurn`. */
    const save = async ({ state, marks, reviews, details }: Saved, rows: Row[], runs: State["runs"], learned: Details, nearby: Nearby | null, now: Date) => {
      // 4. Compare
      const forget = new Date(now.getTime() - FORGET_DAYS * DAY).toISOString();
      const known = { ...details, ...learned };
      const all = rows
        .filter((r) => r.active || r.last_seen > forget || marks[r.id])
        .map((r) => ({ ...fill(r, known[r.id]) })); // a copy, because storage may still hold the original
      // If the map of smaller areas is unavailable, keep what we knew.
      if (smaller) for (const r of all) r.area = r.lat === null || r.lng === null ? null : smaller.find(r.lat, r.lng);
      const active = all.filter((r) => r.active);
      const was = new Map(all.map((r) => [r.id, r.group_id]));
      const medians = enrich(active, stops, incidents, buildings, tenants, nearby, crime);
      // Copies that are gone stay with the home they belonged to.
      const movedTo = new Map(active.map((r) => [was.get(r.id), r.group_id]));
      for (const r of all) if (!r.active) r.group_id = movedTo.get(r.group_id) ?? r.group_id;

      // 5. Save
      await storage.write("details", Object.fromEntries(all.filter((r) => known[r.id]).map((r) => [r.id, known[r.id]])));
      await storage.write("state", { rows: all, runs, geocodes: { ...state.geocodes, ...geocodes } });
      // Once for the copies a home had, and once for the ones it has now.
      const [kept, judged] = [spreadMarks(spreadMarks(marks, state.rows), all), spread(spread(reviews, state.rows), all)];
      if (kept !== marks) await storage.write("marks", kept);
      if (judged !== reviews) await storage.write("reviews", judged);
      const today: Trend = {
        day: now.toLocaleDateString("en-CA"), // 2030-01-31, in local time
        homes: new Set(active.map((r) => r.group_id)).size,
        medians: [0, 1, 2, 3].map((beds) => medians.get(`apartment ${beds}`) ?? null),
      };
      const trends = (await storage.read<Trend[]>("trends")) ?? [];
      await storage.write("trends", [...trends.filter((t) => t.day !== today.day), today]);
      return { all, active, homes: today.homes };
    };

    const first = await inTurn(async () => {
      // 3. Track
      const current = await load();
      const { state } = current;
      const now = new Date();
      const finished_at = now.toISOString();
      const rows = new Map(state.rows.map((r) => [r.id, r]));
      const runs = { ...state.runs };
      results.forEach((result: Result | Error, i) => {
        const { name } = sources[i];
        const no = (result instanceof Error ? refused(result) : result.refused) && { refused_at: finished_at };
        try {
          if (result instanceof Error) throw result;
          const found = inCity(result.listings, hoods);
          const warnings = check([...rows.values()].filter((r) => r.source === name && r.active), found);
          store(rows, name, found, result.complete, now);
          runs[name] = { finished_at, ok: found.length > 0, found: found.length, message: [...result.warnings, ...warnings].join("; "), ...no };
        } catch (error) {
          const last = runs[name];
          const failing_since = last && !last.ok ? (last.failing_since ?? last.finished_at) : finished_at;
          expire(rows, name, failing_since, now);
          runs[name] = { finished_at, ok: false, found: 0, message: message(error), failing_since, ...no };
        }
      });
      return { old: new Map(before.state.rows.map((r) => [r.id, r])), ...(await save(current, [...rows.values()], runs, {}, ready, now)) };
    });

    // The same again with what the listings' own pages said
    const [{ learned, fates, refusals }, nearby] = await Promise.all([follow, surroundings]);
    const news = !ready || [learned, fates, refusals].some((found) => Object.keys(found).length);
    const { all, active, homes } = !news ? first : await inTurn(async () => {
      const current = await load();
      const now = new Date();
      const runs = { ...current.state.runs };
      for (const [name, said] of Object.entries(refusals))
        runs[name] = { ...runs[name], message: [runs[name].message, said].filter(Boolean).join("; "), refused_at: now.toISOString() };
      const rows = current.state.rows.map((r) => (r.id in fates ? { ...r, active: false } : r));
      const result = await save(current, rows, runs, learned, nearby, now);
      await remember(storage, before, fates);
      return result;
    });

    const { old } = first;
    return {
      listings: active.length,
      homes,
      added: active.filter((r) => !old.has(r.id)).length,
      repriced: active.filter((r) => old.has(r.id) && historyOf(old.get(r.id)!).length < r.history.length).length,
      gone: all.filter((r) => !r.active && old.get(r.id)?.active).length,
      placed: active.filter((r) => r.lat !== null).length,
      opened: Object.keys(learned).length,
    };
  } finally {
    await follow; // or the next refresh would overlap these requests
  }
}

/** Between two early saves, in milliseconds. */
const EARLY = 3000;

/**
 * The first time, there is nothing to look at while the slowest site is still being read. So this saves what the other
 * sites found, without the city's records. The sites do not count as searched until the refresh itself saves them.
 */
async function showEarly(
  storage: Storage, sources: Source[], searches: Promise<Result | Error>[], geojson: Promise<Json>,
  load: () => Promise<Saved>, inTurn: <T>(job: () => Promise<T>) => Promise<T>,
) {
  try {
    const hoods = new Neighborhoods(await geojson);
    const found = new Map<string, Raw[]>();
    const waiting = new Map(searches.map((search, i) => [i, search.then((result) => {
      // Homes that still need a position may turn out to be outside the city.
      if (!(result instanceof Error)) found.set(sources[i].name, inCity(result.listings.filter((l) => l.lat !== null), hoods));
      waiting.delete(i);
    })]));
    let last = -Infinity;
    while (waiting.size > 1) {
      await Promise.race(waiting.values());
      const wait = last + EARLY - Date.now();
      if (wait > 0) await Promise.race([Promise.all(waiting.values()), new Promise((done) => setTimeout(done, wait))]);
      if (!waiting.size) return; // the refresh is about to save everything
      if (![...found.values()].some((listings) => listings.length)) continue;
      await inTurn(async () => {
        const { state } = await load();
        const rows = new Map(state.rows.map((r) => [r.id, { ...r }]));
        for (const [name, listings] of found) store(rows, name, listings, false, new Date());
        found.clear();
        const none = new PointGrid([]);
        enrich([...rows.values()], none, none, null);
        await storage.write("state", { ...state, rows: [...rows.values()] });
      });
      last = Date.now();
    }
  } catch (error) {
    console.warn("could not show listings early:", message(error)); // the refresh itself reports what is wrong
  }
}

/** Keeps the features and outcomes of removed posts, to train the scam classifier. */
async function remember(storage: Storage, { state: { rows }, reviews, outcomes }: Saved, fates: Record<string, boolean>) {
  if (!Object.keys(fates).length) return;
  const clues = investigate(rows, reviews);
  const fresh = Object.entries(fates).map(([id, fake]) => {
    const { signals } = evidence(rows, rows.find((r) => r.id === id)!.group_id, clues);
    return [id, { fake, signals }];
  });
  await storage.write("outcomes", Object.fromEntries([...Object.entries(outcomes), ...fresh].slice(-OUTCOMES)));
}
