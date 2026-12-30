// @vitest-environment jsdom
/** The parts of a refresh that decide how long it takes. All listings here are invented. */
import { expect, test, vi } from "vitest";
import { Engine } from ".";
import { otherUnit, sameStreet, streetKey, unitOf } from "./address";
import { groupDuplicates } from "./duplicates";
import { meters } from "./geo";
import { Client, HttpError, type Transport } from "./http";
import { EMPTY, listing, type Raw, type Row } from "./model";
import { emptyResult, type Source } from "./sources/base";
import { downloadTenants, Tenants } from "./tenants";

const HOODS = { features: [{ properties: { nhood: "Testville" }, geometry: { type: "Polygon", coordinates: [[[-122.6, 37.6], [-122.3, 37.6], [-122.3, 37.9], [-122.6, 37.9], [-122.6, 37.6]]] } }] };
const make = (source: string, id: string, more: Partial<Raw> = {}) =>
  listing({ source, external_id: id, url: `https://example.com/${id}`, title: `Flat ${id}`, price_min: 3000, beds_min: 1, lat: 37.75, lng: -122.42, ...more });

/** The straightforward version, which compares every row with every group. */
function slowGroups(rows: Row[]) {
  const building = new Set(["apartmentlist", "avalonbay", "rentable", "rentdotcom"]);
  const words = (title: string) => (title.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).join(" ");
  const apart = (a: Row, b: Row) => otherUnit(unitOf(a.address), unitOf(b.address));
  const same = (a: Row, b: Row): boolean => {
    if (a.kind !== b.kind || a.beds_min !== b.beds_min || a.beds_max !== b.beds_max || apart(a, b)) return false;
    const [x, y] = [streetKey(a.address), streetKey(b.address)];
    if (x && y && !sameStreet(x, y)) return false;
    if (a.source !== b.source && building.has(a.source) && building.has(b.source)) return Boolean(x && y);
    if (!a.price_min || !b.price_min) return false;
    if (a.source === b.source)
      return a.price_min === b.price_min && (words(a.title) === words(b.title) || (a.source === "craigslist" && a.sqft === b.sqft &&
        ((a.image !== null && a.image === b.image) || (a.lat !== null && a.lat === b.lat && a.lng === b.lng && (a.sqft !== null || a.price_min % 5 !== 0)))));
    if (x && y) return Math.abs(a.price_min - b.price_min) <= 0.02 * a.price_min;
    return a.lat !== null && b.lat !== null && a.price_min === b.price_min && meters(a.lat, a.lng!, b.lat, b.lng!) <= 60;
  };
  const groups: Row[][] = [];
  const order = (r: Row) => `${r.first_seen} ${r.id}`;
  for (const row of [...rows].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    const group = groups.find((members) => members.some((m) => same(m, row)) && !members.some((m) => (m.source === row.source && !same(m, row)) || apart(m, row)));
    if (group) group.push(row);
    else groups.push([row]);
  }
  return new Map(groups.flatMap((group) => group.map((r) => [r.id, group[0].id])));
}

test("duplicates are the same as when every pair is compared", () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(all: T[]) => all[Math.floor(random() * all.length)];
  let merged = 0;
  for (let round = 0; round < 40; round++) {
    const rows = Array.from({ length: 80 }, (_, i) => {
      const source = pick(["craigslist", "craigslist", "rentdotcom", "rentable", "rentsfnow", "appfolio"]);
      return {
        ...make(source, String(i), {
          title: pick(["Sunny flat", "sunny  Flat!", "Big place"]), price_min: pick([null, 3000, 3000, 3040, 3599]), beds_min: pick([null, 0, 1]), beds_max: pick([1, 2]),
          address: pick([null, "12 Main", "12 Main St", "12 Main Street #3", "12 Main St Apt 4", "12 3rd", "12 3rd St", "12 3rd Ave", "12 Court St", "12 Court", "12 Park Avenue", "12 Park"]),
          lat: pick([null, 37.75, 37.7503]), sqft: pick([null, 700]), image: pick([null, "https://example.com/a.jpg"]),
        }),
        first_seen: `2030-01-0${1 + Math.floor(random() * 3)}`,
      } as Row;
    });
    const expected = slowGroups(rows);
    groupDuplicates(rows);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.group_id]))).toEqual(Object.fromEntries(expected));
    merged += rows.filter((r) => r.group_id !== r.id).length;
  }
  expect(merged).toBeGreaterThan(500);
});

