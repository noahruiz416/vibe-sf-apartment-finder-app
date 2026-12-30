// @vitest-environment node
import { expect, test } from "vitest";
import data from "./bundled/safety.json";
import { NICKNAMES } from "./geo";
import { LEVELS, PARTS, safety } from "./safety";

test("every score and each of its parts is on the scale, and a higher score never has a lower level", () => {
  const all = Object.values(data.neighborhoods).sort((a, b) => a.score - b.score);
  expect(all.length).toBeGreaterThan(30);
  for (const [i, home] of all.entries()) {
    for (const value of [home.score, ...PARTS.map(([key]) => home[key])]) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(99);
    }
    expect(LEVELS[home.level - 1]).toBeTruthy();
    if (i) expect(home.level).toBeGreaterThanOrEqual(all[i - 1].level);
  }
  // The names must be the ones that Vibe gives to homes
  for (const name of new Set(Object.values(NICKNAMES))) expect(safety(name), name).not.toBeNull();
});

test("a place without a score is unknown, not safe or unsafe", () => {
  for (const name of [null, "Presidio", "Golden Gate Park", "toString"]) expect(safety(name)).toBeNull();
});
