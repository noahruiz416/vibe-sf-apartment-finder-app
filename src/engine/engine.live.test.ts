// @vitest-environment jsdom
/** Fetches the real sources to check that the parsers still work: npm run test:live */
import { expect, test } from "vitest";
import { Engine } from "./index";

test("collects listings from every source", { timeout: 300_000 }, async () => {
  const files = new Map<string, unknown>();
  const engine = new Engine({
    read: async <T>(name: string) => (files.get(name) ?? null) as T | null,
    write: async (name, value) => void files.set(name, value),
  });
  await engine.refresh();
  const { sources } = await engine.getMeta();
  console.table(sources);
  expect(sources.filter((s) => !s.ok)).toEqual([]);
});
