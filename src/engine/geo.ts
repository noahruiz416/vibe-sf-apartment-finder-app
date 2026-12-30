/** Distances, neighborhoods and nearby points. */
import type { Json } from "./sources/base";


export type LatLng = [number, number];
export const BART: [string, number, number][] = [
  ["Embarcadero", 37.7929, -122.3971],
  ["Montgomery St", 37.7894, -122.4013],
  ["Powell St", 37.7844, -122.408],
  ["Civic Center", 37.7796, -122.4139],
  ["16th St Mission", 37.765, -122.4197],
  ["24th St Mission", 37.7524, -122.4185],
  ["Glen Park", 37.7331, -122.4338],
  ["Balboa Park", 37.7217, -122.4475],
];

/** Flat-earth distance: accurate to well under 1% across a single city. */
export function meters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const x = (lng2 - lng1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  return 6_371_000 * Math.hypot(x, (lat2 - lat1) * rad);
}

function inRing(lat: number, lng: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/** Common place names, mapped to the city's 41 neighborhoods. */
export const NICKNAMES: Record<string, string> = {
  soma: "South of Market", fidi: "Financial District/South Beach", embarcadero: "Financial District/South Beach",
  "rincon hill": "Financial District/South Beach", nopa: "Hayes Valley", "alamo square": "Hayes Valley", dogpatch: "Potrero Hill",
  castro: "Castro/Upper Market", haight: "Haight Ashbury", sunset: "Sunset/Parkside", "outer sunset": "Sunset/Parkside",
  "golden gate heights": "Inner Sunset", "central richmond": "Outer Richmond", "polk gulch": "Nob Hill", "anza vista": "Lone Mountain/USF",
  "mission district": "Mission", "mission terrace": "Outer Mission", "west portal": "West of Twin Peaks",
  "park merced": "Lakeshore", parkmerced: "Lakeshore", bayview: "Bayview Hunters Point", "bayview district": "Bayview Hunters Point",
  "silver terrace": "Bayview Hunters Point",
};

/** Point-in-polygon lookup over the city's 41 analysis neighborhoods, or over its smaller areas, which use another key. */
export class Neighborhoods {
  private shapes: { name: string; box: number[]; rings: number[][][] }[] = [];
  private names = new Map<string, string>();

  constructor(geojson: Json, key = "nhood") {
    for (const { properties, geometry } of geojson.features) {
      const full: string | undefined = properties[key];
      if (!full || !geometry) continue;
      // "Castro/Upper Market" is found by either name.
      for (const name of [full, ...full.split("/")]) this.names.set(name.toLowerCase(), full);
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      for (const rings of polygons as number[][][][]) {
        const xs = rings[0].map((p) => p[0]);
        const ys = rings[0].map((p) => p[1]);
        const box = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
        this.shapes.push({ name: full, box, rings });
      }
    }
  }

  named(name: string | null): string | null {
    const key = (name ?? "").trim().toLowerCase();
    return this.names.get(key) ?? this.names.get((NICKNAMES[key] ?? "").toLowerCase()) ?? null;
  }

  find(lat: number, lng: number): string | null {
    for (const { name, box: [south, north, west, east], rings } of this.shapes) {
      if (lat < south || lat > north || lng < west || lng > east) continue;
      if (inRing(lat, lng, rings[0]) && !rings.slice(1).some((hole) => inRing(lat, lng, hole))) return name;
    }
    return null;
  }
}

/** Buckets points into ~500 m cells for quick nearest and radius queries. */
export class PointGrid {
  private cells = new Map<string, LatLng[]>();

  constructor(points: LatLng[]) {
    for (const point of points) {
      const key = this.cell(point[0], point[1]).join();
      const cell = this.cells.get(key);
      if (cell) cell.push(point);
      else this.cells.set(key, [point]);
    }
  }

  get empty() {
    return this.cells.size === 0;
  }

  private cell(lat: number, lng: number) {
    return [Math.floor(lat / 0.005), Math.floor(lng / 0.005)];
  }

  /** Distances to every point in the surrounding 3x3 cells (all within ~440 m). */
  distances(lat: number, lng: number): number[] {
    const [row, col] = this.cell(lat, lng);
    const found: number[] = [];
    for (let r = row - 1; r <= row + 1; r++)
      for (let c = col - 1; c <= col + 1; c++)
        for (const [y, x] of this.cells.get(`${r},${c}`) ?? []) found.push(meters(lat, lng, y, x));
    return found;
  }
}
