import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { EMPTY, type Filters, type Listing, type Place, type Status } from "../engine/model";
import { fromQuery, listingFilters, toQuery } from "./searchState";

const FILTERS_KEY = "vibe.filters";
const PLACES_KEY = "vibe.places";
const NEAR_KEY = "vibe.near"; // earlier versions kept one place without a name
/** Text sent by the bookmarklet (?add=) or the iPhone shortcut (vibe://add?text=). */
export const sharedPost = new URLSearchParams(location.search).get("add");
function savedFilters(places: Place[]): Filters {
  // A shared post opens the add dialog without replacing the previous search.
  const link = sharedPost === null ? location.search : "";
  const filters = fromQuery(new URLSearchParams(link || localStorage.getItem(FILTERS_KEY) || ""));
  if (!places.length && byPlace(filters)) filters.sort = EMPTY.sort;
  return filters;
}

/** These orders need a place. */
const byPlace = (filters: Filters) => filters.sort === "distance" || filters.sort === "commute";

function savedPlaces(): Place[] {
  const old = JSON.parse(localStorage.getItem(NEAR_KEY) ?? "null");
  return JSON.parse(localStorage.getItem(PLACES_KEY) ?? "null") ?? (old ? [{ name: "My place", lat: old.lat, lng: old.lng }] : []);
}

function replaceQuery(query: string | null) {
  history.replaceState(history.state, "", query ? `?${query}` : location.pathname);
}

export function useListings() {
  const [places, setPlaces] = useState(savedPlaces);
  const [filters, setFilters] = useState(() => savedFilters(places));
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [listingError, setListingError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const keeping = filters.view === "saved" || filters.view === "hidden";
  const update = (patch: Partial<Filters>) => {
    if (patch.view && patch.view !== filters.view) setListings(null); // one view must not show the homes of another
    setFilters((f) => ({ ...f, ...patch }));
  };
  function changePlaces(next: Place[]) {
    setPlaces(next);
    if (!next.length && byPlace(filters)) update({ sort: EMPTY.sort });
  }
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const query = toQuery(filters).toString();
    replaceQuery(query);
    localStorage.setItem(FILTERS_KEY, query);
  }, [filters]);

  // Sheet history entries can predate the latest filter change.
  useEffect(() => {
    const restore = () => replaceQuery(localStorage.getItem(FILTERS_KEY));
    addEventListener("popstate", restore);
    return () => removeEventListener("popstate", restore);
  }, []);

  useEffect(() => {
    localStorage.setItem(PLACES_KEY, JSON.stringify(places));
    localStorage.removeItem(NEAR_KEY);
  }, [places]);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api.getListings(listingFilters(filters), places)
        .then((found) => { if (!stale) { setListings(found); setListingError(null); } })
        .catch((error) => { if (!stale) setListingError(error.message); });
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [filters, places, version]);

  function markListing(id: string, status: Status, note: string) {
    setListings((all) => all && all.map((home) =>
      home.id === id ? { ...home, status, mark_note: note } : home));
  }

  return { filters, update, places, changePlaces, listings, listingError, markListing, keeping, reload, version };
}
