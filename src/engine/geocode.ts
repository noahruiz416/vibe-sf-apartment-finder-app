/** Turns street addresses into coordinates. */
import type { LatLng } from "./geo";
import type { Client } from "./http";
import type { Raw } from "./model";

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
  for (const [address, items] of waiting)
    for (const item of items) [item.lat, item.lng] = known[address] ?? [null, null];
}
