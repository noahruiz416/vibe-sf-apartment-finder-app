// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { apiPort } from "./port";
import { type Method, webServer } from "./web";

const root = mkdtempSync(join(tmpdir(), "vibe-"));
mkdirSync(join(root, "dist"));
writeFileSync(join(root, "dist/index.html"), "<p>Vibe</p>");
writeFileSync(join(root, ".env"), "secret");
const called: unknown[][] = [];
const setMark: Method = async (...args) => { called.push(args); return "done"; };
const server = webServer(new Map([["setMark", setMark]]), join(root, "dist"));
let port = 0;
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());

/** `fetch` does not let a test choose the host name, and tidies the path. */
const send = (path: string, { method = "GET", headers = {}, body = "" }: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((done, fail) => {
    const sent = request({ host: "127.0.0.1", port, path, method, headers: { Host: `localhost:${port}`, ...headers } }, (reply) => {
      let text = "";
      reply.on("data", (chunk) => (text += chunk)).on("end", () => done({ status: reply.statusCode!, text, headers: reply.headers }));
    });
    sent.on("error", fail).end(body);
  });
const json = { "Content-Type": "application/json" };

test("the interface can call the engine", async () => {
  expect(await send("/api/setMark", { method: "POST", headers: json, body: '["a:1","saved",""]' })).toMatchObject({ status: 200, text: '{"result":"done"}' });
  expect(called.splice(0)).toEqual([["a:1", "saved", ""]]);
  expect(await send("/api/setMark", { method: "POST", headers: json, body: "{" })).toMatchObject({ status: 400 });
});

test("other websites cannot reach it", async () => {
  const body = '["a:1","hidden",""]';
  // DNS rebinding: a name that the attacker owns, pointed at this computer
  for (const Host of ["evil.example", "localhost.evil.example", "evil.example:8000", "127.0.0.1.evil.example"])
    expect(await send("/api/setMark", { method: "POST", headers: { ...json, Host }, body })).toMatchObject({ status: 403 });
  // What a form or a simple request can send without asking first
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", "text/plain; application/json"])
    expect(await send("/api/setMark", { method: "POST", headers: { "Content-Type": type }, body })).toMatchObject({ status: 404 });
  expect(await send("/api/setMark?x=1")).toMatchObject({ status: 404 });
  // Asking first gets no permission
  const asked = await send("/api/setMark", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
  expect(Object.keys(asked.headers).filter((name) => name.startsWith("access-control"))).toEqual([]);
  expect(called).toEqual([]);
});

test("serves the interface and nothing around it, and only its own scripts may run", async () => {
  const page = await send("/?q=x");
  expect(page).toMatchObject({ status: 200, text: "<p>Vibe</p>" });
  expect(page.headers["content-security-policy"]).toMatch(/script-src 'self';.*frame-ancestors 'none'/);
  for (const path of ["/../.env", "/%2e%2e/.env", "/..%2f.env", "/.%2e/.env", "/..\\.env", "/api/constructor"])
    expect(await send(path)).toMatchObject({ status: 404 });
});

test("the local API and development proxy share a numeric port", () => {
  expect(apiPort(undefined)).toBe(8000);
  expect(apiPort("")).toBe(8000);
  expect(apiPort("8123")).toBe(8123);
  for (const invalid of ["0", "-1", "1.5", "65536", "invalid"]) {
    expect(() => apiPort(invalid)).toThrow("VIBE_PORT");
  }
});
