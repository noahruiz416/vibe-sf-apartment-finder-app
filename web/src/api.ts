export type Kind = "apartment" | "room" | "sublet" | "affordable";
export type Status = "saved" | "hidden" | null;
export type Point = { lat: number; lng: number };

export interface Listing {
  id: string;
  source: string;
  url: string;
  title: string;
  kind: Kind;
  price_min: number | null;
  price_max: number | null;
  beds_min: number | null;
  beds_max: number | null;
  baths: number | null;
  sqft: number | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  neighborhood: string | null;
  image: string | null;
  posted_at: string | null;
  available: string | null;
  pets: boolean | null;
  amenities: string[];
  description: string | null;
  note: string | null;
  active: boolean;
  previous_price: number | null;
  muni_m: number | null;
  bart_m: number | null;
  bart_name: string | null;
  incidents: number | null;
  incidents_pct: number | null;
  median_price: number | null;
  median_scope: string | null;
  vs_median: number | null;
  low_price: boolean;
  miles: number | null;
  status: Status;
  mark_note: string;
  offers: { id: string; source: string; url: string; price: number | null }[];
}

export interface Meta {
  refreshing: boolean;
  checked: number;
  new_homes: number | null;
  last_refresh: string | null;
  neighborhoods: string[];
  sources: {
    name: string;
    label: string;
    enabled: boolean;
    count: number;
    ok: boolean | null;
    message: string;
  }[];
}

export interface Filters {
  q: string;
  kind: string[];
  neighborhood: string[];
  source: string[];
  beds: string[];
  price_min: string;
  price_max: string;
  baths_min: string;
  bart_max_m: string;
  sqft_min: string;
  max_age_days: string;
  feature: string[];
  hide_low: boolean;
  pets: boolean;
  view: "all" | "saved" | "hidden";
  sort: string;
}

export const EMPTY: Filters = {
  q: "",
  kind: [],
  neighborhood: [],
  source: [],
  beds: [],
  price_min: "",
  price_max: "",
  baths_min: "",
  bart_max_m: "",
  sqft_min: "",
  max_age_days: "",
  feature: [],
  hide_low: false,
  pets: false,
  view: "all",
  sort: "newest",
};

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
  return filters as unknown as Filters;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status})`);
  }
  return response.json();
}

export function getListings(filters: Filters, near: Point | null, signal: AbortSignal) {
  const params = toQuery(filters);
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lng", String(near.lng));
  } else if (filters.sort === "distance") {
    params.delete("sort");
  }
  return request<{ total: number; listings: Listing[] }>(`/api/listings?${params}`, { signal });
}

export const getMeta = () => request<Meta>("/api/meta");
export const startRefresh = () => request("/api/refresh", { method: "POST" });
export const setMark = (id: string, status: Status, note: string) =>
  request(`/api/marks/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, note }),
  });
