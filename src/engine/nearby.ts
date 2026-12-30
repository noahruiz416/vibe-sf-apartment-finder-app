/** What the city records around a home: eviction notices on the block, noise complaints and large building projects. */
import { OPEN_DATA, streetName } from "./buildings";
import { type LatLng, PointGrid } from "./geo";
import { type Client, withParams } from "./http";
import type { Row } from "./model";
import type { Json } from "./sources/base";

export const EVICTION_YEARS = 3;
export const PROJECT_YEARS = 2;
const NOISE_RADIUS = 400;
const PROJECT_RADIUS = 100;
const LARGE = 250_000; // dollars. Smaller alterations are mostly kitchens, bathrooms and roofs

/** Street, the first number of the block, notices, and how many of them were for a reason other than the tenant. */
export type Evictions = [street: string, block: number, notices: number, no_fault: number];

const yearsAgo = (years: number) => {
  const day = new Date();
  day.setFullYear(day.getFullYear() - years);
  return day.toISOString().slice(0, 10);
};

/** These are extras, so a slow answer is not worth waiting for. The copy from last time is used instead. */
const ask = async (client: Client, dataset: string, query: Record<string, string>): Promise<Json[]> =>
  JSON.parse((await client.request(withParams(`${OPEN_DATA}/${dataset}.json`, { ...query, $limit: 50_000 }), { timeout: 20_000, retry: false })).text);

export async function downloadEvictions(client: Client): Promise<Evictions[]> {
  const rows = await ask(client, "5cei-gny5", {
    $select: "address,owner_move_in or ellis_act_withdrawal as no_fault,count(*) as notices",
    $where: `file_date>='${yearsAgo(EVICTION_YEARS)}'`,
    $group: "address,no_fault",
  });
  const blocks = new Map<string, Evictions>();
  for (const { address, no_fault, notices } of rows) {
    const [, number, name] = /^(\d+) block of (.+)$/i.exec(address ?? "") ?? [];
    if (!name) continue;
    const key = `${streetName(name)} ${number}`;
    const block = blocks.get(key) ?? [streetName(name), Number(number), 0, 0];
    block[2] += Number(notices);
    if (no_fault) block[3] += Number(notices);
    blocks.set(key, block);
  }
  return [...blocks.values()];
}

/** Places to about 10 m, each once. Otherwise one neighbor who calls every night makes a street look loud. */
const places = (points: LatLng[]): LatLng[] =>
  [...new Set(points.map((p) => p.map((n) => n.toFixed(4)).join()))].map((p) => p.split(",").map(Number) as LatLng);

export async function downloadNoise(client: Client): Promise<LatLng[]> {
  const rows = await ask(client, "vw6y-z8j6", {
    $select: "lat,long",
    $where: `service_name='Noise' AND lat IS NOT NULL AND requested_datetime>='${yearsAgo(1)}'`,
    $group: "lat,long",
  });
  return places(rows.map((r) => [Number(r.lat), Number(r.long)]));
}

/** New buildings, demolitions and large alterations that have a permit and are not finished. */
export async function downloadProjects(client: Client): Promise<LatLng[]> {
  const rows = await ask(client, "i98e-djp9", {
    $select: "location",
    // 1 and 2 are new buildings, 3 is an alteration that needed a review, and 6 is a demolition.
    $where: `status in('issued','reinstated') AND issued_date>='${yearsAgo(PROJECT_YEARS)}' AND location IS NOT NULL AND (permit_type in('1','2','6') OR (permit_type='3' AND revised_cost::number>=${LARGE}))`,
    $group: "location",
  });
  return places(rows.map((r) => [r.location.coordinates[1], r.location.coordinates[0]]));
}

type Facts = Pick<Row, "evictions" | "noise" | "noise_pct" | "projects">;

export class Nearby {
  private blocks: Map<string, Evictions> | null;
  private streets: Set<string>;
  private noise: PointGrid | null;
  private projects: PointGrid | null;

  /** Null means that the city did not answer, and there is no earlier copy. */
  constructor(evictions: Evictions[] | null, noise: LatLng[] | null, projects: LatLng[] | null) {
    this.blocks = evictions && new Map(evictions.map((e) => [`${e[0]} ${e[1]}`, e]));
    this.streets = new Set(evictions?.map(([street]) => street));
    this.noise = noise?.length ? new PointGrid(noise) : null;
    this.projects = projects?.length ? new PointGrid(projects) : null;
  }

  /** Adds the facts to every row. What the city did not answer stays as it was. */
  describe(rows: Row[]) {
    for (const row of rows) Object.assign(row, this.around(row));
    if (!this.noise) return;
    const sorted = rows.flatMap((r) => r.noise ?? []).sort((a, b) => a - b);
    const below = new Map<number, number>();
    sorted.forEach((n, i) => { if (!below.has(n)) below.set(n, i); });
    for (const row of rows) row.noise_pct = typeof row.noise === "number" ? Math.round((100 * below.get(row.noise)!) / sorted.length) : null;
  }

  private around({ address, lat, lng }: Row): Facts {
    const facts: Facts = {};
    // Craigslist often gives only a rough position, so a block or a building next door needs a street number.
    const [, number, name] = /^\s*(\d+)[a-z]?(?:\s*[-–]\s*\d+)?[a-z]?\s+([^,#]+)/i.exec(address ?? "") ?? [];
    if (this.blocks) {
      const street = name && streetName(name);
      const block = this.blocks.get(`${street} ${Math.floor(Number(number) / 100) * 100}`);
      // A street the city never mentions may only be spelled differently, so that is unknown and not zero.
      facts.evictions = street && this.streets.has(street) ? { notices: block?.[2] ?? 0, no_fault: block?.[3] ?? 0 } : null;
    }
    const within = (grid: PointGrid, radius: number) => grid.distances(lat!, lng!).filter((d) => d <= radius).length;
    if (this.noise) facts.noise = lat === null ? null : within(this.noise, NOISE_RADIUS);
    if (this.projects) facts.projects = lat === null || !name ? null : within(this.projects, PROJECT_RADIUS);
    return facts;
  }
}
