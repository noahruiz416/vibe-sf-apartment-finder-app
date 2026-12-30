/** Shops, parks and other places near a home, from OpenStreetMap. Works on the device, when you open a listing. */
import { walk } from "./commute";
import { meters } from "./geo";

/** Made by scripts/city-data.py. Coordinates are in hundred-thousandths of a degree. A park has points along its edge. */
export interface Places {
  day: string;
  kinds: Record<string, [name: string, ...coordinates: number[]][]>;
}

export interface Amenity {
  kind: string;
  /** How many are within a walk of `WALK` minutes. */
  count: number;
  nearest: { name: string; minutes: number }[];
}

export const WALK = 10;
const SHOWN = 3;

export function amenities({ kinds }: Places, lat: number, lng: number): Amenity[] {
  return Object.entries(kinds).map(([kind, places]) => {
    const found = places.map(([name, ...at]) => {
      let distance = Infinity;
      for (let i = 0; i < at.length; i += 2) distance = Math.min(distance, meters(lat, lng, at[i] / 1e5, at[i + 1] / 1e5));
      return { name, minutes: walk(distance) };
    }).sort((a, b) => a.minutes - b.minutes);
    return {
      kind,
      count: found.filter((p) => p.minutes <= WALK).length,
      nearest: found.slice(0, SHOWN).map(({ name, minutes }) => ({ name, minutes: Math.max(1, Math.round(minutes)) })),
    };
  });
}

export const places = () => import("./bundled/places.json").then((file) => file.default as unknown as Places);
