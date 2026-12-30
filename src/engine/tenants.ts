/** What tenants pay, from the housing inventory that owners file with the San Francisco Rent Board every year. */
import { OPEN_DATA } from "./buildings";
import { meters } from "./geo";
import { type Client, withParams } from "./http";
import type { Row } from "./model";
import type { Json } from "./sources/base";

const INVENTORY = `${OPEN_DATA}/gdc7-dmcn.json`;
/** Older leases can be far below the market because of rent control, so only recent move-ins count. */
export const TENANT_YEARS = 3;
const RADIUS = 400;
const MIN_HOMES = 10; // fewest homes for a median worth showing

/** Middle of the block, bedrooms, the lowest and highest rent of the reported range, homes. The top range has no highest. */
export type Rented = [lat: number, lng: number, beds: number, low: number, high: number | null, homes: number];

const BEDS: Record<string, number> = { studio: 0, one: 1, two: 2, three: 3, four: 4 };
function bedrooms(text: string): number | null {
  const word = /^(studio|one|two|three|four)(-bedroom| bedroom|$)/i.exec(text.trim())?.[1].toLowerCase();
  return word ? BEDS[word] : /^[0-4]$/.test(text.trim()) ? Number(text) : null;
}

/** "$2751-$3000" is 2,750 to 3,000. A rent of $0 is somebody's relative or manager. */
function range(text: string): [number, number | null] | null {
  const [, low, high, more] = /^\$(\d+)(?:-\$(\d+)|(\+))$/.exec(text.trim()) ?? [];
  return high ? [Number(low) - 1, Number(high)] : more ? [Number(low), null] : null;
}

export async function downloadTenants(client: Client, now = new Date()): Promise<Rented[]> {
  // Owners file at the start of the year, so the newest year is incomplete for months. Take the fullest one.
  const [{ year }] = await client.json(withParams(INVENTORY, {
    $select: "submission_year as year,count(*) as homes", $group: "submission_year", $order: "homes desc", $limit: 1,
  }));
  const since = new Date(now);
  since.setFullYear(since.getFullYear() - TENANT_YEARS);
  const rows: Json[] = await client.json(withParams(INVENTORY, {
    $select: "point,bedroom_count as beds,monthly_rent as rent,count(*) as homes",
    $where: `submission_year='${Number(year)}' AND occupancy_type='Occupied by non-owner' AND occupancy_or_vacancy_date>='${since.toISOString().slice(0, 10)}' AND monthly_rent IS NOT NULL AND bedroom_count IS NOT NULL`,
    $group: "point,bedroom_count,monthly_rent",
    $limit: 100_000,
  }));
  return rows.flatMap((r): Rented[] => {
    const [beds, rent] = [bedrooms(r.beds), range(r.rent)];
    const [lng, lat] = r.point?.coordinates ?? [];
    return beds === null || !rent || !lat ? [] : [[lat, lng, beds, ...rent, Number(r.homes)]];
  });
}

const CELL = 0.005; // about 440 m from east to west, so the radius never leaves the cells around it
const cell = (degrees: number) => Math.floor(degrees / CELL);

export class Tenants {
  private cells = new Map<string, Rented[]>();

  constructor(rented: Rented[]) {
    for (const home of rented) {
      const key = `${home[2]} ${cell(home[0])} ${cell(home[1])}`;
      const known = this.cells.get(key);
      if (known) known.push(home);
      else this.cells.set(key, [home]);
    }
  }

  /** The range that holds the median rent of nearby homes with as many bedrooms. */
  near({ kind, lat, lng, beds_min, beds_max }: Row): NonNullable<Row["tenants"]> | null {
    if (lat === null || lng === null || beds_min === null || beds_min !== beds_max || kind === "room" || kind === "affordable") return null;
    const found: Rented[] = [];
    for (let y = cell(lat) - 1; y <= cell(lat) + 1; y++)
      for (let x = cell(lng) - 1; x <= cell(lng) + 1; x++)
        for (const home of this.cells.get(`${beds_min} ${y} ${x}`) ?? []) if (meters(lat, lng, home[0], home[1]) <= RADIUS) found.push(home);
    const homes = found.reduce((sum, home) => sum + home[5], 0);
    if (homes < MIN_HOMES) return null;
    let left = homes / 2;
    const [, , , low, high] = found.sort((a, b) => a[3] - b[3]).find((home) => (left -= home[5]) <= 0)!;
    return { low, high, homes };
  }
}
