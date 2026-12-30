// @vitest-environment jsdom
/** All records here are invented. */
import { expect, test } from "vitest";
import { Client } from "./http";
import { listing, type Raw, type Row } from "./model";
import { downloadEvictions, downloadNoise, downloadProjects, Nearby } from "./nearby";
import { OpenData } from "./opendata";

const row = (more: Partial<Raw> = {}) =>
  listing({ source: "appfolio", external_id: "1", url: "https://example.com/1", title: "Flat", address: "250 Main St, San Francisco, CA", lat: 37.75, lng: -122.42, ...more }) as Row;
const answering = (rows: unknown, asked: string[] = []) =>
  new Client(0, async (url) => { asked.push(new URL(url).searchParams.get("$where")!); return { status: 200, url, text: JSON.stringify(rows) }; });

test("counts eviction notices on the same block, and keeps unknown apart from none", async () => {
  const found = await downloadEvictions(answering([
    { address: "200 Block Of Main Street", no_fault: false, notices: "3" }, { address: "200 Block Of Main Street", no_fault: true, notices: "2" },
    { address: "0 Block Of 03rd Street", no_fault: false, notices: "1" }, { address: "Unknown", notices: "9" },
  ]));
  expect(found).toEqual([["main", 200, 5, 2], ["3rd st", 0, 1, 0]]);
  const about = (address: string | null, evictions: typeof found | null = found) => {
    const home = row({ address });
    new Nearby(evictions, null, null).describe([home]);
    return home.evictions;
  };
  expect(about("250 Main St #4, San Francisco, CA")).toEqual({ notices: 5, no_fault: 2 });
  expect(about("12 3rd St")).toEqual({ notices: 1, no_fault: 0 });
  expect(about("350 Main St")).toEqual({ notices: 0, no_fault: 0 });
  expect(about("12 3rd Ave")).toBeNull();
  expect(about("Main St near 2nd")).toBeNull();
  expect(about(null)).toBeNull();
  expect(about("250 Main St", null)).toBeUndefined();
});

test("counts a place with many noise complaints once", async () => {
  const noise = await downloadNoise(answering([{ lat: "37.750001", long: "-122.42" }, { lat: "37.750002", long: "-122.42" }, { lat: "37.7520", long: "-122.42" }, { lat: "37.7550", long: "-122.42" }]));
  expect(noise).toHaveLength(3);
  const homes = [row(), row({ lat: 37.7, address: null }), row({ lat: null })];
  new Nearby(null, noise, null).describe(homes);
  expect(homes.map((h) => [h.noise, h.noise_pct])).toEqual([[2, 50], [0, 0], [null, null]]);
});

test("counts large projects only around a home with a street number", async () => {
  const asked: string[] = [];
  const at = (lat: number) => ({ location: { coordinates: [-122.42, lat] } });
  const projects = await downloadProjects(answering([at(37.7505), at(37.7505), at(37.752)], asked));
  expect(asked[0]).toContain("revised_cost::number>=250000");
  const homes = [row(), row({ address: "Main St near 2nd" })];
  new Nearby(null, null, projects).describe(homes);
  expect(homes.map((h) => h.projects)).toEqual([1, null]);
});

test("a city that does not answer is asked once for each extra, and changes nothing", async () => {
  let asked = 0;
  const down = new Client(0, async (url) => { asked++; return { status: 503, url, text: "" }; });
  const home = { ...row(), noise: 7, noise_pct: 40, projects: 2, evictions: { notices: 1, no_fault: 0 } };
  (await new OpenData(down, { read: async () => null, write: async () => {} }).nearby()).describe([home]);
  expect(asked).toBe(3);
  expect(home).toMatchObject({ noise: 7, noise_pct: 40, projects: 2, evictions: { notices: 1, no_fault: 0 } });
});
