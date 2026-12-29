import { EMPTY, type Filters } from "../engine/model";

export const SORTS = { newest: "Newest", price: "Lowest price", price_desc: "Highest price", value: "Best value", drop: "Biggest drop", suspicious: "Most suspicious", distance: "Closest" };
const VIEWS = ["all", "new", "saved", "hidden"];

/** Filters as a query string, leaving out anything still at its default. */
export function toQuery(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) value.forEach((v) => params.append(key, v));
    else if (value !== EMPTY[key as keyof Filters]) params.set(key, String(value));
  }
  return params;
}

export function fromQuery(params: URLSearchParams): Filters {
  const filters: Record<string, unknown> = { ...EMPTY };
  for (const [key, initial] of Object.entries(EMPTY)) {
    if (!params.has(key)) continue;
    if (Array.isArray(initial)) filters[key] = params.getAll(key);
    else if (typeof initial === "boolean") filters[key] = params.get(key) === "true";
    else filters[key] = params.get(key);
  }
  // Links can be mistyped or come from another version.
  if (!VIEWS.includes(filters.view as string)) filters.view = EMPTY.view;
  if (!Object.hasOwn(SORTS, filters.sort as string)) filters.sort = EMPTY.sort;
  return filters as unknown as Filters;
}

/** Saved and hidden homes still respond to text search and ordering. */
export function listingFilters(filters: Filters): Filters {
  const { view, sort, q } = filters;
  return view === "saved" || view === "hidden" ? { ...EMPTY, view, sort, q } : filters;
}

const NOTHING = {
  all: ["No matches", "Try a higher maximum or fewer filters."],
  new: ["Nothing new", "No homes appeared in the last 24 hours."],
  saved: ["No saved homes", "Tap the heart on a home to keep it here."],
  hidden: ["Nothing hidden", "Homes you hide go here."],
};

export function emptyMessage(filters: Filters, active: number, refreshed: boolean, refreshing: boolean) {
  const keeping = filters.view === "saved" || filters.view === "hidden";
  if (refreshed && !keeping && filters.sort === "drop") return ["No price drops", "None of these homes has become cheaper since Vibe first found it."];
  if (filters.q && (keeping || refreshed || !refreshing)) return ["No matches", `Nothing here mentions “${filters.q}”.`];
  if (keeping || (refreshed && (active || filters.view === "new"))) return NOTHING[filters.view];
  if (refreshing) return ["Finding homes", "The first search takes about a minute. Keep Vibe open."];
  return [refreshed ? "No homes found" : "No homes yet", "Press Refresh to look for some."];
}