const quiet: Transport = async (url) => ({ status: 200, url, text: JSON.stringify(url.includes("geojson") ? HOODS : []) });
function engineWith(sources: Source[]) {
  const files = new Map<string, unknown>();
  return new Engine({
    read: async <T>(name: string) => (files.get(name) ?? null) as T | null,
    write: async (name, value) => void files.set(name, JSON.parse(JSON.stringify(value))),
  }, sources, () => new Client(0, quiet));
}

test("listings show before their own pages are read, and marks made meanwhile stay", async () => {
  let release = () => {};
  const reading = new Promise<void>((done) => { release = done; });
  const engine = engineWith([
    { name: "craigslist", label: "", fetch: async () => ({ ...emptyResult(), listings: [make("craigslist", "1")] }), details: async () => { await reading; return { baths: 2 }; } },
    { name: "appfolio", label: "", fetch: async () => ({ ...emptyResult(), listings: [make("appfolio", "2", { price_min: 2000 })] }) },
  ]);
  const refresh = engine.refresh();
  await vi.waitFor(async () => expect(await engine.getListings(EMPTY, null)).toHaveLength(2));
  await engine.setMark("craigslist:1", "saved", "call");
  release();
  expect(await refresh).toMatchObject({ listings: 2, added: 2, gone: 0, opened: 1 });
  expect((await engine.getListings({ ...EMPTY, view: "saved" }, null))[0]).toMatchObject({ baths: 2, mark_note: "call" });
});

test("the first refresh shows each site's homes while the slowest is still being read", async () => {
  let release = () => {};
  const slow = new Promise<void>((done) => { release = done; });
  const engine = engineWith([
    { name: "appfolio", label: "", fetch: async () => ({ ...emptyResult(), listings: [make("appfolio", "1"), make("appfolio", "2", { price_min: 2000, lat: null, lng: null, address: "1 Oak St, San Francisco" })] }) },
    { name: "rentable", label: "", fetch: async () => { throw new Error("down"); } },
    { name: "craigslist", label: "", fetch: async () => { await slow; return { ...emptyResult(), listings: [make("craigslist", "3", { price_min: 4000 })] }; } },
  ]);
  const refresh = engine.refresh();
  await vi.waitFor(async () => expect((await engine.getListings(EMPTY)).map((l) => l.id)).toEqual(["appfolio:1"])); // the other has no position yet
  expect((await engine.getMeta()).last_refresh).toBeNull(); // so an interrupted refresh starts over
  await engine.setMark("appfolio:1", "saved", "");
  release();
  expect(await refresh).toMatchObject({ listings: 3, added: 3, gone: 0 });
  expect((await engine.getListings({ ...EMPTY, view: "saved" })).map((l) => l.id)).toEqual(["appfolio:1"]);
  const [first] = (await engine.getListings(EMPTY)).filter((l) => l.id === "appfolio:1");
  expect(first.history).toHaveLength(1);
});

test("homes are only put together again when something changed", async () => {
  const engine = engineWith([{ name: "appfolio", label: "", fetch: async () => ({ ...emptyResult(), listings: [make("appfolio", "1")] }) }]);
  await engine.refresh();
  const [home] = await engine.getListings(EMPTY);
  expect((await engine.getListings(EMPTY))[0]).toBe(home);
  await engine.setMark("appfolio:1", "saved", "");
  expect((await engine.getListings(EMPTY))[0]).toMatchObject({ status: "saved" });
});

