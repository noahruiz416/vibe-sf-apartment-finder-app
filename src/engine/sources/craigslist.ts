/** Craigslist, via the JSON its own search page loads. */
import { type Client, HttpError, withParams } from "../http";
import { notHome } from "../terms";
import { bathsIn, bedsIn, clean, type Kind, listing, type Raw, toInt } from "../model";
import { collect, emptyResult, type Json, parseHtml, type Result, textOf } from "./base";

const API = "https://sapi.craigslist.org/web/v8/postings/search/full";
// One response holds at most 360 posts, so apartments are fetched in price bands.
const SEARCHES: [string, Kind, Record<string, number>][] = [
  ["apa", "apartment", { max_price: 2199 }],
  ["apa", "apartment", { min_price: 2200, max_price: 2799 }],
  ["apa", "apartment", { min_price: 2800, max_price: 3499 }],
  ["apa", "apartment", { min_price: 3500, max_price: 4499 }],
  ["apa", "apartment", { min_price: 4500, max_price: 5499 }],
  ["apa", "apartment", { min_price: 5500, max_price: 6999 }],
  ["apa", "apartment", { min_price: 7000, max_price: 9999 }],
  ["apa", "apartment", { min_price: 10_000 }],
  ["sub", "sublet", {}],
  ["roo", "room", {}],
];

function parse(item: Json[], decode: Json, kind: Kind) {
  const tags = new Map<number, Json[]>();
  for (const field of item) if (Array.isArray(field)) tags.set(field[0], field.slice(1));
  const title = item.filter((f) => typeof f === "string").at(-1) as string;
  const [place, lat, lng] = item[4].split("~");
  const hood = place.split(":")[2]; // location : description : neighborhood
  const image = tags.get(4)?.[0]?.split(":")[1];
  const [beds, sqft] = tags.get(5) ?? [];
  if (notHome(title, beds || null)) return null;
  return listing({
    source: "craigslist",
    external_id: String(decode.minPostingId + item[0]),
    url: `https://www.craigslist.org/view/d/${tags.get(6)![0]}/${tags.get(13)![0]}`,
    title,
    kind,
    price_min: item[3] > 0 ? item[3] : null,
    beds_min: kind === "room" ? null : (beds ?? bedsIn(title)),
    baths: kind === "room" ? null : bathsIn(title),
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
    if ((data.totalResultCount ?? 0) > data.items.length) {
      result.complete = false;
      result.warnings.push(`showed only ${data.items.length} of ${data.totalResultCount} posts in one price range`);
    }
    collect(result, data.items as Json[][], (item) => parse(item, data.decode, kind));
  }
  return result;
}

const DETAILS_LENGTH = 1200;

/** The post itself has the address, baths, pets, move-in date and description. */
export function parsePost(html: string): Partial<Raw> {
  const page = parseHtml(html);
  const facts = [...page.querySelectorAll(".attrgroup .attr")].map((n) => (textOf(n) ?? "").toLowerCase());
  const has = (pattern: RegExp) => facts.some((f) => pattern.test(f));
  const body = page.querySelector("#postingbody");
  body?.querySelector(".print-information")?.remove();
  const address = textOf(page.querySelector(".street-address"));
  const available = facts.find((f) => f.startsWith("available "))?.slice("available ".length);
  return {
    address: /^\d+\w? /.test(address ?? "") ? address : null,
    baths: Number(/([\d.]+)ba\b/.exec(facts.join(" "))?.[1]) || null,
    sqft: toInt(facts.map((f) => /^(\d+)ft/.exec(f)?.[1]).find(Boolean)),
    pets: has(/^(cats|dogs) are ok/) ? true : null,
    available: available ? available[0].toUpperCase() + available.slice(1) : null,
    // The rest say something the listing does not have, or are shown elsewhere.
    amenities: facts.filter((f) => /laundry|w\/d|parking|garage|carport|furnished|private|wheelchair|air cond|charging/.test(f) && !/^no |street parking|hookup/.test(f)),
    // Some posts pad the end with lone dots.
    description: clean(textOf(body)?.replace(/( \.){3,}/g, " "), DETAILS_LENGTH),
  };
}

export const details = async (client: Client, url: string) => parsePost(await client.text(url));

/** A removed post's page says "flagged for removal", "deleted by its author" or "expired". */
export async function flagged(client: Client, url: string): Promise<boolean | null> {
  try {
    await client.text(url);
    return null;
  } catch (error) {
    if (!(error instanceof HttpError) || ![404, 410].includes(error.status)) throw error;
    if (/flagged for removal/i.test(error.text)) return true;
    return /deleted by its author|has expired/i.test(error.text) ? false : null;
  }
}
