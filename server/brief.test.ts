// @vitest-environment node
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Listing } from "../src/engine/model";
import { brief } from "./brief";
import { fileStorage } from "./storage";

test("a list leaves long texts out, and a single home keeps them", () => {
  const home = { id: "1", description: "Long", history: [1], offers: [{ id: "1", history: [1] }] } as unknown as Listing;
  expect(brief([home, home])[0]).toMatchObject({ id: "1", description: null, history: [1], offers: [{ id: "1", history: [] }] });
  expect(brief([home])[0]).toBe(home);
  expect(home.description).toBe("Long");
});

test("a file is not parsed again after Vibe writes it, unless something else changes it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "vibe-"));
  const storage = fileStorage(folder);
  const value = { a: 1 };
  await storage.write("state", value);
  expect(await storage.read("state")).toBe(value);
  await new Promise((done) => setTimeout(done, 20));
  await writeFile(join(folder, "state.json"), '{"a":2}');
  expect(await storage.read("state")).toEqual({ a: 2 });
});
