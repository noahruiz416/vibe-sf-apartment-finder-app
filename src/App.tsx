import { App as Native } from "@capacitor/app";
import { ChartLine, Heart, House, Map as MapIcon, MessageCircle, Navigation, Plus, RefreshCw, Search, Settings, Share as ShareIcon, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddDialog } from "./components/AddDialog";
import { AgentPanel } from "./components/AgentPanel";
import type { Agent } from "./engine/agents";
import { api, onDevice } from "./client/api";
import { emptyMessage, SORTS } from "./client/searchState";
import { activeFilters, resetFilters } from "./client/filterOptions";
import { sharedPost, useListings } from "./client/useListings";
import { Detail } from "./components/Detail";
import { reversedRent, type Listing, type Meta, type Status } from "./engine/model";
import { FilterSheet, RentWarning } from "./components/FilterSheet";
import type { Json } from "./engine/sources/base";
import { ago } from "./shared/format";
import { ListingCard } from "./components/ListingCard";
import { MapView } from "./components/MapView";
import { PlacesDialog } from "./components/PlacesDialog";
import { SafetySlider } from "./components/SafetySlider";
import { ShareDialog } from "./components/ShareDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { Toast } from "./components/Toast";
import { Trends } from "./components/Trends";

const PAGE = 40;
type Page = "list" | "map" | "trends" | "ask";
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

