import { App as Native } from "@capacitor/app";
import { ChartLine, Heart, House, Map as MapIcon, MessageCircle, Navigation, Plus, RefreshCw, Search, Settings, Share as ShareIcon, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AddDialog } from "./AddDialog";
import { AgentPanel } from "./AgentPanel";
import type { Agent } from "./agents";
import { api, fromQuery, toQuery } from "./api";
import { Detail } from "./Detail";
import { EMPTY, type Filters, type Listing, type Meta, type Point, type Status } from "./engine/model";
import { FilterSheet } from "./Filters";
import { ago } from "./format";
import { ListingCard } from "./ListingCard";
import { MapView } from "./MapView";
import { ShareDialog } from "./ShareDialog";
import { SettingsDialog } from "./SettingsDialog";
import { Trends } from "./Trends";

const PAGE = 40;
const NOTHING = {
  all: ["No matches", "Try a higher maximum or fewer filters."],
  new: ["Nothing new", "No homes appeared in the last 24 hours."],
  saved: ["No saved homes", "Tap the heart on a home to keep it here."],
  hidden: ["Nothing hidden", "Homes you hide go here."],
};

const FILTERS_KEY = "vibe.filters";
const NEAR_KEY = "vibe.near";
/** Text sent by the bookmarklet (?add=) or the iPhone shortcut (vibe://add?text=). */
const sharedPost = new URLSearchParams(location.search).get("add");
/** A link's filters win. Otherwise pick up where you left off. */
const savedFilters = () => fromQuery(new URLSearchParams((sharedPost === null && location.search) || localStorage.getItem(FILTERS_KEY) || ""));
const savedNear = (): Point | null => JSON.parse(localStorage.getItem(NEAR_KEY) ?? "null");

type Page = "list" | "map" | "trends" | "ask";
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

