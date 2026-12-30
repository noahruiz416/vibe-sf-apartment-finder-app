// @vitest-environment jsdom
/** The small city here is invented, except in the last test, which reads the files that ship with Vibe. */
import { expect, test } from "vitest";
import { Engine } from ".";
import { amenities, places } from "./amenities";
import { transit, Transit } from "./commute";
import { findPlace } from "./geocode";
import { Client } from "./http";
import { EMPTY, listing, type Place, type Row } from "./model";
import { search, toHomes } from "./search";

const at = (...stops: [number, number][]) => stops.flat().map((v) => Math.round(v * 1e5));
/** The A line runs north every 10 minutes, and the B line goes on to the east from a stop next to its last one. */
const CITY = new Transit({
  day: "2030-01-08",
  stops: at([37.70, -122.45], [37.74, -122.45], [37.78, -122.45], [37.7805, -122.45], [37.7805, -122.40]),
  lines: [["A", 10, [0, 1, 2], [20, 20]], ["B", 4, [3, 4], [24]]],
});
const place = (name: string, lat: number, lng: number): Place => ({ name, lat, lng });

test("adds up the walk, the average wait and the rides, and names the lines", () => {
  // 5 to wait and 20 on board
  expect(CITY.trip(37.70, -122.45, place("Work", 37.78, -122.45))).toEqual({ to: "Work", miles: 5.5, minutes: 25, lines: ["A"] });
  // The same, then 1 to change, 2 to wait and 12 on board
  expect(CITY.trip(37.70, -122.45, place("School", 37.7805, -122.40))).toMatchObject({ minutes: 40, lines: ["A", "B"] });
  // Nothing runs south.
  expect(CITY.trip(37.78, -122.45, place("Home", 37.70, -122.45))).toMatchObject({ minutes: null, lines: [] });
});

test("walks when that is faster, and gives only the distance when nothing goes there", () => {
  expect(CITY.trip(37.74, -122.45, place("Gym", 37.745, -122.45))).toEqual({ to: "Gym", miles: 0.3, minutes: 9, lines: [] });
  expect(CITY.trip(37.74, -122.45, place("Hometown", 38.58, -121.49))).toMatchObject({ minutes: null, lines: [], miles: expect.closeTo(78, 0) });
});

test("sorts by the first place, with homes that have no route last", () => {
  const home = (id: string, lat: number | null) => ({
    ...listing({ source: "appfolio", external_id: id, url: `https://example.com/${id}`, title: id, price_min: 3000, lat, lng: lat && -122.45 }),
    group_id: id, first_seen: "2030-01-01", last_seen: "2030-01-01", active: true,
  }) as Row;
  const homes = toHomes([home("far", 37.70), home("unknown", null), home("near", 37.74)], {}, {});
  const work = [place("Work", 37.78, -122.45), place("Gym", 37.70, -122.45)];
  const found = search(homes, { ...EMPTY, sort: "commute" }, work, CITY);
  expect(found.map((h) => h.title)).toEqual(["near", "far", "unknown"]);
  expect(found[0].trips.map((t) => t.to)).toEqual(["Work", "Gym"]);
  expect(found[2].trips).toEqual([]);
  expect(search(homes, { ...EMPTY, sort: "distance" }, work)[0]).toMatchObject({ title: "near", trips: [{ minutes: null }, { minutes: null }] });
});

test("counts places within a walk, and measures a park from its edge", () => {
  const found = amenities({ day: "", kinds: {
    cafe: [["Far", ...at([37.76, -122.45])], ["Near", ...at([37.7015, -122.45])], ["Nearer", ...at([37.7005, -122.45])]],
    park: [["Long Park", ...at([37.75, -122.45], [37.703, -122.45])]],
    library: [],
  } }, 37.70, -122.45);
  expect(found[0]).toMatchObject({ kind: "cafe", count: 2, nearest: [{ name: "Nearer", minutes: 1 }, { name: "Near", minutes: 3 }, { name: "Far" }] });
  expect(found[1]).toMatchObject({ kind: "park", count: 1, nearest: [{ name: "Long Park", minutes: 5 }] });
  expect(found[2]).toEqual({ kind: "library", count: 0, nearest: [] });
});

test("finds a place by what you type", async () => {
  const asked: URL[] = [];
  const client = new Client(0, async (url) => { asked.push(new URL(url)); return { status: 200, url, text: JSON.stringify([{ display_name: "1 Main St", lat: "37.7", lon: "-122.4" }]) }; });
  expect(await findPlace(client, " 1 Main St ")).toEqual([{ label: "1 Main St", lat: 37.7, lng: -122.4 }]);
  expect(asked[0].searchParams.get("q")).toBe("1 Main St");
});

test("the files that ship with Vibe work", async () => {
  const [lines, around] = [await transit(), amenities(await places(), 37.7599, -122.4148)]; // the Mission
  const downtown = lines.trip(37.7524, -122.4185, place("Work", 37.7894, -122.4013)); // from one BART station to another
  expect(downtown.lines).toEqual(["BART"]);
  expect(downtown.minutes).toBeGreaterThan(8);
  expect(downtown.minutes).toBeLessThan(18);
  expect(around.map((a) => a.kind)).toEqual(["park", "playground", "grocery", "corner", "cafe", "restaurant", "bar", "pharmacy", "gym", "laundry", "library"]);
  expect(around.find((a) => a.kind === "cafe")!.count).toBeGreaterThan(10);
  expect(await new Engine({ read: async () => null, write: async () => {} }, []).getAmenities("nothing")).toBeNull();
});
