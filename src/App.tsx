import { App as Native } from "@capacitor/app";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AddDialog } from "./AddDialog";
import { AgentPanel } from "./AgentPanel";
import type { Agent } from "./agents";
import { api, fromQuery, toQuery } from "./api";
import { EMPTY, type Filters, type Listing, type Meta, type Point, type Status } from "./engine/model";
import { FilterBar } from "./Filters";
import { ago } from "./format";
import { ListingCard } from "./ListingCard";
import { MapView } from "./MapView";
import { SettingsDialog } from "./SettingsDialog";
import { Trends } from "./Trends";

const PAGE = 40;
const NOTHING = {
  all: "Nothing matches. Try a higher maximum or fewer filters.",
  new: "Nothing new in the last 24 hours.",
  saved: "Nothing saved yet. Save a listing to keep it here with your notes.",
  hidden: "Nothing hidden.",
};

const FILTERS_KEY = "vibe.filters";
const NEAR_KEY = "vibe.near";
/** A link's filters win. Otherwise pick up where you left off. */
/** Text sent by the bookmarklet (?add=) or the iPhone shortcut (vibe://add?text=). */
const sharedPost = new URLSearchParams(location.search).get("add");
const savedFilters = () => fromQuery(new URLSearchParams((sharedPost === null && location.search) || localStorage.getItem(FILTERS_KEY) || ""));
const savedNear = (): Point | null => JSON.parse(localStorage.getItem(NEAR_KEY) ?? "null");

export function App() {
  const [filters, setFilters] = useState(savedFilters);
  const [near, setNear] = useState(savedNear);
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [version, setVersion] = useState(0); // bump to reload the list
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [trends, setTrends] = useState(false);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(sharedPost); // the text to start from, or null when closed
  const [asking, setAsking] = useState(false);
  const [about, setAbout] = useState<Listing | null>(null);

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

  useEffect(() => localStorage.setItem(NEAR_KEY, JSON.stringify(near)), [near]);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api
        .getListings(filters, near)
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
  }, [filters, near, version, fail]);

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
  const mark = (l: Listing, status: Status, note: string) =>
    api.setMark(l.id, status, note).then(reload).then(loadMeta).catch(fail);
  const ask = (listing: Listing | null) => {
    setAbout(listing);
    setAsking(true);
  };
  const select = (id: string) => {
    const index = listings?.findIndex((l) => l.id === id) ?? -1;
    if (index >= shown) setShown(index + PAGE);
    setSelected(id);
  };
  const setPlace = () => {
    setPicking(!picking);
    setShowMap(true);
    setShowFilters(false);
  };
  const clearPlace = () => {
    setNear(null);
    if (filters.sort === "distance") update({ sort: EMPTY.sort });
  };

  const views = [["all", "All"], ["new", meta?.new_homes ? `New (${meta.new_homes})` : "New"], ["saved", "Saved"], ["hidden", "Hidden"]] as const;
  const sorts = [["newest", "Newest"], ["price", "Lowest price"], ["price_desc", "Highest price"], ["value", "Best value"], ["drop", "Biggest price drop"], ...(near ? [["distance", "Closest to my place"]] : [])];
  const failed = meta?.sources.filter((s) => s.ok === false).map((s) => s.label) ?? [];
  const active = [...toQuery({ ...filters, view: EMPTY.view, sort: EMPTY.sort, q: "" })].length;

  return (
    <div className={`app${showMap ? " show-map" : ""}${showFilters ? " show-filters" : ""}`}>
      <header>
        <h1>Vibe</h1>
        <span className="status">
          {refreshing
            ? `Checked ${meta!.checked} of ${meta!.sources.length} sources`
            : meta?.last_refresh && `Updated ${ago(meta.last_refresh)}`}
        </span>
        <button onClick={refresh} disabled={refreshing}>Refresh</button>
        <button onClick={() => setSettings(true)}>Settings</button>
        <input type="search" placeholder="Street, neighborhood, in-unit laundry…" aria-label="Search listings"
          value={filters.q} onChange={(e) => update({ q: e.target.value })} />
        <button className="phone" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          {showFilters ? "Done" : `Filters${active ? ` (${active})` : ""}`}
        </button>
      </header>

      <FilterBar filters={filters} meta={meta} onChange={update}
        onClear={active || filters.q ? () => setFilters({ ...EMPTY, view: filters.view }) : null}>
        {near ? (
          <button onClick={clearPlace}>Clear my place ★</button>
        ) : (
          <button aria-pressed={picking} onClick={setPlace}>{picking ? "Tap the map…" : "Set my place"}</button>
        )}
      </FilterBar>

      <main>
        <section className="list" aria-label="Results">
          <div className="listbar">
            <div className="group" role="group" aria-label="View">
              {views.map(([value, label]) => (
                <button key={value} aria-pressed={filters.view === value} onClick={() => update({ view: value })}>{label}</button>
              ))}
            </div>
            <span aria-live="polite">
              {listings && `${listings.length.toLocaleString("en-US")} ${listings.length === 1 ? "home" : "homes"}`}
            </span>
            <select aria-label="Sort" value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {error && <p className="banner" role="alert">{error}. <button onClick={reload}>Try again</button></p>}
          {failed.length > 0 && (
            <p className="banner">Couldn't update {failed.join(", ")}. Any listings from there are from an earlier refresh.</p>
          )}
          {listings?.length === 0 && (
            <p className="empty">
              {refreshing && !meta!.last_refresh
                ? "Collecting listings for the first time. This takes under a minute."
                : NOTHING[filters.view]}
            </p>
          )}
          {listings?.slice(0, shown).map((l) => (
            <ListingCard key={l.id} listing={l} selected={l.id === selected} labels={labels}
              onSelect={() => select(l.id)} onAsk={() => ask(l)} onMark={(status, note) => mark(l, status, note)} />
          ))}
          {listings && listings.length > shown && (
            <button className="show-more" onClick={() => setShown(shown + PAGE)}>Show more</button>
          )}
        </section>
        <MapView listings={listings ?? []} selected={selected} near={near} picking={picking}
          onSelect={select} onPick={({ lat, lng }) => { setNear({ lat, lng }); setPicking(false); }} />
      </main>

      <nav className="float">
        <button className="phone" onClick={() => setShowMap(!showMap)}>{showMap ? "List" : "Map"}</button>
        <button onClick={() => setAdding("")}>Add</button>
        <button onClick={() => setTrends(true)}>Trends</button>
        <button onClick={() => ask(null)}>Ask agents</button>
      </nav>
      <AgentPanel open={asking} agents={agents} listings={about ? [about] : (listings ?? [])} about={about}
        onClearAbout={() => setAbout(null)} onClose={() => setAsking(false)} onSetUp={() => setSettings(true)} />
      {adding !== null && meta && (
        <AddDialog key={adding} shared={adding} filters={filters} neighborhoods={meta.neighborhoods}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            setFilters({ ...EMPTY, view: "saved" });
            reload();
            loadMeta();
          }} />
      )}
      {trends && <Trends onClose={() => setTrends(false)} />}
      {settings && <SettingsDialog agents={agents} filters={filters} onAgentsChanged={loadAgents} onClose={() => setSettings(false)} />}
    </div>
  );
}
