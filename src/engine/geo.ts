/** San Francisco geography and the open data used to describe a location. */
import { type Building, Buildings, downloadBuildings, downloadViolations, type Violation } from "./buildings";
import { type Client, withParams } from "./http";
import type { Json } from "./sources/base";
import type { Storage } from "./storage";

const OPEN_DATA = "https://data.sf.gov/resource";
const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch";
const DAY = 86_400_000;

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

/** Point-in-polygon lookup over the city's 41 analysis neighborhoods. */
export class Neighborhoods {
  private shapes: { name: string; box: number[]; rings: number[][][] }[] = [];
  private names = new Map<string, string>();

  constructor(geojson: Json) {
    for (const { properties, geometry } of geojson.features) {
      this.names.set(properties.nhood.toLowerCase(), properties.nhood);
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      for (const rings of polygons as number[][][][]) {
        const xs = rings[0].map((p) => p[0]);
        const ys = rings[0].map((p) => p[1]);
        const box = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
        this.shapes.push({ name: properties.nhood, box, rings });
      }
    }
  }

  named(name: string | null): string | null {
    return this.names.get((name ?? "").toLowerCase()) ?? null;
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

/** Downloads city datasets and keeps them on the device between refreshes. */
export class OpenData {
  constructor(
    private client: Client,
    private storage: Storage,
  ) {}

  private async cached<T>(name: string, days: number, load: () => Promise<T>): Promise<T> {
    const saved = await this.storage.read<{ at: number; value: T }>(name);
    if (saved && Date.now() - saved.at < days * DAY) return saved.value;
    try {
      const value = await load();
      await this.storage.write(name, { at: Date.now(), value });
      return value;
    } catch (error) {
      if (saved) return saved.value; // stale beats missing
      throw error;
    }
  }

  neighborhoods(): Promise<Json> {
    return this.cached("neighborhoods", 90, () =>
      this.client.json(withParams(`${OPEN_DATA}/j2bu-swwd.geojson`, { $limit: 200 })),
    );
  }

  private async points(url: string): Promise<LatLng[]> {
    const rows: Json[] = await this.client.json(url);
    return rows.filter((r) => r.latitude).map((r) => [Number(r.latitude), Number(r.longitude)]);
  }

  muniStops(): Promise<LatLng[]> {
    const query = { $select: "latitude,longitude", $limit: 10000 };
    return this.cached("muni", 30, () => this.points(withParams(`${OPEN_DATA}/i28k-bkz6.json`, query)));
  }

  /** Null when the city can't be reached, because unknown is not the same as none. */
  async buildings(): Promise<Buildings | null> {
    const buildings = this.cached<Building[]>("buildings", 90, () => downloadBuildings(this.client)).catch(() => null);
    const violations = this.cached<Violation[]>("violations", 3, () => downloadViolations(this.client)).catch(() => null);
    const [all, open] = await Promise.all([buildings, violations]);
    return all && new Buildings(all, open);
  }

  incidents(): Promise<LatLng[]> {
    const since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
    const query = {
      $select: "latitude,longitude",
      $where: `incident_date >= '${since}' AND latitude IS NOT NULL AND report_type_code = 'II'`,
      $limit: 50000,
    };
    return this.cached("incidents", 3, () => this.points(withParams(`${OPEN_DATA}/wg3w-h783.json`, query)));
  }
}

function csvRow(line: string): string[] {
  return [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((m) => m[1].replaceAll('""', '"'));
}

/** Look up many addresses in one request to the free US Census batch geocoder. */
export async function geocode(client: Client, addresses: string[]): Promise<Map<string, LatLng | null>> {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const csv = addresses
    .map((address, i) => {
      const zip = /\b\d{5}$/.exec(address)?.[0] ?? "";
      return [String(i), address.split(",")[0], "San Francisco", "CA", zip].map(quote).join(",");
    })
    .join("\r\n");
  const boundary = "----vibe-addresses";
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="benchmark"',
    "",
    "Public_AR_Current",
    `--${boundary}`,
    'Content-Disposition: form-data; name="addressFile"; filename="addresses.csv"',
    "Content-Type: text/csv",
    "",
    csv,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const reply = await client.request(CENSUS, {
    method: "POST",
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
    body,
    timeout: 60_000,
  });
  const found = new Map<string, LatLng | null>(addresses.map((a) => [a, null]));
  // Columns: id, input, Match/No_Match/Tie, exactness, matched address, "lng,lat", ...
  for (const row of reply.text.split(/\r?\n/).map(csvRow)) {
    if (row[2] !== "Match") continue;
    const [lng, lat] = row[5].split(",").map(Number);
    found.set(addresses[Number(row[0])], [lat, lng]);
  }
  return found;
}
