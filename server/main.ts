/** Runs Vibe on a computer: the web app (`open` in the background, `serve` in the foreground), a single refresh, the daily job, an update, or the MCP server. */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALERT_METHODS } from "../src/shared/alerts";
import { CONTROL_METHODS, type ControlApi } from "../src/shared/control";
import { Engine, METHODS } from "../src/engine";
import type { Listing } from "../src/engine/model";
import { SOURCES } from "../src/engine/sources";
import { Alerts } from "./alerts";
import { dataFolder, keepData } from "./dataFolder";
import { isRunning, open, refreshRunning, stop } from "./launch";
import { serveMcp } from "./mcp";
import { brief } from "./brief";
import { apiPort } from "./port";
import { rentcast } from "./rentcast";
import { lastingNode, parseTime, setDaily } from "./schedule";
import { backup, fileStorage, forget } from "./storage";
import { update } from "./update";
import { type Method, webServer } from "./web";

const SELF = fileURLToPath(import.meta.url); // build/main.js
const ROOT = resolve(SELF, "../..");
const DIST = join(ROOT, "dist");

try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  // the file is optional
}
// The sources parse HTML with it. Loading it takes a third of a second, so commands that parse nothing do without.
Object.defineProperty(globalThis, "DOMParser", {
  configurable: true,
  get() {
    const { JSDOM } = createRequire(import.meta.url)("jsdom") as typeof import("jsdom");
    const { DOMParser } = new JSDOM().window;
    Object.defineProperty(globalThis, "DOMParser", { value: DOMParser });
    return DOMParser;
  },
});

const PORT = apiPort(process.env.VIBE_PORT);
const data = dataFolder(ROOT, process.env.VIBE_DATA_DIR);
const key = process.env.RENTCAST_API_KEY;
// Roomies answers the iPhone app but refuses Node with a bot check, which we respect.
const sources = SOURCES.filter((s) => s.name !== "roomies");
const storage = fileStorage(data);
const sendAlerts = async () => {
  const sent = await alerts.check();
  if (sent) console.log(`Emailed you ${sent} ${sent === 1 ? "home" : "homes"}.`);
};
const engine = new Engine(storage, key ? [...sources, rentcast(key)] : sources, undefined, sendAlerts);
const alerts = new Alerts(storage, engine, process.env.VIBE_SMTP_URL || undefined);

const pick = (target: object, methods: readonly string[]): [string, Method][] =>
  methods.map((m) => [m, (target as Record<string, Method>)[m].bind(target)]);
const control: ControlApi = {
  saveProgress: () => engine.betweenSaves(() => backup(data)),
  // The delay lets the reply reach the browser first.
  stopServer: () => engine.betweenSaves(async () => { setTimeout(() => process.exit(0), 200); }),
};
const api = new Map([...pick(engine, METHODS), ...pick(alerts, ALERT_METHODS), ...pick(control, CONTROL_METHODS)]);
const getListings = api.get("getListings")!;
// A backup must not keep a password or a key that you deleted.
const deleteAlert = api.get("deleteAlert")!;
api.set("deleteAlert", async () => {
  await deleteAlert();
  await engine.betweenSaves(() => forget(data, "alert"));
});
const deleteAgent = api.get("deleteAgent")!;
api.set("deleteAgent", async (id) => {
  await deleteAgent(id);
  await engine.betweenSaves(() => forget(data, "agents", String(id)));
});
api.set("getListings", async (...args) => brief((await getListings(...args)) as Listing[]));

function serve() {
  webServer(api, DIST)
    .on("error", (error: NodeJS.ErrnoException) => {
      console.error(error.code === "EADDRINUSE"
        ? `Something is already using port ${PORT}, maybe Vibe itself: try http://localhost:${PORT}. To use another port, set VIBE_PORT=8001 in ${join(ROOT, ".env")}`
        : `Vibe could not start: ${error.message}`);
      process.exit(1);
    })
    .listen(PORT, "127.0.0.1", () => console.log(`Vibe is running at http://localhost:${PORT}`));
  const refresh = () => engine.refreshIfOld().catch(console.error);
  refresh();
  setInterval(refresh, 10 * 60_000);
}

async function refreshOnce() {
  // Two programs that save the same files would undo each other's changes.
  const running = await refreshRunning(PORT);
  if (running) {
    for (const s of running.sources) console.log(`${s.label}: ${s.ok ? s.count : "failed"}${s.message && ` (${s.message})`}`);
    return console.log("\nVibe was already running, so it refreshed its own listings.");
  }
  const { listings, homes, added, repriced, gone, placed, opened } = await engine.refresh();
  for (const s of (await engine.getMeta()).sources)
    console.log(`${s.label}: ${s.ok ? s.count : "failed"}${s.message && ` (${s.message})`}`);
  console.log(`\n${listings} listings: ${added} new, ${repriced} with a new rent. ${gone} are gone.
${placed} have a place on the map. Opened ${opened} for details.
Merged into ${homes} homes.`);
  await sendAlerts();
}

function schedule(time = "07:00") {
  const off = time === "off";
  const node = lastingNode(process.execPath);
  setDaily(off ? null : parseTime(time), [existsSync(node) ? node : process.execPath, SELF, "refresh"], join(data, "refresh.log"));
  console.log(off ? "Daily refresh removed." : `Listings will refresh daily at ${time}.`);
}

async function updateVibe() {
  const clone = await update(ROOT, argument, async () => existsSync(data) && backup(data));
  if (clone) console.log(await isRunning(PORT) ? "Vibe is updated, but the old version is still running. Stop it, then run: npm start" : "Vibe is updated. To start it, run: npm start");
}

const [command = "serve", argument] = process.argv.slice(2);
const commands: Record<string, () => unknown> = {
  serve,
  open: () => open(PORT, [process.execPath, SELF, "serve"], data),
  stop: () => stop(PORT),
  refresh: refreshOnce,
  schedule: () => schedule(argument),
  update: updateVibe,
  mcp: () => serveMcp(engine),
  // For the installer, which builds the new version in another folder before it replaces the old one
  "keep-data": () => keepData(resolve(argument), ROOT, process.env.VIBE_DATA_DIR),
};
try {
  if (!commands[command]) throw new Error(`Unknown command. Use one of: ${Object.keys(commands).join(", ")}`);
  await commands[command]();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
