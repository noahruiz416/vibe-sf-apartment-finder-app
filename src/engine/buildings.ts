/** What the city knows about a building: its age, its size and its open housing violations. */
import { type Client, withParams } from "./http";
import type { Listing, Row } from "./model";
import type { Json } from "./sources/base";

export const OPEN_DATA = "https://data.sf.gov/resource";
const TAX_ROLL = `${OPEN_DATA}/wv5m-vpq2.json`;
const VIOLATIONS = `${OPEN_DATA}/nbtm-fbw5.json`;
export const VIOLATION_YEARS = 3;

/** Street, lowest and highest number, year built, homes inside. */
export type Building = [street: string, low: number, high: number, built: number, units: number];
/** Street, number, open cases. */
export type Violation = [street: string, number: number, cases: number];

const SUFFIX = /^(street|st|avenue|ave?|boulevard|blvd|bl|drive|dr|road|rd|place|pl|court|ct|terrace|terr?|lane|ln|way|wy|alley|aly?|circle|cir|plaza|plz|square|sq|highway|hwy|unit|apt|suite|ste|and)$/;

/** "O'Farrell St" and "OFARRELL ST" are both "ofarrell"; "03RD" and "3rd" are both "3rd". */
export function streetName(text: string): string {
  const words = text.toLowerCase().replace(/['’.]/g, "").match(/[a-z0-9]+/g) ?? [];
  const end = words.findIndex((w, i) => i > 0 && SUFFIX.test(w));
  const name = words.slice(0, end < 0 ? undefined : end).join(" ").replace(/^0+/, "").replace(/^saint /, "st ");
  // There is both a 3rd St and a 3rd Ave, so numbers keep their suffix. Other names are used once.
  return /^\d/.test(name) ? `${name} ${(words[end] ?? "").slice(0, 2)}` : name;
}

export async function downloadBuildings(client: Client): Promise<Building[]> {
  const [{ year }] = await client.json(withParams(TAX_ROLL, { $select: "max(closed_roll_year) as year" }));
  const rows: Json[] = await client.json(withParams(TAX_ROLL, {
    $select: "property_location as place,year_property_built as built,number_of_units as units",
    $where: `closed_roll_year='${year}' AND number_of_units>=2 AND use_definition!='Commercial Misc'`,
    $limit: 60_000,
  }));
  return rows.flatMap((r): Building[] => {
    // "0556 0550 UNION               ST0000" is 550 to 556 Union St. One number leaves the first at 0000.
    const match = /^(\d{4}).(\d{4}).?\s*(.+?)(\s{2,}([A-Z]{2})|$)/.exec(r.place ?? "");
    const built = Number(r.built);
    if (!match || !(built > 1800)) return [];
    const [a, b] = [Number(match[1]), Number(match[2])];
    return [[streetName(`${match[3]} ${match[5] ?? ""}`), a ? Math.min(a, b) : b, Math.max(a, b), built, Number(r.units)]];
  });
}

export async function downloadViolations(client: Client): Promise<Violation[]> {
  const since = new Date();
  since.setFullYear(since.getFullYear() - VIOLATION_YEARS);
  const rows: Json[] = await client.json(withParams(VIOLATIONS, {
    $select: "street_number,street_name,street_suffix,count(distinct complaint_number) as cases",
    $where: `status='active' AND receiving_division='Housing Inspection Services' AND date_filed>'${since.toISOString().slice(0, 10)}'`,
    $group: "street_number,street_name,street_suffix",
    $limit: 50_000,
  }));
  return rows.filter((r) => r.street_name).map((r) => [streetName(`${r.street_name} ${r.street_suffix ?? ""}`), Number(r.street_number), Number(r.cases)]);
}

function byStreet<T extends [string, ...unknown[]]>(rows: T[]): Map<string, T[]> {
  const streets = new Map<string, T[]>();
  for (const row of rows) {
    const street = streets.get(row[0]);
    if (street) street.push(row);
    else streets.set(row[0], [row]);
  }
  return streets;
}

type Facts = Pick<Row, "built" | "units" | "violations">;

/** Finds buildings by address. Only buildings with two or more homes are in it. */
export class Buildings {
  private buildings: Map<string, Building[]>;
  private violations: Map<string, Violation[]>;
  private known: boolean;

  constructor(buildings: Building[], violations: Violation[] | null) {
    this.buildings = byStreet(buildings);
    this.violations = byStreet(violations ?? []);
    this.known = violations !== null;
  }

  find(address: string | null): Facts | null {
    const match = /^\s*(\d+)[a-z]?(?:\s*[-–]\s*\d+)?[a-z]?\s+([^,#]+)/i.exec(address ?? "");
    if (!match) return null;
    const number = Number(match[1]);
    const street = streetName(match[2]);
    const found = this.buildings.get(street)?.find(([, low, high]) => low <= number && number <= high && low % 2 === number % 2);
    if (!found) return null;
    const [, low, high, built, units] = found;
    const cases = (this.violations.get(street) ?? []).filter(([, n]) => low <= n && n <= high && n % 2 === low % 2);
    return { built, units, violations: this.known ? cases.reduce((sum, [, , n]) => sum + n, 0) : null };
  }
}

/**
 * San Francisco caps yearly increases in buildings with two or more homes that were finished before
 * June 13, 1979. The tax roll only has the year, so 1979 itself is left out.
 */
export const rentControlled = (l: Pick<Listing, "built" | "units" | "kind">) =>
  l.kind !== "affordable" && l.built !== null && l.built < 1979 && (l.units ?? 0) >= 2;
