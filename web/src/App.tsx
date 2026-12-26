import { useCallback, useEffect, useMemo, useState } from "react";
import { App as Native } from "@capacitor/app";
import * as api from "./api";
import { AgentPanel } from "./AgentPanel";
import { ago } from "./format";
import type { Agent } from "./agents";
import { ListingCard } from "./ListingCard";
import { MapView } from "./MapView";
import { SettingsDialog } from "./SettingsDialog";

const PAGE = 40;
const NEAR_KEY = "vibe.near";
const BEDS = [["0", "Studio"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4+"]];
const KINDS = [["apartment", "Apartments"], ["room", "Rooms"], ["sublet", "Sublets"], ["affordable", "Income-restricted"]];
const FEATURES = [["laundry", "In-unit laundry"], ["parking", "Parking"], ["dishwasher", "Dishwasher"], ["outdoor", "Outdoor space"], ["furnished", "Furnished"]];
const VIEWS = [["all", "All"], ["saved", "Saved"], ["hidden", "Hidden"]] as const;

function storedNear(): api.Point | null {
  try {
    const p = JSON.parse(localStorage.getItem(NEAR_KEY) ?? "null");
    return typeof p?.lat === "number" && typeof p?.lng === "number" ? p : null;
  } catch {
    return null;
  }
}

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export function App() {
  const [filters, setFilters] = useState(() => api.fromQuery(new URLSearchParams(location.search)));
  const [listings, setListings] = useState<api.Listing[] | null>(null);
  const [meta, setMeta] = useState<api.Meta | null>(null);
  const [near, setNear] = useState(storedNear);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [more, setMore] = useState(false);
  const [version, setVersion] = useState(0);
  const [settings, setSettings] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [asking, setAsking] = useState(false);
  const [about, setAbout] = useState<api.Listing | null>(null);

  const update = (patch: Partial<api.Filters>) => setFilters((f) => ({ ...f, ...patch }));

  useEffect(() => {
    const query = api.toQuery(filters).toString();
    history.replaceState(null, "", query ? `?${query}` : location.pathname);
    setShown(PAGE);
  }, [filters]);

  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      api
        .getListings(filters, near, abort.signal)
        .then((r) => {
          setListings(r.listings);
          setError(null);
        })
        .catch((e) => abort.signal.aborted || setError(e.message));
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [filters, near, version]);

  const loadMeta = useCallback(() => api.getMeta().then(setMeta).catch((e) => setError(e.message)), []);
  const loadAgents = useCallback(() => api.getAgents().then(setAgents).catch((e) => setError(e.message)), []);
  useEffect(() => {
    const open = () => api.refreshIfOld().then(loadMeta).catch((e) => setError(e.message));
    void open();
    void loadAgents();
    if (!api.onDevice) return;
    const resumed = Native.addListener("resume", open);
    return () => void resumed.then((handle) => handle.remove());
  }, [loadMeta, loadAgents]);

  const refreshing = meta?.refreshing ?? false;
  useEffect(() => {
    if (!refreshing) {
      setVersion((v) => v + 1); // a refresh just finished: reload the list
      return;
    }
    const timer = setInterval(loadMeta, 1500);
    return () => clearInterval(timer);
  }, [refreshing, loadMeta]);

  useEffect(() => {
    if (near) localStorage.setItem(NEAR_KEY, JSON.stringify(near));
    else localStorage.removeItem(NEAR_KEY);
  }, [near]);

  const labels = useMemo(
    () => Object.fromEntries((meta?.sources ?? []).map((s) => [s.name, s.label])),
    [meta],
  );

  const refresh = () =>
    api.startRefresh().then(loadMeta).catch((e) => setError(e.message));

  const mark = (l: api.Listing, status: api.Status, note: string) =>
    api
      .setMark(l.id, status, note)
      .then(() => setVersion((v) => v + 1))
      .catch((e) => setError(e.message));

  const select = (id: string) => {
    const index = listings?.findIndex((l) => l.id === id) ?? -1;
    if (index >= shown) setShown(index + PAGE);
    setSelected(id);
  };

  const enabled = meta?.sources.filter((s) => s.enabled) ?? [];
  const problems = meta?.sources.filter((s) => s.enabled && s.ok === false) ?? [];
  const extra = [filters.neighborhood, filters.source, filters.feature].filter((x) => x.length).length +
    [filters.baths_min, filters.bart_max_m, filters.sqft_min, filters.hide_low, filters.pets].filter(Boolean).length;
  const isFiltered = api.toQuery({ ...filters, view: "all", sort: "newest" }).size > 0;

  return (
    <div className={`app${showMap ? " show-map" : ""}`}>
      <header>
        <h1>Vibe</h1>
        <input
          type="search"
          placeholder="Street, neighborhood, in-unit laundry…"
          aria-label="Search listings"
          value={filters.q}
          onChange={(e) => update({ q: e.target.value })}
        />
        <div className="status">
          <span>
            {refreshing
              ? `Checking sources: ${meta?.checked ?? 0} of ${enabled.length} done`
              : meta?.last_refresh
                ? `Updated ${ago(meta.last_refresh)}${meta.new_homes !== null ? `, ${meta.new_homes} new` : ""}`
                : ""}
          </span>
          <button onClick={() => { setAbout(null); setAsking(true); }}>Ask agents</button>
          <button onClick={() => setSettings(true)}>Settings</button>
          <button onClick={refresh} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh listings"}</button>
        </div>
      </header>

      <section className="filters" aria-label="Filters">
        <div className="group" role="group" aria-label="Bedrooms">
          {BEDS.map(([value, label]) => (
            <button key={value} aria-pressed={filters.beds.includes(value)}
              onClick={() => update({ beds: toggle(filters.beds, value) })}>
              {label}{value === "1" ? " bed" : ""}
            </button>
          ))}
        </div>
        <label className="money">
          <span>$</span>
          <input type="number" min="0" step="100" placeholder="Min" aria-label="Minimum rent"
            value={filters.price_min} onChange={(e) => update({ price_min: e.target.value })} />
          <span>to</span>
          <input type="number" min="0" step="100" placeholder="Max" aria-label="Maximum rent"
            value={filters.price_max} onChange={(e) => update({ price_max: e.target.value })} />
        </label>
        <div className="group" role="group" aria-label="Type">
          {KINDS.map(([value, label]) => (
            <button key={value} aria-pressed={filters.kind.includes(value)}
              onClick={() => update({ kind: toggle(filters.kind, value) })}>
              {label}
            </button>
          ))}
        </div>
        <select aria-label="Date posted" value={filters.max_age_days}
          onChange={(e) => update({ max_age_days: e.target.value })}>
          <option value="">Any date</option>
          <option value="1">Last 24 hours</option>
          <option value="3">Last 3 days</option>
          <option value="7">Last week</option>
          <option value="30">Last month</option>
        </select>
        <button aria-expanded={more} onClick={() => setMore(!more)}>
          More filters{extra ? ` (${extra})` : ""}
        </button>
        {near ? (
          <button onClick={() => { setNear(null); if (filters.sort === "distance") update({ sort: "newest" }); }}>
            Clear my place ★
          </button>
        ) : (
          <button aria-pressed={picking} onClick={() => { setPicking(!picking); setShowMap(true); }}>
            {picking ? "Click the map…" : "Set my place"}
          </button>
        )}
        {isFiltered && (
          <button className="plain" onClick={() => setFilters({ ...api.EMPTY, view: filters.view })}>
            Clear filters
          </button>
        )}

        {more && meta && (
          <div className="more">
            <fieldset>
              <legend>Neighborhoods</legend>
              <div className="checks">
                {meta.neighborhoods.map((n) => (
                  <label key={n}>
                    <input type="checkbox" checked={filters.neighborhood.includes(n)}
                      onChange={() => update({ neighborhood: toggle(filters.neighborhood, n) })} />
                    {n}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Sources</legend>
              {enabled.map((s) => (
                <label key={s.name}>
                  <input type="checkbox" checked={filters.source.includes(s.name)}
                    onChange={() => update({ source: toggle(filters.source, s.name) })} />
                  {s.label} <small>{s.count.toLocaleString("en-US")}</small>
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Must have</legend>
              {FEATURES.map(([value, label]) => (
                <label key={value}>
                  <input type="checkbox" checked={filters.feature.includes(value)}
                    onChange={() => update({ feature: toggle(filters.feature, value) })} />
                  {label}
                </label>
              ))}
              <label>
                <input type="checkbox" checked={filters.pets}
                  onChange={(e) => update({ pets: e.target.checked })} />
                Pets allowed
              </label>
              <label>
                <input type="checkbox" checked={filters.hide_low}
                  onChange={(e) => update({ hide_low: e.target.checked })} />
                Hide suspiciously cheap
              </label>
              <label>
                Size{" "}
                <select value={filters.sqft_min} onChange={(e) => update({ sqft_min: e.target.value })}>
                  <option value="">Any</option>
                  <option value="500">500+ sq ft</option>
                  <option value="750">750+ sq ft</option>
                  <option value="1000">1,000+ sq ft</option>
                  <option value="1500">1,500+ sq ft</option>
                </select>
              </label>
              <label>
                Baths{" "}
                <select value={filters.baths_min} onChange={(e) => update({ baths_min: e.target.value })}>
                  <option value="">Any</option>
                  <option value="1.5">1.5+</option>
                  <option value="2">2+</option>
                </select>
              </label>
              <label>
                BART{" "}
                <select value={filters.bart_max_m} onChange={(e) => update({ bart_max_m: e.target.value })}>
                  <option value="">Any distance</option>
                  <option value="400">Within ¼ mile</option>
                  <option value="805">Within ½ mile</option>
                  <option value="1610">Within 1 mile</option>
                </select>
              </label>
            </fieldset>
          </div>
        )}
      </section>

      <main>
        <section className="list" aria-label="Results">
          <div className="listbar">
            <div className="group" role="group" aria-label="View">
              {VIEWS.map(([value, label]) => (
                <button key={value} aria-pressed={filters.view === value}
                  onClick={() => update({ view: value })}>{label}</button>
              ))}
            </div>
            <span aria-live="polite">
              {listings && `${listings.length.toLocaleString("en-US")} ${listings.length === 1 ? "home" : "homes"}`}
            </span>
            <label>
              Sort{" "}
              <select value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
                <option value="newest">Newest</option>
                <option value="price">Lowest price</option>
                <option value="price_desc">Highest price</option>
                <option value="value">Furthest below typical rent</option>
                {near && <option value="distance">Closest to my place</option>}
              </select>
            </label>
          </div>
          {error && <p className="banner" role="alert">{error}. <button onClick={() => { setError(null); setVersion((v) => v + 1); }}>Try again</button></p>}
          {problems.map((s) => (
            <p key={s.name} className="banner">
              {s.label} didn't return anything on the last check{s.message && ` (${s.message})`}. Its
              older listings are still shown.
            </p>
          ))}
          {!listings && !error && <p className="empty">Loading…</p>}
          {listings?.length === 0 && (
            <p className="empty">
              {refreshing
                ? "Collecting listings for the first time. This takes under a minute."
                : filters.view === "saved"
                  ? "Nothing saved yet. Save a listing to keep it here with your notes."
                  : filters.view === "hidden"
                    ? "Nothing hidden."
                    : "Nothing matches. Try a higher maximum or fewer filters."}
            </p>
          )}
          {listings?.slice(0, shown).map((l) => (
            <ListingCard key={l.id} listing={l} selected={l.id === selected} labels={labels}
              onSelect={() => select(l.id)}
              onAsk={() => { setAbout(l); setAsking(true); }} onMark={(status, note) => mark(l, status, note)} />
          ))}
          {listings && listings.length > shown && (
            <button className="show-more" onClick={() => setShown(shown + PAGE)}>Show more</button>
          )}
        </section>
        <MapView listings={listings ?? []} selected={selected} near={near} picking={picking}
          onSelect={select} onPick={(p) => { setNear({ lat: p.lat, lng: p.lng }); setPicking(false); }} />
      </main>
      <AgentPanel open={asking} agents={agents} listings={about ? [about] : (listings ?? [])} about={about}
          onClearAbout={() => setAbout(null)} onClose={() => setAsking(false)}
          onSetUp={() => setSettings(true)} />
      {settings && (
        <SettingsDialog agents={agents} onAgentsChanged={loadAgents} onClose={() => setSettings(false)} />
      )}
      <button className="switch" onClick={() => setShowMap(!showMap)}>
        {showMap ? "Show list" : "Show map"}
      </button>
    </div>
  );
}
