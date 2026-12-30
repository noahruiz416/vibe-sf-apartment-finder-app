/** The interface to all data. Runs on the iPhone or in Node. Listings are collected in refresh.ts. */
import { type AgentInput, Agents, type Message } from "./agents";
import { taken } from "./collect";
import { Client } from "./http";
import { type Details, fill, type Filters, type Listing, listing, type Meta, type Place, type Post, type Row, type Status, type Trend } from "./model";
import { OpenData } from "./opendata";
import { oneAtATime } from "./queue";
import { type Amenity, amenities, places as bundledPlaces } from "./amenities";
import { transit } from "./commute";
import { Crime, type CrimeMap } from "./crime";
import { type LatLng, Neighborhoods } from "./geo";
import { findPlace } from "./geocode";
import { refresh, type Saved, type State } from "./refresh";
import { evidence, type Marks, search, toHomes } from "./search";
import { SOURCES } from "./sources";
import { emptyResult, message, type Source } from "./sources/base";
import { deviceStorage, type Storage } from "./storage";
import { investigate, type Report, report, type Reviews } from "./trust";

const REFRESH_AFTER = 6 * 3_600_000;
const MIN_GAP = 5 * 60_000;

const NO_STATE: State = { rows: [], runs: {}, geocodes: {} };
const NO_MARKS: Marks = {};
const NO_REVIEWS: Reviews = {};
const NO_DETAILS: Details = {};

/** What the interface may call. The server exposes exactly these. */
export const METHODS = [
  "getListings", "getListing", "getMeta", "startRefresh", "refreshIfOld", "lookCloser", "getAmenities", "getCrimeMap", "findPlace", "setMark", "review", "getReport", "addPost", "removePost", "getTrends",
  "getAgents", "putAgent", "deleteAgent", "askAgent",
] as const;
export type Api = Pick<Engine, (typeof METHODS)[number]>;

const ADDED = { name: "added", label: "Added by you" };

/** The two maps have different borders, so an area belongs to the neighborhood where most of its listings are. */
function groupAreas(rows: Row[]): Meta["areas"] {
  const counts = new Map<string, Map<string, number>>();
  for (const { area, neighborhood } of rows) {
    if (!area || !neighborhood) continue;
    const seen = counts.get(area) ?? new Map<string, number>();
    counts.set(area, seen.set(neighborhood, (seen.get(neighborhood) ?? 0) + 1));
  }
  const groups = new Map<string, string[]>();
  for (const [area, seen] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
    const [[neighborhood]] = [...seen].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    groups.set(neighborhood, [...(groups.get(neighborhood) ?? []), area]);
  }
  return [...groups].map(([neighborhood, names]) => ({ neighborhood, names })).sort((a, b) => a.neighborhood.localeCompare(b.neighborhood));
}

export class Engine {
  private agents: Agents;
  /** One for everything, because the pause between requests to a site only holds within a client. */
  private client: Client;
  private view: (Saved & { homes: Listing[]; /** The saved object that `state` was made from. */ from: State }) | null = null;
  private running: Promise<void> | null = null;
  private checked = 0;
  private tested: { reviews: Reviews; outcomes: Reviews; report: Report } | null = null;
  private crime: { reports: LatLng[]; map: CrimeMap } | null = null;
  private problem: string | null = null;
  private inTurn = oneAtATime();
  private adding = oneAtATime();

  constructor(
    private storage: Storage = deviceStorage,
    private sources: Source[] = SOURCES,
    makeClient: () => Client = () => new Client(),
    private afterRefresh = async () => {},
  ) {
    this.agents = new Agents(storage);
    this.client = makeClient();
  }

  /** Runs a job while no listings, marks or reviews are being saved. */
  betweenSaves = <T>(job: () => Promise<T>) => this.inTurn(job);

  /** Reads through storage every time, because a scheduled job may have written new listings. */
  private async load() {
    const state = (await this.storage.read<State>("state")) ?? NO_STATE;
    const marks = (await this.storage.read<Marks>("marks")) ?? NO_MARKS;
    const reviews = (await this.storage.read<Reviews>("reviews")) ?? NO_REVIEWS;
    const details = (await this.storage.read<Details>("details")) ?? NO_DETAILS;
    const outcomes = (await this.storage.read<Reviews>("outcomes")) ?? NO_REVIEWS;
    const { view } = this;
    if (view?.from !== state || view.marks !== marks || view.reviews !== reviews || view.outcomes !== outcomes || view.details !== details) {
      const same = view?.from === state && view.details === details;
      const filled = same ? view.state : { ...state, rows: state.rows.map((r) => fill(r, details[r.id])) };
      this.view = { from: state, state: filled, marks, reviews, outcomes, details, homes: toHomes(filled.rows, marks, reviews, outcomes) };
    }
    const last_refresh = this.sources.map((s) => (state.runs[s.name]?.ok ? state.runs[s.name].finished_at : "")).sort().at(-1) || null;
    // When most sites failed, you may try again immediately.
    const failed = this.sources.filter((s) => state.runs[s.name]?.ok === false).length;
    const age = last_refresh && failed <= this.sources.length / 2 ? Date.now() - Date.parse(last_refresh) : Infinity;
    return { ...this.view!, last_refresh, age };
  }

