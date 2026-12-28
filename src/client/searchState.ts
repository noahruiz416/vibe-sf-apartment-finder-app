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
