/** RentCast's official API. Its free plan allows 50 requests a month; a refresh uses up to 2. */
import { withParams } from "../src/engine/http";
import { listing, toInt } from "../src/engine/model";
import { collect, emptyResult, type Json, type Source } from "../src/engine/sources/base";

const API = "https://api.rentcast.io/v1/listings/rental/long-term";
const PAGE = 500;

const parse = (raw: Json) =>
  listing({
    source: "rentcast",
    external_id: raw.id,
    // RentCast has no public listing pages, so link to a search for the address.
    url: withParams("https://www.google.com/search", { q: `${raw.formattedAddress} for rent` }),
    title: raw.addressLine1 || raw.formattedAddress,
    price_min: toInt(raw.price),
    beds_min: raw.bedrooms,
    baths: raw.bathrooms,
    sqft: raw.squareFootage,
    address: raw.formattedAddress,
    lat: raw.latitude,
    lng: raw.longitude,
    posted_at: raw.listedDate,
  });

export const rentcast = (key: string): Source => ({
  name: "rentcast",
  label: "RentCast",
  async fetch(client) {
    const result = emptyResult();
    const query = { city: "San Francisco", state: "CA", status: "Active", limit: PAGE };
    for (const offset of [0, PAGE]) {
      const page: Json[] = await client.json(withParams(API, { ...query, offset }), { "X-Api-Key": key });
      collect(result, page, parse);
      if (page.length < PAGE) return result;
    }
    result.complete = false;
    return result;
  },
});