  async getListings(filters: Filters, places: Place[] | null = null) {
    const [{ homes }, timetable] = await Promise.all([this.load(), places?.length ? transit().catch(() => null) : null]);
    return search(homes, filters, places ?? [], timetable);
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
      problem: this.problem,
      neighborhoods: [...hoods].sort(),
      areas: groupAreas(active),
      sources: [...this.sources, ...(state.rows.some((r) => r.source === ADDED.name) ? [ADDED] : [])].map(({ name, label }) => ({
        name,
        label,
        count: active.filter((r) => r.source === name).length,
        ok: state.runs[name]?.ok ?? null,
        refused: Boolean(state.runs[name]?.refused_at),
        message: state.runs[name]?.message ?? "",
      })),
    };
  }

  /** Opens the listing's own page and looks up its building, unless that has been done. */
  async lookCloser(id: string): Promise<Listing | null> {
    const { homes, details } = await this.load();
    const home = homes.find((h) => h.offers.some((o) => o.id === id));
    if (!home) return null;
    const { client } = this;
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

  /** Everything known about one home, without asking its site. */
  async getListing(id: string): Promise<Listing | null> {
    return (await this.load()).homes.find((h) => h.offers.some((o) => o.id === id)) ?? null;
  }

  /** What is around a home. Null if its position is unknown. */
  async getAmenities(id: string): Promise<Amenity[] | null> {
    const home = (await this.load()).homes.find((h) => h.offers.some((o) => o.id === id));
    return home?.lat == null ? null : amenities(await bundledPlaces(), home.lat, home.lng!);
  }

  /** Police reports across the city. Downloads them if there is no recent copy. */
  async getCrimeMap(): Promise<CrimeMap> {
    const data = new OpenData(this.client, this.storage);
    const [shapes, reports] = await Promise.all([data.neighborhoods(), data.incidents()])
      .catch(() => { throw new Error("Couldn't load the city's police reports. Try again in a few minutes"); });
    if (!reports.length) throw new Error("The city has no recent police reports to show");
    if (this.crime?.reports !== reports) this.crime = { reports, map: new Crime(reports, new Neighborhoods(shapes)).map() };
    return this.crime.map;
  }

  findPlace = (text: string) => findPlace(this.client, text);

  private learn = (more: Details) =>
    this.inTurn(async () => this.storage.write("details", { ...(await this.load()).details, ...more }));

  setMark = (id: string, status: Status, note: string) => this.inTurn(async () => {
    const { state, marks } = await this.load();
    const { changed, copies } = without(marks, state.rows, id);
    if (status || note.trim()) for (const copy of copies) changed[copy] = { status, note: note.trim() };
    await this.storage.write("marks", changed);
  });

  /** Labels a home for the scam classifier and returns it as it looks now. Null removes the label. */
  review = (id: string, fake: boolean | null): Promise<Listing> => this.inTurn(async () => {
    const { state, reviews } = await this.load();
    const { changed, copies, group } = without(reviews, state.rows, id);
    if (fake !== null) {
      const review = { fake, home: id, ...evidence(state.rows, group, investigate(state.rows, reviews)) };
      for (const copy of copies) changed[copy] = review;
    }
    await this.storage.write("reviews", changed);
    return (await this.load()).homes.find((h) => h.group_id === group)!;
  });

  async getReport() {
    const { reviews, outcomes } = await this.load();
    // Testing the model means training it many times, so do that only when something changed.
    if (this.tested?.reviews !== reviews || this.tested.outcomes !== outcomes) this.tested = { reviews, outcomes, report: report(reviews, outcomes) };
    return this.tested.report;
  }

  /** Saves a post, placing and comparing it like any other listing. Adding a link again updates it. */
  addPost = (post: Post) => this.adding(async () => {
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
    await this.setMark(added.id, "saved", homes.find((h) => h.offers.some((o) => o.id === added.id))?.mark_note ?? "");
  });

  removePost = (id: string) => this.inTurn(async () => {
    const state = (await this.storage.read<State>("state")) ?? NO_STATE;
    await this.storage.write("state", { ...state, rows: state.rows.filter((r) => r.id !== id || r.source !== ADDED.name) });
  });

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

  /** Refreshes when it is a new day, 6 hours have passed, or most sites could not be reached the last time. */
  async refreshIfOld() {
    const { state } = await this.load();
    // A refusal counts as an answer, because asking again soon would ignore it. A lost connection does not.
    const answers = this.sources.map((s) => state.runs[s.name]).filter(Boolean).map((run) => run.refused_at ?? (run.ok ? run.finished_at : ""));
    const last = answers.filter(Boolean).sort().at(-1);
    const today = last && new Date(last).toDateString() === new Date().toDateString();
    const lost = answers.filter((at) => !at).length > this.sources.length / 2;
    if (!this.running && (!today || lost || Date.now() - Date.parse(last) >= REFRESH_AFTER)) this.begin();
  }

  private begin() {
    this.start(this.sources)
      .then(() => { this.problem = null; }, (error) => { this.problem = message(error); throw error; })
      .then(this.afterRefresh)
      .catch((error) => console.error("refresh failed", error));
  }

  private start(sources: Source[]) {
    this.checked = 0;
    const run = this.refresh(sources);
    this.running = run.then(() => {}, () => {}).finally(() => {
      this.running = null;
    });
    return run;
  }

  async refresh(sources = this.sources) {
    return refresh(this.client, this.storage, sources, () => this.load(), this.inTurn, () => this.checked++);
  }
}

/** Marks and reviews belong to the home, so they are kept on every copy and changed together. */
function without<T>(all: Record<string, T>, rows: Row[], id: string) {
  const group = rows.find((r) => r.id === id)?.group_id;
  if (!group) throw new Error("No such listing");
  const copies = rows.filter((r) => r.group_id === group).map((r) => r.id);
  const changed = { ...all };
  for (const copy of copies) delete changed[copy];
  return { changed, copies, group };
}
