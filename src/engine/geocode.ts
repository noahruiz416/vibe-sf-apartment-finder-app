/** Turns street addresses into coordinates. */
import { sameStreet, streetKey } from "./address";
import { OPEN_DATA } from "./buildings";
import type { LatLng } from "./geo";
import { type Client, withParams } from "./http";
import type { Raw } from "./model";
import type { Json } from "./sources/base";

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch";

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

/** The city's own address book. It knows new buildings the Census does not, but only takes exact street names. */
export async function askCity(client: Client, addresses: string[]): Promise<Map<string, LatLng>> {
  const wanted = addresses.flatMap((address) => {
    const key = streetKey(address);
    const [number, first, ...rest] = key?.split(" ") ?? [];
    return key && first ? [{ address, key, number, street: [/^\d[a-z]/.test(first) ? `0${first}` : first, ...rest].join(" ") }] : [];
  });
  const found = new Map<string, LatLng>();
  if (!wanted.length) return found;
  // The key has letters, digits and spaces only, so it cannot break out of the quotes.
  const where = wanted.map((w) => `(address_number=${w.number} and starts_with('${w.street.toUpperCase()}', street_name))`);
  const query = { $select: "address_number,street_name,street_type,latitude,longitude", $where: where.join(" or "), $limit: 5000 };
  const rows: Json[] = await client.json(withParams(`${OPEN_DATA}/3mea-di5p.json`, query));
  for (const row of rows) {
    const key = streetKey([row.address_number, row.street_name.replace(/^0/, ""), row.street_type].filter(Boolean).join(" "));
    for (const w of wanted) if (key && sameStreet(w.key, key)) found.set(w.address, [Number(row.latitude), Number(row.longitude)]);
  }
  return found;
}

/** A search result for a place you go to. */
export interface Found {
  label: string;
  lat: number;
  lng: number;
}

/** Looks up an address, a landmark or a city anywhere. OpenStreetMap allows this for searches that a person starts, up to one a second. */
export async function findPlace(client: Client, text: string): Promise<Found[]> {
  const rows: Json[] = await client.json(withParams("https://nominatim.openstreetmap.org/search", {
    q: text.trim().slice(0, 200), format: "jsonv2", limit: 5, "accept-language": "en",
    viewbox: "-123.1,38.4,-121.4,36.9", // prefers the Bay Area
  }));
  return rows.map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
}

/** The city answers HTTP 414 when a request is too long, which happens at about 190 addresses. */
const AT_ONCE = 100;

/** Fill in coordinates for listings that only have a street address. */
export async function locate(client: Client, listings: Raw[], known: Record<string, LatLng | null>) {
  const waiting = new Map<string, Raw[]>();
  for (const item of listings) {
    if (item.lat !== null || !/^\d/.test(item.address ?? "")) continue;
    // "165 Turk St. and 249 Eddy St., San Francisco": use the first address
    const [street, ...rest] = item.address!.split(",");
    const address = [street.split(/ and |#/)[0].trim(), ...rest].join(",");
    waiting.set(address, [...(waiting.get(address) ?? []), item]);
  }
  const missing = [...waiting.keys()].filter((address) => !(address in known));
  if (missing.length) {
    try {
      Object.assign(known, Object.fromEntries(await geocode(client, missing)));
    } catch (error) {
      console.warn("geocoding failed, will retry next time", error);
    }
  }
  const unknown = [...waiting.keys()].filter((address) => !known[address]);
  try {
    for (let i = 0; i < unknown.length; i += AT_ONCE)
      Object.assign(known, Object.fromEntries(await askCity(client, unknown.slice(i, i + AT_ONCE))));
  } catch (error) {
    console.warn("the city's address book failed, will retry next time", error);
  }
  for (const [address, items] of waiting)
    for (const item of items) [item.lat, item.lng] = known[address] ?? [null, null];
}
