import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { EMPTY, type Filters, type Listing, type Point, type Status } from "../engine/model";
import { fromQuery, listingFilters, toQuery } from "./searchState";

const FILTERS_KEY = "vibe.filters";
const NEAR_KEY = "vibe.near";
/** Text sent by the bookmarklet (?add=) or the iPhone shortcut (vibe://add?text=). */
export const sharedPost = new URLSearchParams(location.search).get("add");
function savedFilters(near: Point | null): Filters {
  // A shared post opens the add dialog without replacing the previous search.
  const link = sharedPost === null ? location.search : "";
  const filters = fromQuery(new URLSearchParams(link || localStorage.getItem(FILTERS_KEY) || ""));
  if (!near && filters.sort === "distance") filters.sort = EMPTY.sort;
  return filters;
}

const savedNear = (): Point | null => JSON.parse(localStorage.getItem(NEAR_KEY) ?? "null");

function replaceQuery(query: string | null) {
  history.replaceState(history.state, "", query ? `?${query}` : location.pathname);
}

export function useListings() {
  const [near, setNear] = useState(savedNear);
  const [filters, setFilters] = useState(() => savedFilters(near));
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [listingError, setListingError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const keeping = filters.view === "saved" || filters.view === "hidden";
  const update = (patch: Partial<Filters>) => {
    if (patch.view && patch.view !== filters.view) setListings(null); // one view must not show the homes of another
    setFilters((f) => ({ ...f, ...patch }));
  };
  function clearPlace() {
    setNear(null);
    if (filters.sort === "distance") update({ sort: EMPTY.sort });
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

  useEffect(() => localStorage.setItem(NEAR_KEY, JSON.stringify(near)), [near]);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api.getListings(listingFilters(filters), near)
        .then((found) => { if (!stale) { setListings(found); setListingError(null); } })
        .catch((error) => { if (!stale) setListingError(error.message); });
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [filters, near, version]);

  function markListing(id: string, status: Status, note: string) {
    setListings((all) => all && all.map((home) =>
      home.id === id ? { ...home, status, mark_note: note } : home));
  }

  return { filters, update, near, setNear, clearPlace, listings, listingError, markListing, keeping, reload, version };
}