test("slow city records do not hold up the listings", async () => {
  let release = () => {};
  const slow = new Promise<void>((done) => { release = done; });
  const files = new Map<string, string>();
  const home = make("appfolio", "1", { address: "250 Main St, San Francisco, CA" });
  const engine = new Engine({ read: async (name) => JSON.parse(files.get(name) ?? "null"), write: async (name, value) => void files.set(name, JSON.stringify(value)) },
    [{ name: "appfolio", label: "", fetch: async () => ({ ...emptyResult(), listings: [home] }) }],
    () => new Client(0, async (url, options) => {
      if (!url.includes("5cei-gny5")) return quiet(url, options);
      await slow;
      return { status: 200, url, text: JSON.stringify([{ address: "200 Block Of Main Street", no_fault: true, notices: "2" }]) };
    }));
  const refresh = engine.refresh();
  await vi.waitFor(async () => expect(await engine.getListings(EMPTY, null)).toHaveLength(1));
  expect((await engine.getListings(EMPTY, null))[0].evictions).toBeFalsy();
  release();
  expect(await refresh).toMatchObject({ listings: 1, added: 1 });
  expect((await engine.getListings(EMPTY, null))[0].evictions).toEqual({ notices: 2, no_fault: 2 });
});

test("a site that refuses its listings' pages is remembered as refusing, and keeps its listings", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const engine = engineWith([{
    name: "craigslist", label: "", fetch: async () => ({ ...emptyResult(), listings: [make("craigslist", "1")] }),
    details: async () => { throw new HttpError(403, "example.com"); },
  }]);
  await engine.refresh();
  expect((await engine.getMeta()).sources[0]).toMatchObject({ ok: true, refused: true, count: 1, message: expect.stringContaining("stopped opening listings") });
  vi.restoreAllMocks();
});

test("reads what tenants pay from the Rent Board's inventory", async () => {
  const asked: string[] = [];
  const point = { coordinates: [-122.42, 37.75] };
  const rows = [
    { point, beds: "One-Bedroom", rent: "$2751-$3000", homes: "6" }, { point, beds: "1", rent: "$3001-$3250", homes: "3" }, { point, beds: "One-Bedroom", rent: "$7000+", homes: "2" },
    { point, beds: "One-Bedroom", rent: "$0 (no rent paid by the occupant)", homes: "50" }, { point, beds: "Garage", rent: "$251-$500", homes: "50" }, { beds: "Studio", rent: "$1001-$1250", homes: "50" },
  ];
  const client = new Client(0, async (url) => { asked.push(new URL(url).search); return { status: 200, url, text: JSON.stringify(rows) }; });
  const found = await downloadTenants(client, new Date("2031-02-01T12:00:00Z"));
  expect(new URLSearchParams(asked[0]).get("$where")).toContain("submission_year='2030' AND occupancy_type='Occupied by non-owner' AND occupancy_or_vacancy_date>='2028-02-01'");
  expect(found).toEqual([[37.75, -122.42, 1, 2750, 3000, 6], [37.75, -122.42, 1, 3000, 3250, 3], [37.75, -122.42, 1, 7000, null, 2]]);

  const tenants = new Tenants(found);
  const near = (more: Partial<Raw>) => tenants.near(make("craigslist", "1", more) as Row);
  expect(near({})).toEqual({ low: 2750, high: 3000, homes: 11 });
  expect(near({ lat: 37.7535 })).toMatchObject({ homes: 11 }); // about 390 m away, in another cell
  for (const more of [{ lat: 37.7545 }, { beds_min: 2 }, { beds_max: 2 }, { kind: "room" as const }, { lat: null }]) expect(near(more)).toBeNull();
  expect(new Tenants(found.slice(0, 1)).near(make("craigslist", "1") as Row)).toBeNull(); // too few homes
});
