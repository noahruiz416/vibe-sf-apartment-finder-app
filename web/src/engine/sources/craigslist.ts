/** Craigslist, via the JSON its own search page loads. See vibe/sources/craigslist.py. */
import type { Kind } from "../../api";
import { type Client, withParams } from "../http";
import { listing } from "../model";
import { collect, emptyResult, type Json, type Result } from "./base";

const API = "https://sapi.craigslist.org/web/v8/postings/search/full";
// One response holds at most 360 posts, so apartments are fetched in price bands.
const SEARCHES: [string, Kind, Record<string, number>][] = [
  ["apa", "apartment", { max_price: 2199 }],
  ["apa", "apartment", { min_price: 2200, max_price: 2799 }],
  ["apa", "apartment", { min_price: 2800, max_price: 3499 }],
  ["apa", "apartment", { min_price: 3500, max_price: 4499 }],
  ["apa", "apartment", { min_price: 4500 }],
  ["sub", "sublet", {}],
  ["roo", "room", {}],
];

export function parse(item: Json[], decode: Json, kind: Kind) {
  const tags = new Map<number, Json[]>();
  for (const field of item) if (Array.isArray(field)) tags.set(field[0], field.slice(1));
  const title = item.filter((f) => typeof f === "string").at(-1) as string;
  const [place, lat, lng] = item[4].split("~");
  const hood = place.split(":")[2]; // location : description : neighborhood
  const image = tags.get(4)?.[0]?.split(":")[1];
  const [beds, sqft] = tags.get(5) ?? [];
  return listing({
    source: "craigslist",
    external_id: String(decode.minPostingId + item[0]),
    url: `https://www.craigslist.org/view/d/${tags.get(6)![0]}/${tags.get(13)![0]}`,
    title,
    kind,
    price_min: item[3] > 0 ? item[3] : null,
    beds_min: kind === "room" ? null : beds,
    sqft: sqft || null,
    lat: lat ? Number(lat) : null,
    lng: lng ? Number(lng) : null,
    neighborhood: hood ? decode.neighborhoods[Number(hood)] || null : null,
    image: image ? `https://images.craigslist.org/${image}_600x450.jpg` : null,
    posted_at: new Date((decode.minPostedDate + item[1]) * 1000).toISOString(),
  });
}

export async function fetch(client: Client): Promise<Result> {
  const result = emptyResult();
  for (const [category, kind, prices] of SEARCHES) {
    const query = { batch: "1-0-360-0-0", cc: "US", lang: "en", searchPath: `sfc/${category}`, ...prices };
    const { data } = await client.json(withParams(API, query));
    if ((data.totalResultCount ?? 0) > data.items.length) result.complete = false;
    collect(result, data.items as Json[][], (item) => parse(item, data.decode, kind));
  }
  return result;
}
