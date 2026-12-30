/** How the police reports around a spot compare with the rest of the city. */
import type { LatLng, Neighborhoods } from "./geo";

/** For the map: a grid of squares, row by row from the south-west corner. */
export interface CrimeMap {
  south: number;
  west: number;
  north: number;
  east: number;
  rows: number;
  cols: number;
  /** The percentage of the city with fewer reports, or -1 outside the city. */
  levels: number[];
}

const [SOUTH, WEST] = [37.7, -122.52];
const [LAT, LNG] = [0.0009, 0.00114]; // about 100 meters each
const [ROWS, COLS] = [152, 144];
/** A report counts most where it happened and fades out over about three times this many squares. */
const SPREAD = 2;
const REACH = SPREAD * 3;
/** Almost nobody lives in these, so comparing with them would make every street look bad. */
const PARKS = new Set(["Golden Gate Park", "Lincoln Park", "McLaren Park", "Presidio"]);

export class Crime {
  private density = new Float64Array(ROWS * COLS);
  /** The density of every square where people live, lowest first. */
  private sorted: Float64Array;
  private inside: boolean[];

  constructor(reports: LatLng[], hoods: Neighborhoods) {
    for (const [lat, lng] of reports) {
      const [y, x] = [(lat - SOUTH) / LAT - 0.5, (lng - WEST) / LNG - 0.5];
      for (let r = Math.max(0, Math.ceil(y - REACH)); r <= Math.min(ROWS - 1, y + REACH); r++)
        for (let c = Math.max(0, Math.ceil(x - REACH)); c <= Math.min(COLS - 1, x + REACH); c++)
          this.density[r * COLS + c] += Math.exp(-((r - y) ** 2 + (c - x) ** 2) / (2 * SPREAD ** 2));
    }
    const names = Array.from(this.density, (_, i) => hoods.find(SOUTH + (Math.floor(i / COLS) + 0.5) * LAT, WEST + ((i % COLS) + 0.5) * LNG));
    this.inside = names.map((name) => name !== null);
    this.sorted = this.density.filter((_, i) => names[i] !== null && !PARKS.has(names[i])).sort();
  }

  private rank(density: number): number {
    let [low, high] = [0, this.sorted.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.sorted[middle] < density) low = middle + 1;
      else high = middle;
    }
    return Math.round((100 * low) / (this.sorted.length || 1));
  }

  /** The percentage of the city with fewer reports nearby, or null off the map. */
  level(lat: number, lng: number): number | null {
    const [r, c] = [Math.floor((lat - SOUTH) / LAT), Math.floor((lng - WEST) / LNG)];
    return r < 0 || c < 0 || r >= ROWS || c >= COLS ? null : this.rank(this.density[r * COLS + c]);
  }

  map(): CrimeMap {
    return {
      south: SOUTH, west: WEST, north: SOUTH + ROWS * LAT, east: WEST + COLS * LNG, rows: ROWS, cols: COLS,
      levels: Array.from(this.density, (d, i) => (this.inside[i] ? this.rank(d) : -1)),
    };
  }
}
