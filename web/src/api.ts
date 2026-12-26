import { Capacitor } from "@capacitor/core";
import type { Agent, AgentInput, Message } from "./agents";
import type { Engine } from "./engine";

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

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** On the iPhone the app does everything itself. In a browser it asks the Python server. */
export const onDevice = Capacitor.isNativePlatform() || import.meta.env.VITE_ON_DEVICE === "1";
let engine: Promise<Engine> | null = null;
const local = () => (engine ??= import("./engine").then(({ Engine }) => new Engine()));

export async function getListings(filters: Filters, near: Point | null, signal: AbortSignal) {
  if (onDevice) {
    const result = await (await local()).getListings(filters, near);
    signal.throwIfAborted();
    return result;
  }
  const params = toQuery(filters);
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lng", String(near.lng));
  } else if (filters.sort === "distance") {
    params.delete("sort");
  }
  return request<{ total: number; listings: Listing[] }>(`/api/listings?${params}`, { signal });
}

export const getMeta = async (): Promise<Meta> =>
  onDevice ? (await local()).getMeta() : request("/api/meta");

export const startRefresh = async (): Promise<unknown> =>
  onDevice ? (await local()).startRefresh() : request("/api/refresh", { method: "POST" });

/** On the phone, refresh when the data is from yesterday. The server does this by itself. */
export const refreshIfOld = async () => (onDevice ? (await local()).refreshIfOld() : false);

export const setMark = async (id: string, status: Status, note: string): Promise<unknown> =>
  onDevice
    ? (await local()).setMark(id, status, note)
    : request(`/api/marks/${encodeURIComponent(id)}`, send("PUT", { status, note }));

export const getAgents = async (): Promise<Agent[]> =>
  onDevice ? (await local()).agents.list() : request("/api/agents");

export const putAgent = async (id: string, agent: AgentInput): Promise<unknown> =>
  onDevice ? (await local()).agents.put(id, agent) : request(`/api/agents/${id}`, send("PUT", agent));

export const deleteAgent = async (id: string): Promise<unknown> =>
  onDevice ? (await local()).agents.remove(id) : request(`/api/agents/${id}`, { method: "DELETE" });

export const askAgent = async (id: string, messages: Message[]): Promise<string> =>
  onDevice
    ? (await local()).agents.chat(id, messages)
    : (await request<{ reply: string }>(`/api/agents/${id}/chat`, send("POST", { messages }))).reply;
