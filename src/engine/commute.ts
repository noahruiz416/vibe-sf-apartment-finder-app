/** How long it takes by Muni, BART and Caltrain from a home to your places. Works on the device, so no one learns where you work. */
import { meters } from "./geo";
import type { Place, Trip } from "./model";

/** Made by scripts/city-data.py. Coordinates are in hundred-thousandths of a degree. */
export interface Timetable {
  /** The weekday it describes. */
  day: string;
  /** Latitude and longitude of each stop, one after the other. */
  stops: number[];
  /** Name, minutes between departures on a weekday morning, stops, and half minutes from each stop to the next. */
  lines: [name: string, every: number, stops: number[], hops: number[]][];
}

/** Streets are about a quarter longer than a straight line, and people walk about 80 m a minute. */
export const walk = (distance: number) => (distance * 1.25) / 80;
const TO_STOP = 1600; // farthest walk to or from a stop, in a straight line
const TO_CHANGE = 250; // the same between two stops
const LONGEST = 45; // minutes to walk instead
const RIDES = 4;
const CELL = 0.005; // degrees. At least 440 m

/** The best way on from a stop: how long, and the lines in order. */
interface Way {
  minutes: number;
  lines: string[];
}

export class Transit {
  private lat: Float64Array;
  private lng: Float64Array;
  private cells = new Map<number, number[]>();
  private changes: [stop: number, minutes: number][][];
  private plans = new Map<string, { ways: (Way | null)[]; trips: Map<string, Way | null> }>();

  constructor(private timetable: Timetable) {
    const count = timetable.stops.length / 2;
    this.lat = Float64Array.from({ length: count }, (_, i) => timetable.stops[2 * i] / 1e5);
    this.lng = Float64Array.from({ length: count }, (_, i) => timetable.stops[2 * i + 1] / 1e5);
    for (let i = 0; i < count; i++) {
      const key = this.cell(this.lat[i], this.lng[i]);
      const cell = this.cells.get(key);
      if (cell) cell.push(i);
      else this.cells.set(key, [i]);
    }
    this.changes = Array.from({ length: count }, (_, i) => this.near(this.lat[i], this.lng[i], TO_CHANGE));
  }

  get day() {
    return this.timetable.day;
  }

  private cell(lat: number, lng: number, y = 0, x = 0) {
    return (Math.floor(lat / CELL) + y) * 100_000 + Math.floor(lng / CELL) + x;
  }

  /** The stops within a distance, with the minutes to walk there. */
  private near(lat: number, lng: number, most: number): [number, number][] {
    const reach = Math.ceil(most / 440);
    const found: [number, number][] = [];
    for (let y = -reach; y <= reach; y++)
      for (let x = -reach; x <= reach; x++)
        for (const stop of this.cells.get(this.cell(lat, lng, y, x)) ?? []) {
          const distance = meters(lat, lng, this.lat[stop], this.lng[stop]);
          if (distance <= most) found.push([stop, walk(distance)]);
        }
    return found;
  }

  /** The best way to a place from every stop. Works backwards from the place, one ride at a time. */
  private plan(place: Place) {
    const count = this.lat.length;
    const ways: (Way | null)[] = Array(count).fill(null);
    // From the moment you get off at a stop: walk to the place, or change to another line.
    let off: (Way | null)[] = Array(count).fill(null);
    for (const [stop, minutes] of this.near(place.lat, place.lng, TO_STOP)) off[stop] = { minutes, lines: [] };
    for (let ride = 0; ride < RIDES; ride++) {
      const better = new Set<number>();
      for (const [name, every, stops, hops] of this.timetable.lines) {
        let best: Way | null = null; // from here if you are already on board
        for (let i = stops.length - 1; i >= 0; i--) {
          const stop = stops[i];
          let minutes: number = best ? best.minutes + hops[i] / 2 : Infinity;
          const now = ways[stop];
          // You wait half the time between departures, on average.
          if (best && minutes + every / 2 < (now?.minutes ?? Infinity)) {
            ways[stop] = { minutes: minutes + every / 2, lines: best.lines[0] === name ? best.lines : [name, ...best.lines] };
            better.add(stop);
          }
          const out = off[stop];
          if (out && out.minutes < minutes) best = { minutes: (minutes = out.minutes), lines: out.lines };
          else if (best) best = { minutes, lines: best.lines };
        }
      }
      if (!better.size) break;
      off = [...off];
      for (const stop of better)
        for (const [from, minutes] of this.changes[stop]) {
          const total = ways[stop]!.minutes + minutes;
          if (total < (off[from]?.minutes ?? Infinity)) off[from] = { minutes: total, lines: ways[stop]!.lines };
        }
    }
    return ways;
  }

  /** Null when no stop is close enough to one of the two. */
  private way(lat: number, lng: number, place: Place): Way | null {
    const key = `${place.lat},${place.lng}`;
    let plan = this.plans.get(key);
    if (!plan) {
      if (this.plans.size > 20) this.plans.clear();
      this.plans.set(key, (plan = { ways: this.plan(place), trips: new Map() }));
    }
    const from = `${lat},${lng}`;
    const known = plan.trips.get(from);
    if (known !== undefined) return known;
    const onFoot = walk(meters(lat, lng, place.lat, place.lng));
    let best: Way | null = onFoot <= LONGEST ? { minutes: onFoot, lines: [] } : null;
    for (const [stop, minutes] of this.near(lat, lng, TO_STOP)) {
      const way = plan.ways[stop];
      if (way && way.minutes + minutes < (best?.minutes ?? Infinity)) best = { minutes: way.minutes + minutes, lines: way.lines };
    }
    plan.trips.set(from, best);
    return best;
  }

  trip(lat: number, lng: number, place: Place): Trip {
    const way = this.way(lat, lng, place);
    return { ...flight(lat, lng, place), minutes: way && Math.max(1, Math.round(way.minutes)), lines: way?.lines ?? [] };
  }
}

/** Only the distance, for when there is no timetable. */
export const flight = (lat: number, lng: number, place: Place): Trip =>
  ({ to: place.name, miles: Math.round(meters(lat, lng, place.lat, place.lng) / 160.9344) / 10, minutes: null, lines: [] });

let loaded: Promise<Transit> | null = null;
/** Loaded when you first need it, because most of the app does not. */
export const transit = () =>
  (loaded ??= import("./bundled/transit.json").then((file) => new Transit(file.default as unknown as Timetable)));