export function App({ onStopped }: { onStopped: () => void }) {
  const [page, setPage] = useState<Page>("list");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null); // on the map
  const [open, setOpen] = useState<Listing | null>(null);
  const [hid, setHid] = useState<Listing | null>(null); // for undo
  const [sharing, setSharing] = useState<Listing[] | null>(null);
  const [picking, setPicking] = useState<string | null>(null); // the name of the place to put on the map
  const [borders, setBorders] = useState<Json | "loading" | null>(null); // while the map shows safety scores
  const [showPlaces, setShowPlaces] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(sharedPost); // the text to start from, or null when closed
  const [about, setAbout] = useState<Listing | null>(null);

  const list = useRef<HTMLElement>(null);
  const fail = useCallback((e: Error) => setError(e.message), []);
  const { filters, update, places, changePlaces, listings, listingError, markListing, keeping, reload, version } = useListings();
  const loadMeta = useCallback(() => api.getMeta().then(setMeta).catch(fail), [fail]);
  const loadAgents = useCallback(() => api.getAgents().then(setAgents).catch(fail), [fail]);

  useEffect(() => {
    const timer = setTimeout(() => setHid(null), 6000);
    return () => clearTimeout(timer);
  }, [hid]);

  useEffect(() => {
    const timer = setTimeout(() => setError(null), 8000);
    return () => clearTimeout(timer);
  }, [error]);

  // Another view, search or order starts at the top. (`void`, because newer browsers return a promise here.)
  useEffect(() => {
    setShown(PAGE);
    void list.current?.scrollTo(0, 0);
  }, [filters]);

  useEffect(() => {
    const open = () => api.refreshIfOld().then(loadMeta).catch(fail);
    open();
    loadAgents();
    const resumed = Native.addListener("resume", () => { open(); reload(); });
    // The daily job or another tab may have changed something
    const timer = setInterval(() => document.hidden || loadMeta(), 60_000);
    const shared = Native.addListener("appUrlOpen", ({ url }) => setAdding(new URL(url).searchParams.get("text") ?? ""));
    return () => { clearInterval(timer); void Promise.all([resumed, shared]).then((all) => all.forEach((handle) => handle.remove())); };
  }, [loadMeta, loadAgents, fail]);

  const refreshing = meta?.refreshing ?? false;
  useEffect(() => {
    if (!refreshing) return reload(); // a refresh just finished
    const timer = setInterval(loadMeta, 1500);
    return () => clearInterval(timer);
  }, [refreshing, loadMeta]);
  const known = meta?.sources.reduce((sum, s) => sum + s.count, 0);
  useEffect(reload, [meta?.last_refresh, known]); // the first refresh saves listings along the way

  const labels = useMemo(() => Object.fromEntries((meta?.sources ?? []).map((s) => [s.name, s.label])), [meta]);
  const refresh = () => api.startRefresh().then(loadMeta).catch(fail);
  const mark = (l: Listing, status: Status, note = "") => {
    if (open?.id === l.id) setOpen(status === "hidden" ? null : { ...l, status, mark_note: note });
    setHid(status === "hidden" ? l : null);
    // Update the display immediately. Reloading restores it if saving fails.
    markListing(l.id, status, note);
    api.setMark(l.id, status, note).then(loadMeta).catch((e) => {
      setOpen((o) => (o?.id === l.id ? { ...o, status: l.status, mark_note: l.mark_note } : o));
      fail(e);
    }).finally(reload);
  };
  const review = (l: Listing, scam: boolean | null) =>
    api.review(l.id, scam).then((now) => { setOpen((o) => (o?.id === l.id ? { ...now, id: l.id, trips: o.trips } : o)); reload(); return loadMeta(); }).catch(fail);
  const heart = (l: Listing) => mark(l, l.status === "saved" ? null : "saved", l.mark_note);
  const go = (next: Page, view = filters.view) => {
    setPage(next);
    if (view !== filters.view) update({ view });
  };
  const show = (l: Listing) => {
    setOpen(l);
    setSelected(l.id);
    // The listing's own page often has more detail. Keep any changes made while it loaded.
    const fill = (now: Listing | null) => now && setOpen((o) =>
      o?.id === l.id ? { ...now, id: l.id, trips: o.trips, status: o.status, mark_note: o.mark_note, review: o.review } : o);
    // The server leaves long texts out of the list, so ask for those first. Reading the site takes longer and can fail.
    api.getListing(l.id).then(fill).catch(() => {}).then(() => api.lookCloser(l.id)).then(fill).catch(() => {});
  };
  const toggleSafety = () => {
    if (borders) return setBorders(null);
    setBorders("loading");
    // Ignore the answer if you switched it off meanwhile
    api.getBorders().then((map) => setBorders((now: Json) => now && map), (e) => { setBorders(null); fail(e); });
  };
  const ask = (l: Listing) => {
    setOpen(null);
    setAbout(l);
    setPage("ask");
  };
  const sorts = Object.entries(SORTS).filter(([value]) => (value !== "distance" && value !== "commute") || places.length > 0);
  const sites = meta?.sources.filter((s) => s.name !== "added").length ?? 0;
  const failed = meta?.sources.filter((s) => s.ok === false) ?? [];
  const stopped = meta?.sources.filter((s) => s.ok && s.refused) ?? [];
  const applied = useMemo(() => keeping ? [] : activeFilters(filters, labels), [filters, keeping, labels]);
  const active = applied.length;
  const reset = () => update(resetFilters(filters));
  const invalidRent = !keeping && reversedRent(filters);
  const filterButton = useRef<HTMLButtonElement>(null);
  const segments = keeping ? ([["saved", "Saved"], ["hidden", "Hidden"]] as const) : ([["all", "All"], ["new", "New"]] as const);
  const found = listings?.length ?? 0;
  const title = !listings ? "Homes" : keeping ? (filters.view === "saved" ? "Saved" : "Hidden") : count(found, filters.view === "new" ? "new home" : "home");
  const picked = listings?.find((l) => l.id === selected);
  const sheets = [open, sharing, showFilters, settings, showPlaces, adding !== null && meta].filter(Boolean).length;
  // The browser's Back button closes the top sheet instead of leaving Vibe. Each sheet adds its own entry when it opens,
  // because browsers skip entries that were not added by a press or a key.
  useEffect(() => {
    if (onDevice) return;
    const entries = history.state?.sheets ?? 0;
    for (let n = entries + 1; n <= sheets; n++) history.pushState({ sheets: n }, "");
    if (entries > sheets) history.go(sheets - entries);
  }, [sheets]);
  useEffect(() => {
    const moved = () => {
      const shown = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
      const entries = history.state?.sheets ?? 0;
      if (entries > shown.length) return history.go(shown.length - entries); // Forward does not reopen a sheet
      if (entries < shown.length) (document.activeElement as HTMLElement | null)?.blur(); // saves a note
      shown.slice(entries).reverse().forEach((sheet) => sheet.close());
    };
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);

  // Places can change while a listing is open.
  const current = open && { ...open, trips: listings?.find((l) => l.id === open.id)?.trips ?? open.trips };
  const nothing = emptyMessage(filters, active, !!meta?.last_refresh, refreshing);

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
          <button ref={filterButton} className="icon" aria-label={active ? `Filters, ${active} on` : "Filters"} onClick={() => setShowFilters(true)}>
            <SlidersHorizontal />{active > 0 && <b>{active}</b>}
          </button>
        </div>
        {tools}
      </header>

      <main>
        <section className="list" aria-label="Results" ref={list}>
          <div className="title">
            <div>
              <h1 aria-live="polite">{title}</h1>
              <button className="status" onClick={refresh} disabled={refreshing}>
                {refreshing
                  ? meta!.checked < sites ? `Checking sites, ${meta!.checked} of ${sites} done` : "Reading the newest posts"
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
          {active > 0 && (
            <div className="applied" role="group" aria-label="Active filters">
              <div className="applied-values">
                {applied.map(({ id, text, remove }) => (
                  <button key={id} aria-label={`Remove ${text}`} onClick={(e) => {
                    const next = e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling;
                    (next as HTMLButtonElement | null ?? filterButton.current)?.focus({ preventScroll: true });
                    update(remove);
                  }}>
                    <span>{text}</span><X aria-hidden="true" />
                  </button>
                ))}
              </div>
              <button className="link" aria-label="Reset filters" onClick={() => {
                filterButton.current?.focus({ preventScroll: true });
                reset();
              }}>Reset</button>
            </div>
          )}
          {invalidRent && !showFilters && <RentWarning filters={filters} onChange={update} />}
          {keeping && !refreshing && (meta?.problem || failed.length > 0 || stopped.length > 0) && (
            <p className="banner">Some listings may be out of date. See Homes for refresh details.</p>
          )}
          {!keeping && meta?.problem && !refreshing && (
            <p className="banner" role="alert">{meta.problem}. <button className="link" onClick={refresh}>Try again</button></p>
          )}
          {!keeping && failed.length > 0 && !refreshing && !meta?.problem && (
            <p className="banner">Couldn't update {failed.map((s) => s.label).join(", ")}.{failed.some((s) => s.count) && " Those listings are from an earlier refresh."}</p>
          )}
          {!keeping && stopped.length > 0 && !refreshing && !meta?.problem && (
            <p className="banner">{stopped.map((s) => s.label).join(", ")} refused further requests, so some listings or details may be missing.</p>
          )}
          {listingError && (
            <p className="banner" role="alert">{listingError}. <button className="link" onClick={() => {
              reload();
              loadMeta();
              loadAgents();
            }}>Retry</button></p>
          )}
          {!listingError && !invalidRent && listings?.length === 0 && (
            <div className="empty">
              {keeping ? <Heart /> : <House />}
              <h2>{nothing[0]}</h2>
              <p>{nothing[1]}</p>
              {filters.q && <button onClick={() => update({ q: "" })}>Clear search</button>}
              {!keeping && filters.sort === "drop" && <button onClick={() => update({ sort: "newest" })}>Show newest</button>}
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
          <MapView listings={listings ?? []} selected={selected} places={places} picking={picking !== null} borders={borders === "loading" ? null : borders}
            onSelect={setSelected} onPick={({ lat, lng }) => { changePlaces([...places, { name: picking!, lat, lng }]); setPicking(null); }} />
          <div className="map-tools">
          <button className="place" aria-pressed={picking !== null} onClick={() => (picking === null ? setShowPlaces(true) : setPicking(null))}>
            {picking === null ? <Navigation /> : <X />} {picking === null ? "My places" : `Tap the map to place ${picking}`}
          </button>
          {picking === null && (
            <button className="place" aria-pressed={borders !== null} onClick={toggleSafety}>
              <ShieldCheck /> {borders === "loading" ? "Loading…" : "Safety score"}
            </button>
          )}
          {picking === null && borders && borders !== "loading" && (
            <div className="legend">
              {keeping ? <div className="safety"><i /><span className="ends"><small>Below average</small><small>Above</small></span></div> : <SafetySlider filters={filters} onChange={update} />}
              <small>Compared with the city's average, from a residents' survey, police reports, 911 calls and traffic injuries.</small>
            </div>
          )}
          </div>
          {picked && (
            <div className="peek">
              <ListingCard listing={picked} onOpen={() => show(picked)} onSave={() => heart(picked)} />
            </div>
          )}
        </div>
        <AgentPanel open={page === "ask"} agents={agents} listings={about ? [about] : (listings ?? [])} loading={!about && !listings} about={about}
          onClearAbout={() => setAbout(null)} onSetUp={() => setSettings(true)} />
        {page === "trends" && <Trends version={version} onOpen={show} />}
      </main>

      {error && (
        <Toast role="alert">
          {error} <button onClick={() => setError(null)}>OK</button>
        </Toast>
      )}
      {hid && !error && (
        <Toast role="status">
          Hidden <button onClick={() => mark(hid, hid.status, hid.mark_note)}>Undo</button>
        </Toast>
      )}
      {open && (
        <Detail key={open.id} listing={current!} labels={labels} onMark={(status, note) => mark(open, status, note)}
          onReview={(scam) => review(open, scam)} onRemove={() => api.removePost(open.offers.find((o) => o.source === "added")!.id).then(() => { setOpen(null); reload(); return loadMeta(); }).catch(fail)}
          onPlaces={() => setShowPlaces(true)} onShare={() => setSharing([open])} onAsk={() => ask(open)} onMap={() => { setOpen(null); go("map", keeping ? "all" : filters.view); }} onClose={() => setOpen(null)} />
      )}
      {sharing && <ShareDialog homes={sharing} onClose={() => setSharing(null)} />}
      {showFilters && (
        <FilterSheet filters={filters} meta={meta} onChange={update} done={`Show ${count(found, "home")}`}
          onClear={active ? reset : null}
          onClose={() => setShowFilters(false)} />
      )}
      {adding !== null && meta && (
        <AddDialog key={adding} shared={adding} filters={filters} refreshing={refreshing} neighborhoods={meta.neighborhoods}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            setPage("list");
            update({ view: "saved", q: "" });
            reload();
            loadMeta();
          }} />
      )}
      {showPlaces && (
        <PlacesDialog places={places} onChange={changePlaces} onClose={() => setShowPlaces(false)}
          onPick={(name) => { setShowPlaces(false); setOpen(null); setPicking(name); go("map", keeping ? "all" : filters.view); }} />
      )}
      {settings && <SettingsDialog agents={agents} filters={filters} onAgentsChanged={loadAgents} onStopped={onStopped}
        onReview={() => { setSettings(false); setPage("list"); update({ view: "all", sort: "suspicious" }); }} onClose={() => setSettings(false)} />}
    </div>
  );
}
