/** Runs Vibe on a computer: the web app, a single refresh, the daily job, or the MCP server. */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { ALERT_METHODS } from "../src/alerts";
import { Engine, METHODS } from "../src/engine";
import { SOURCES } from "../src/engine/sources";
import { Alerts } from "./alerts";
import { serveMcp } from "./mcp";
import { rentcast } from "./rentcast";
import { parseTime, setDaily } from "./schedule";
import { fileStorage } from "./storage";

const SELF = fileURLToPath(import.meta.url); // build/main.js
const ROOT = resolve(SELF, "../..");
const DIST = join(ROOT, "dist");
const PORT = 8000;
const MAX_BODY = 5_000_000;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml",
};

try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  // the file is optional
}
globalThis.DOMParser = new JSDOM().window.DOMParser; // the sources parse HTML with it

const data = resolve(ROOT, process.env.VIBE_DATA_DIR || "data");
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

type Method = (...args: unknown[]) => Promise<unknown>;
const pick = (target: object, methods: readonly string[]): [string, Method][] =>
  methods.map((m) => [m, (target as Record<string, Method>)[m].bind(target)]);
const api = new Map([...pick(engine, METHODS), ...pick(alerts, ALERT_METHODS)]);

async function body(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request.setEncoding("utf8")) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Error("Request too large");
  }
  return JSON.parse(text);
}

function serve() {
  createServer(async (request, response) => {
    const reply = (status: number, type: string, content: string | Buffer) =>
      response.writeHead(status, { "Content-Type": type, "X-Content-Type-Options": "nosniff" }).end(content);
    // There is no login, so other websites must not reach this. Refusing foreign host names stops
    // DNS rebinding, and requiring JSON makes browsers ask permission, which is never given.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")) return reply(403, "text/plain", "Forbidden");
    const path = new URL(request.url!, "http://localhost").pathname;
    if (path.startsWith("/api/")) {
      const method = api.get(path.slice("/api/".length));
      if (!method || request.method !== "POST" || request.headers["content-type"] !== "application/json")
        return reply(404, "text/plain", "Not found");
      try {
        const result = await method(...(await body(request)));
        return reply(200, "application/json", JSON.stringify({ result }));
      } catch (error) {
        return reply(400, "application/json", JSON.stringify({ error: (error as Error).message }));
      }
    }
    const file = join(DIST, path === "/" ? "index.html" : path); // the URL parser has removed any ".."
    const content = await readFile(file).catch(() => null);
    return content ? reply(200, TYPES[extname(file)] ?? "application/octet-stream", content) : reply(404, "text/plain", "Not found");
  })
    .on("error", (error) => {
      console.error(`Vibe could not start: ${error.message}`);
      process.exit(1);
    })
    .listen(PORT, "127.0.0.1", () => console.log(`Vibe is running at http://localhost:${PORT}`));
  const refresh = () => engine.refreshIfOld().catch(console.error);
  refresh();
  setInterval(refresh, 10 * 60_000);
}

async function refreshOnce() {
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
  setDaily(off ? null : parseTime(time), [process.execPath, SELF, "refresh"], join(data, "refresh.log"));
  console.log(off ? "Daily refresh removed." : `Listings will refresh daily at ${time}.`);
}

const [command = "serve", argument] = process.argv.slice(2);
const commands: Record<string, () => unknown> = {
  serve,
  refresh: refreshOnce,
  schedule: () => schedule(argument),
  mcp: () => serveMcp(engine),
};
try {
  if (!commands[command]) throw new Error(`Unknown command. Use one of: ${Object.keys(commands).join(", ")}`);
  await commands[command]();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