export function App() {
  const [page, setPage] = useState<Page>("list");
  const [filters, setFilters] = useState(savedFilters);
  const [near, setNear] = useState(savedNear);
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [version, setVersion] = useState(0); // bump to reload the list
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null); // on the map
  const [open, setOpen] = useState<Listing | null>(null);
  const [hid, setHid] = useState<Listing | null>(null); // for undo
  const [sharing, setSharing] = useState<Listing[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(sharedPost); // the text to start from, or null when closed
  const [about, setAbout] = useState<Listing | null>(null);

  const keeping = filters.view === "saved" || filters.view === "hidden";
  const update = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const reload = () => setVersion((v) => v + 1);
  const fail = useCallback((e: Error) => setError(e.message), []);
  const loadMeta = useCallback(() => api.getMeta().then(setMeta).catch(fail), [fail]);
  const loadAgents = useCallback(() => api.getAgents().then(setAgents).catch(fail), [fail]);

  useEffect(() => {
    const query = toQuery(filters).toString();
    history.replaceState(null, "", query ? `?${query}` : location.pathname);
    localStorage.setItem(FILTERS_KEY, query);
    setShown(PAGE);
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(() => setHid(null), 6000);
    return () => clearTimeout(timer);
  }, [hid]);

  useEffect(() => localStorage.setItem(NEAR_KEY, JSON.stringify(near)), [near]);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api
        // Everything you kept shows up, whatever you are searching for now.
        .getListings(keeping ? { ...EMPTY, view: filters.view, sort: filters.sort, q: filters.q } : filters, near)
        .then((found) => {
          if (stale) return;
          setListings(found);
          setError(null);
        })
        .catch((e) => stale || fail(e));
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [filters, keeping, near, version, fail]);

  useEffect(() => {
    const open = () => api.refreshIfOld().then(loadMeta).catch(fail);
    open();
    loadAgents();
    const resumed = Native.addListener("resume", open);
    const shared = Native.addListener("appUrlOpen", ({ url }) => setAdding(new URL(url).searchParams.get("text") ?? ""));
    return () => void Promise.all([resumed, shared]).then((all) => all.forEach((handle) => handle.remove()));
  }, [loadMeta, loadAgents, fail]);

  const refreshing = meta?.refreshing ?? false;
  useEffect(() => {
    if (!refreshing) return reload(); // a refresh just finished
    const timer = setInterval(loadMeta, 1500);
    return () => clearInterval(timer);
  }, [refreshing, loadMeta]);

  const labels = useMemo(() => Object.fromEntries((meta?.sources ?? []).map((s) => [s.name, s.label])), [meta]);
  const refresh = () => api.startRefresh().then(loadMeta).catch(fail);
  const mark = (l: Listing, status: Status, note = "") => {
    if (open?.id === l.id) setOpen(status === "hidden" ? null : { ...l, status, mark_note: note });
    setHid(status === "hidden" ? l : null);
    api.setMark(l.id, status, note).then(reload).then(loadMeta).catch(fail);
  };
  const review = (l: Listing, fake: boolean | null) =>
    api.review(l.id, fake).then((now) => { setOpen(now); reload(); return loadMeta(); }).catch(fail);
  const heart = (l: Listing) => mark(l, l.status === "saved" ? null : "saved");
  const go = (next: Page, view = filters.view) => {
    setPage(next);
    if (view !== filters.view) update({ view });
  };
  const show = (l: Listing) => {
    setOpen(l);
    setSelected(l.id);
    // The site's own page often says more. Keep anything you changed while it loaded.
    api.lookCloser(l.id).then((now) => now && setOpen((o) =>
      o?.id === l.id ? { ...now, id: l.id, miles: o.miles, status: o.status, mark_note: o.mark_note, review: o.review } : o)).catch(() => {});
  };
  const ask = (l: Listing) => {
    setOpen(null);
    setAbout(l);
    setPage("ask");
  };
  const clearPlace = () => {
    setNear(null);
    if (filters.sort === "distance") update({ sort: EMPTY.sort });
  };

  const sorts = [["newest", "Newest"], ["price", "Lowest price"], ["price_desc", "Highest price"], ["value", "Best value"], ["drop", "Biggest drop"], ["suspicious", "Most suspicious"], ...(near ? [["distance", "Closest"]] : [])];
  const failed = meta?.sources.filter((s) => s.ok === false).map((s) => s.label) ?? [];
  const active = [...toQuery({ ...filters, view: EMPTY.view, sort: EMPTY.sort, q: "" })].length;
  const segments = keeping ? ([["saved", "Saved"], ["hidden", "Hidden"]] as const) : ([["all", "All"], ["new", "New"]] as const);
  const found = listings?.length ?? 0;
  const title = !listings ? "Homes" : keeping ? (filters.view === "saved" ? "Saved" : "Hidden") : count(found, filters.view === "new" ? "new home" : "home");
  const picked = listings?.find((l) => l.id === selected);
  const starting = refreshing && !meta!.last_refresh;

  const tabs = [
    ["Homes", House, page === "list" && !keeping, () => go("list", keeping ? "all" : filters.view)],
    ["Map", MapIcon, page === "map", () => go("map", keeping ? "all" : filters.view)],
    ["Saved", Heart, page === "list" && keeping, () => go("list", "saved")],
    ["Trends", ChartLine, page === "trends", () => go("trends")],
    ["Ask", MessageCircle, page === "ask", () => go("ask")],
  ] as const;
  const tools = (
    <div className="tools">
      <button className="icon" aria-label="Add a listing" onClick={() => setAdding("")}><Plus /></button>
      <button className="icon" aria-label="Settings" onClick={() => setSettings(true)}><Settings /></button>
    </div>
  );

  return (
    <div className={keeping ? "app keeping" : "app"} data-page={page}>
      <header>
        <strong className="brand">Vibe</strong>
        <nav>
          {tabs.map(([name, Icon, current, select]) => (
            <button key={name} className={name === "Map" ? "phone" : ""} aria-current={current ? "page" : undefined} onClick={select}><Icon /> {name}</button>
          ))}
        </nav>
        <div className="search">
          <label>
            <Search />
            <input type="search" placeholder="Neighborhood, street, laundry…" aria-label="Search homes"
              value={filters.q} onChange={(e) => update({ q: e.target.value })} />
          </label>
          <button className="icon" aria-label={active ? `Filters, ${active} on` : "Filters"} onClick={() => setShowFilters(true)}>
            <SlidersHorizontal />{active > 0 && <b>{active}</b>}
          </button>
        </div>
        {tools}
      </header>

      <main>
        <section className="list" aria-label="Results">
          <div className="title">
            <div>
              <h1 aria-live="polite">{title}</h1>
              <button className="status" onClick={refresh} disabled={refreshing}>
                {refreshing
                  ? `Checking sites, ${meta!.checked} of ${meta!.sources.length} done`
                  : meta?.last_refresh ? `Updated ${ago(meta.last_refresh)}` : "Refresh"}
                <RefreshCw aria-label="Refresh" className={refreshing ? "spin" : ""} />
              </button>
            </div>
            {tools}
          </div>
          <div className="listbar">
            <div className="segments" role="group" aria-label="View">
              {segments.map(([value, label]) => (
                <button key={value} aria-pressed={filters.view === value} onClick={() => update({ view: value })}>{label}</button>
              ))}
            </div>
            {filters.view === "saved" && found > 0 && (
              <button className="link share" onClick={() => setSharing(listings)}><ShareIcon /> Share</button>
            )}
            <select aria-label="Sort" value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {error && <p className="banner" role="alert">{error}. <button className="link" onClick={reload}>Try again</button></p>}
          {failed.length > 0 && !refreshing && (
            <p className="banner">Couldn't update {failed.join(", ")}. Those listings are from an earlier refresh.</p>
          )}
          {listings?.length === 0 && (
            <div className="empty">
              {keeping ? <Heart /> : <House />}
              <h2>{starting ? "Finding homes" : NOTHING[filters.view][0]}</h2>
              <p>{starting ? "The first search takes about a minute." : NOTHING[filters.view][1]}</p>
              {!keeping && active > 0 && <button onClick={() => setFilters({ ...EMPTY, view: filters.view })}>Reset filters</button>}
            </div>
          )}
          <div className="cards">
            {listings?.slice(0, shown).map((l) => (
              <ListingCard key={l.id} listing={l} onOpen={() => show(l)} onSave={() => heart(l)} />
            ))}
          </div>
          {found > shown && <button className="more" onClick={() => setShown(shown + PAGE)}>Show more</button>}
        </section>

        <div className="map-pane">
          <MapView listings={listings ?? []} selected={selected} near={near} picking={picking}
            onSelect={setSelected} onPick={({ lat, lng }) => { setNear({ lat, lng }); setPicking(false); }} />
          <button className="place" aria-pressed={picking} onClick={near ? clearPlace : () => setPicking(!picking)}>
            {near ? <X /> : <Navigation />} {near ? "Clear my place" : picking ? "Tap your place on the map" : "Set my place"}
          </button>
          {picked && (
            <div className="peek">
              <ListingCard listing={picked} onOpen={() => show(picked)} onSave={() => heart(picked)} />
            </div>
          )}
        </div>
        <AgentPanel open={page === "ask"} agents={agents} listings={about ? [about] : (listings ?? [])} about={about}
          onClearAbout={() => setAbout(null)} onSetUp={() => setSettings(true)} />
        {page === "trends" && <Trends version={version} onOpen={show} />}
      </main>

      {hid && (
        <div className="toast" role="status">
          Hidden <button onClick={() => mark(hid, hid.status, hid.mark_note)}>Undo</button>
        </div>
      )}
      {open && (
        <Detail key={open.id} listing={open} labels={labels} onMark={(status, note) => mark(open, status, note)}
          onReview={(fake) => review(open, fake)} onShare={() => setSharing([open])} onAsk={() => ask(open)} onMap={() => { setOpen(null); go("map", keeping ? "all" : filters.view); }} onClose={() => setOpen(null)} />
      )}
      {sharing && <ShareDialog homes={sharing} onClose={() => setSharing(null)} />}
      {showFilters && (
        <FilterSheet filters={filters} meta={meta} onChange={update} done={`Show ${count(found, "home")}`}
          onClear={active ? () => setFilters({ ...EMPTY, view: filters.view, sort: filters.sort, q: filters.q }) : null}
          onClose={() => setShowFilters(false)} />
      )}
      {adding !== null && meta && (
        <AddDialog key={adding} shared={adding} filters={filters} neighborhoods={meta.neighborhoods}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            setPage("list");
            update({ view: "saved" });
            reload();
            loadMeta();
          }} />
      )}
      {settings && <SettingsDialog agents={agents} filters={filters} onAgentsChanged={loadAgents}
        onReview={() => { setSettings(false); setPage("list"); update({ view: "all", sort: "suspicious" }); }} onClose={() => setSettings(false)} />}
    </div>
  );
}
