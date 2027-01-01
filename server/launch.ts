/** Starts Vibe in the background and opens it in the browser, so that closing the terminal does not stop it. */
import { spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Meta } from "../src/engine/model";

const START_SECONDS = 30;
const STOP_SECONDS = 15;

/** Whether Vibe answers on this port. Another program may be using it. */
export const isRunning = (port: number) =>
  fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) })
    .then(async (reply) => (await reply.text()).includes("<title>Vibe"))
    .catch(() => false);

/** The command that opens an address in the default browser. */
export function browser(platform: string, url: string): [string, string[]] {
  if (platform === "darwin") return ["open", [url]];
  if (platform === "win32") return ["cmd", ["/c", "start", "", url]];
  return ["xdg-open", [url]];
}

/** `server` is the command that runs Vibe in the foreground. */
export async function open(port: number, server: string[], data: string, show = !process.env.VIBE_NO_BROWSER) {
  const url = `http://localhost:${port}`;
  if (!(await isRunning(port))) {
    mkdirSync(data, { recursive: true });
    const log = join(data, "vibe.log");
    const output = openSync(log, "w", 0o600);
    const child = spawn(server[0], server.slice(1), { detached: true, stdio: ["ignore", output, output], windowsHide: true });
    let ended = false;
    child.on("error", () => { ended = true; }).on("exit", () => { ended = true; });
    child.unref();
    const until = Date.now() + START_SECONDS * 1000;
    while (!(await isRunning(port))) {
      if (ended || Date.now() > until) throw new Error(readFileSync(log, "utf8").trim() || `Vibe did not start. See ${log}`);
      await sleep(200);
    }
  }
  console.log(`Vibe is running at ${url}\nYou can close this window. To stop Vibe, use Settings > Stop Vibe or run: vibe stop`);
  if (!show) return;
  const [command, args] = browser(process.platform, url);
  spawn(command, args, { detached: true, stdio: "ignore" }).on("error", () => console.log(`Open ${url} in your browser.`)).unref();
}

const call = (port: number, method: string) =>
  fetch(`http://127.0.0.1:${port}/api/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "[]" });

/** Lets the Vibe that is running refresh its listings, and waits for it. Returns null if none is running. */
export async function refreshRunning(port: number, pause = 2000): Promise<Meta | null> {
  if (!(await isRunning(port))) return null;
  const ask = async (method: string) => {
    const reply = await call(port, method);
    const { result, error } = (await reply.json()) as { result?: unknown; error?: string };
    if (!reply.ok) throw new Error(error ?? "Vibe could not refresh");
    return result;
  };
  await ask("startRefresh");
  let meta: Meta;
  while ((meta = (await ask("getMeta")) as Meta).refreshing) await sleep(pause);
  if (meta.problem) throw new Error(meta.problem);
  return meta;
}

export async function stop(port: number) {
  if (!(await isRunning(port))) return console.log("Vibe is not running.");
  const reply = await call(port, "stopServer");
  if (!reply.ok) throw new Error("Vibe could not stop. Press Ctrl+C in the window where it runs");
  const until = Date.now() + STOP_SECONDS * 1000;
  while (await isRunning(port)) {
    if (Date.now() > until) throw new Error("Vibe is still running. Try again in a minute");
    await sleep(200);
  }
  console.log("Vibe has stopped. Your data is saved.");
}
