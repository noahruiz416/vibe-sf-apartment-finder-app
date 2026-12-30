// @vitest-environment node
import { expect, test } from "vitest";
import { Crime } from "./crime";
import { type LatLng, Neighborhoods } from "./geo";

const box = (name: string, west: number, east: number) => ({
  properties: { nhood: name },
  geometry: { type: "Polygon", coordinates: [[[west, 37.74], [east, 37.74], [east, 37.78], [west, 37.78], [west, 37.74]]] },
});
const hoods = new Neighborhoods({ features: [box("Testville", -122.45, -122.4), box("Golden Gate Park", -122.5, -122.45)] });
const many = (n: number, at: LatLng) => Array.from({ length: n }, () => at);

test("more reports mean a higher level, which fades with distance", () => {
  const crime = new Crime([...many(50, [37.76, -122.41]), ...many(5, [37.76, -122.44])], hoods);
  const [busy, beside, few, none] = [[37.76, -122.41], [37.76, -122.4135], [37.76, -122.44], [37.745, -122.425]].map(([lat, lng]) => crime.level(lat, lng)!);
  expect(busy).toBeGreaterThanOrEqual(99);
  expect(beside).toBeLessThan(busy);
  expect(few).toBeLessThan(beside);
  expect(none).toBe(0);
  expect(crime.level(38.5, -121.5)).toBeNull();
});

test("the map leaves out water, shows parks and does not compare with them", () => {
  const crime = new Crime(many(9, [37.76, -122.41]), hoods);
  const map = crime.map();
  expect(map.levels).toHaveLength(map.rows * map.cols);
  const at = (lat: number, lng: number) =>
    map.levels[Math.floor(((lat - map.south) / (map.north - map.south)) * map.rows) * map.cols + Math.floor(((lng - map.west) / (map.east - map.west)) * map.cols)];
  expect(at(37.71, -122.41)).toBe(-1);
  expect(at(37.76, -122.48)).toBe(0);
  expect(at(37.76, -122.41)).toBe(crime.level(37.76, -122.41));
  // Without the park, the same reports cover a larger share of the city.
  const alone = new Crime(many(9, [37.76, -122.41]), new Neighborhoods({ features: [box("Testville", -122.45, -122.4)] }));
  expect(alone.level(37.76, -122.413)).toBe(crime.level(37.76, -122.413));
});
