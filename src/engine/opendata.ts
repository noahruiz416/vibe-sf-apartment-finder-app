/** Neighborhoods, transit stops, police reports and building records from the city. */
import { type Building, Buildings, downloadBuildings, downloadViolations, OPEN_DATA, type Violation } from "./buildings";
import type { LatLng } from "./geo";
import { type Client, withParams } from "./http";
import { downloadEvictions, downloadNoise, downloadProjects, Nearby } from "./nearby";
import type { Json } from "./sources/base";
import type { Storage } from "./storage";
import { downloadTenants, type Rented, Tenants } from "./tenants";

const DAY = 86_400_000;
/** Reports of theft, violence and damage. The rest, such as warrants, lost property and missing people, say little about an area. */
const CRIMES = [
  "Assault", "Robbery", "Homicide", "Rape", "Sex Offense", "Weapons Offense", "Weapons Carrying Etc", "Arson",
  "Burglary", "Larceny Theft", "Motor Vehicle Theft", "Motor Vehicle Theft?", "Malicious Mischief", "Vandalism",
];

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

  /** The Planning Department's 117 smaller areas, from its SF Find map. Their borders are approximate. */
  areas(): Promise<Json> {
    return this.cached("areas", 90, () =>
      this.client.json(withParams(`${OPEN_DATA}/gfpk-269f.geojson`, { $limit: 500 })),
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

  /** Null when the city cannot be reached, because unknown is not the same as none. */
  async buildings(): Promise<Buildings | null> {
    const buildings = this.cached<Building[]>("parcels", 90, () => downloadBuildings(this.client)).catch(() => null);
    const violations = this.cached<Violation[]>("cases", 3, () => downloadViolations(this.client)).catch(() => null);
    const [all, open] = await Promise.all([buildings, violations]);
    return all && new Buildings(all, open);
  }

  async tenants(): Promise<Tenants | null> {
    const rented = await this.cached<Rented[]>("tenants", 30, () => downloadTenants(this.client)).catch(() => null);
    return rented && new Tenants(rented);
  }

  async nearby(): Promise<Nearby> {
    return new Nearby(...await Promise.all([
      this.cached("evictions", 7, () => downloadEvictions(this.client)).catch(() => null),
      this.cached("noise", 7, () => downloadNoise(this.client)).catch(() => null),
      this.cached("projects", 7, () => downloadProjects(this.client)).catch(() => null),
    ]));
  }

  incidents(): Promise<LatLng[]> {
    const since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
    const query = {
      $select: "latitude,longitude",
      $where: `incident_date >= '${since}' AND latitude IS NOT NULL AND report_type_code = 'II' AND incident_category in(${CRIMES.map((c) => `'${c}'`).join()})`,
      $limit: 50000,
    };
    return this.cached("crimes", 3, () => this.points(withParams(`${OPEN_DATA}/wg3w-h783.json`, query)));
  }
}
