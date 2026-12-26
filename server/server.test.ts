// @vitest-environment node
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cronLine, parseTime, plist } from "./schedule";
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

test("daily job formats", () => {
  expect(parseTime("7:05")).toEqual({ hour: 7, minute: 5 });
  expect(() => parseTime("25:00")).toThrow();
  const time = parseTime("07:05");
  expect(cronLine(time, ["node", "/it's/100%"], "/log")).toBe(
    `5 7 * * * 'node' '/it'\\''s/100\\%' >> '/log' 2>&1 # app.vibe.refresh`,
  );
  expect(plist(time, ["a&b"], "/log")).toContain("<string>a&amp;b</string>");
});
