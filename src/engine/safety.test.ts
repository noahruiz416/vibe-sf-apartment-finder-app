// @vitest-environment node
import { expect, test } from "vitest";
import data from "./bundled/safety.json";
import { NICKNAMES } from "./geo";
import { LEVELS, PARTS, safety } from "./safety";

test("every score and each of its parts is on the scale, and a higher score never has a lower level", () => {
  const all = [...Object.values(data.neighborhoods), ...Object.values(data.areas)].sort((a, b) => a.score - b.score);
  expect(all.length).toBeGreaterThan(130);
  for (const [i, home] of all.entries()) {
    for (const value of [home.score, ...PARTS.map(([key]) => home[key]).filter((v) => v !== null)]) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(99);
    }
    expect(LEVELS[home.level - 1]).toBeTruthy();
    if (i) expect(home.level).toBeGreaterThanOrEqual(all[i - 1].level);
  }
  // The names must be the ones that Vibe gives to homes
  for (const name of new Set(Object.values(NICKNAMES))) expect(safety({ neighborhood: name }), name).not.toBeNull();
});

test("a place without a score is unknown, not safe or unsafe", () => {
  for (const name of [null, "Presidio", "Golden Gate Park", "toString"]) expect(safety({ neighborhood: name, area: name })).toBeNull();
});

test("the smaller area counts first, and a home without one gets the score of its neighborhood", () => {
  expect(safety({ neighborhood: "Nob Hill", area: "Lower Nob Hill" })!.place).toBe("Lower Nob Hill");
  for (const area of [undefined, null, "Nowhere"]) expect(safety({ neighborhood: "Nob Hill", area })!.place).toBe("Nob Hill");
});
