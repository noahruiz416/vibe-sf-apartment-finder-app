// @vitest-environment jsdom
/** Fetches the real sources to check that the parsers still work: npm run test:live */
import { expect, test } from "vitest";
import { Engine } from "./index";
import { USER_AGENT, Client, type Transport } from "./http";
import type { Storage } from "./storage";

const memory = (): Storage => {
  const files = new Map<string, string>();
  return {
    read: async (name) => JSON.parse(files.get(name) ?? "null"),
    write: async (name, value) => void files.set(name, JSON.stringify(value)),
  };
};
const node: Transport = async (url, { method, headers, body, timeout = 30_000 }) => {
  const reply = await fetch(url, {
    method,
    body,
    headers: { "User-Agent": USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  return { status: reply.status, url: reply.url, text: await reply.text() };
};

test("collects listings from every source", { timeout: 300_000 }, async () => {
  const storage = memory();
  const engine = new Engine(storage, () => new Client(1000, node));
  await engine.refresh();
  const meta = await engine.getMeta();
  console.table(meta.sources.map(({ name, count, ok, message }) => ({ name, count, ok, message })));
  const { rows } = (await storage.read<{ rows: { group_id: string; lat: number | null }[] }>("state"))!;
  console.log("homes", new Set(rows.map((r) => r.group_id)).size, "listings", rows.length, "unplaced", rows.filter((r) => r.lat === null).length);
  expect(meta.sources.every((s) => s.ok)).toBe(true);
});
