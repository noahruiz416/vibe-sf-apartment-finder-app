/** Access to the app's data: the engine itself on an iPhone, or the server that runs it. */
import { Capacitor } from "@capacitor/core";
import { ALERT_METHODS, type AlertApi } from "../shared/alerts";
import { CONTROL_METHODS, type ControlApi } from "../shared/control";
import { type Api, Engine, METHODS } from "../engine";

export const onDevice = Capacitor.isNativePlatform() || import.meta.env.VITE_ON_DEVICE === "1";

async function call(method: string, args: unknown[]) {
  const response = await fetch(`/api/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
    keepalive: method === "setMark", // a note is saved as the page closes, which would cancel the request
  }).catch(() => { throw new Error("Vibe isn't running on this computer. To start it, type vibe in a terminal"); });
  const { result, error } = await response.json().catch(() => ({ error: "Vibe's server isn't answering" }));
  if (error) throw new Error(error);
  return result;
}

const remote = (methods: readonly string[]) =>
  Object.fromEntries(methods.map((m) => [m, (...args: unknown[]) => call(m, args)])) as unknown;

export const api = onDevice ? (new Engine() as Api) : (remote(METHODS) as Api);
export const alerts = remote(ALERT_METHODS) as AlertApi;
export const control = remote(CONTROL_METHODS) as ControlApi;
