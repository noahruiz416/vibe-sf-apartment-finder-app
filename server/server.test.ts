// @vitest-environment node
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { cronLine, lastingNode, parseTime, plist } from "./schedule";
import { fileStorage } from "./storage";

test("files are private, and changes by another process are noticed", async () => {
  const folder = mkdtempSync(join(tmpdir(), "vibe-"));
  const [server, job] = [fileStorage(folder), fileStorage(folder)];
  expect(await server.read("x")).toBeNull();
  await server.write("x", { a: 1 });
  expect(await server.read("x")).toBe(await server.read("x"));
  await new Promise((done) => setTimeout(done, 10));
  await job.write("x", { a: 2 });
  expect(await server.read("x")).toEqual({ a: 2 });
  expect(statSync(join(folder, "x.json")).mode & 0o777).toBe(0o600);
});

test("many saves at once all finish", async () => {
  const folder = mkdtempSync(join(tmpdir(), "vibe-"));
  const storage = fileStorage(folder);
  await Promise.all(Array.from({ length: 20 }, (_, i) => storage.write("x", { a: i })));
  expect(await fileStorage(folder).read("x")).toHaveProperty("a");
});

test("daily job formats", () => {
  expect(lastingNode("/opt/homebrew/Cellar/node@24/24.1.0/bin/node")).toBe("/opt/homebrew/opt/node@24/bin/node");
  expect(lastingNode("/usr/local/bin/node")).toBe("/usr/local/bin/node");
  expect(parseTime("7:05")).toEqual({ hour: 7, minute: 5 });
  expect(() => parseTime("25:00")).toThrow();
  const time = parseTime("07:05");
  expect(cronLine(time, ["node", "/it's/100%"], "/log")).toBe(
    `5 7 * * * 'node' '/it'\\''s/100\\%' >> '/log' 2>&1 # app.vibe.refresh`,
  );
  expect(plist(time, ["a&b"], "/log")).toContain("<string>a&amp;b</string>");
});

test("a damaged file is set aside", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const folder = mkdtempSync(join(tmpdir(), "vibe-"));
  writeFileSync(join(folder, "marks.json"), '{"a":1}}');
  const storage = fileStorage(folder);
  expect(await storage.read("marks")).toBeNull();
  await storage.write("marks", { b: 2 });
  expect(await storage.read("marks")).toEqual({ b: 2 });
  expect(readFileSync(join(folder, "marks.damaged.json"), "utf8")).toBe('{"a":1}}');
  vi.restoreAllMocks();
});
