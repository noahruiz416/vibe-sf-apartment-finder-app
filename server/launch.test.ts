// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { browser, isRunning, open, stop } from "./launch";
import { backup } from "./storage";
import { webServer } from "./web";

const temporary = () => mkdtempSync(join(tmpdir(), "vibe-"));

async function serve(page: string, stopServer = async () => {}) {
  const folder = temporary();
  writeFileSync(join(folder, "index.html"), page);
  const server = webServer(new Map([["stopServer", stopServer]]), folder);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { server, port: (server.address() as AddressInfo).port };
}

test("a backup copies every data file, and only the last five stay", async () => {
  const folder = temporary();
  writeFileSync(join(folder, "marks.json"), '{"a":1}');
  writeFileSync(join(folder, "vibe.log"), "log");
  mkdirSync(join(folder, "backups"));
  writeFileSync(join(folder, "backups/mine.txt"), "keep");
  const copies: string[] = [];
  for (let day = 1; day <= 7; day++) copies.push(await backup(folder, new Date(Date.UTC(2030, 0, day))));
  expect(readdirSync(copies[6])).toEqual(["marks.json"]);
  expect(readFileSync(join(copies[6], "marks.json"), "utf8")).toBe('{"a":1}');
  expect(readdirSync(join(folder, "backups")).map((name) => join(folder, "backups", name)).sort())
    .toEqual([...copies.slice(2), join(folder, "backups/mine.txt")]);
});

test("stop ends Vibe, and leaves another program on the port alone", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const vibe = await serve("<title>Vibe: San Francisco apartments</title>", async () => { setTimeout(() => { vibe.server.close(); vibe.server.closeAllConnections(); }, 50); });
  await stop(vibe.port);
  expect(await isRunning(vibe.port)).toBe(false);
  const asked = vi.fn(async () => {});
  const other = await serve("<title>Something else</title>", asked);
  await stop(other.port);
  expect(asked).not.toHaveBeenCalled();
  expect(log).toHaveBeenLastCalledWith("Vibe is not running.");
  other.server.close();
  vi.restoreAllMocks();
});

test("open reports why the server did not start", async () => {
  const { server, port } = await serve("<title>Something else</title>");
  await expect(open(port, [process.execPath, "-e", "console.error('Port is busy'); process.exit(1)"], temporary(), false)).rejects.toThrow("Port is busy");
  server.close();
});

test("the browser command for each system", () => {
  const url = "http://localhost:8000";
  expect(browser("darwin", url)).toEqual(["open", [url]]);
  expect(browser("win32", url)).toEqual(["cmd", ["/c", "start", "", url]]);
  expect(browser("linux", url)).toEqual(["xdg-open", [url]]);
});
