/** Access to the app's data: the engine itself on an iPhone, or the server that runs it. */
import { Capacitor } from "@capacitor/core";
import { ALERT_METHODS, type AlertApi } from "./alerts";
import { type Api, Engine, METHODS } from "./engine";
import { EMPTY, type Filters } from "./engine/model";

export const onDevice = Capacitor.isNativePlatform() || import.meta.env.VITE_ON_DEVICE === "1";

async function call(method: string, args: unknown[]) {
  const response = await fetch(`/api/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
    keepalive: method === "setMark", // a note is saved as the page closes, which would cancel the request
  }).catch(() => { throw new Error("Vibe isn't running on this computer. Start it with npm start"); });
  const { result, error } = await response.json().catch(() => ({ error: "Vibe's server isn't answering" }));
  if (error) throw new Error(error);
  return result;
}

const remote = (methods: readonly string[]) =>
  Object.fromEntries(methods.map((m) => [m, (...args: unknown[]) => call(m, args)])) as unknown;

export const api = onDevice ? (new Engine() as Api) : (remote(METHODS) as Api);
export const alerts = remote(ALERT_METHODS) as AlertApi;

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
