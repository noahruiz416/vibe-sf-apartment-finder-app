/** AvalonBay's San Francisco page, which also lists Equity Residential buildings. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, embeddedJson, emptyResult, type Json, type Result } from "./base";

const PAGE = "https://www.avaloncommunities.com/california/san-francisco-apartments/";

function parse(raw: Json) {
  const { address } = raw;
  if (address.city !== "San Francisco" || !raw.apartmentsAvailable) return null;
  // Prefer the total that includes required monthly fees.
  return Object.entries((raw.totalPrices ?? raw.prices).perBedroom)
    .filter(([, price]) => price)
    .map(([beds, price]) =>
      listing({
        source: "avalonbay",
        external_id: `${raw.communityId}-${beds}`,
        url: new URL(raw.url, PAGE).href.split("?")[0],
        title: raw.name,
        price_min: toInt(price),
        beds_min: Number(beds),
        address: `${address.addressLine1}, San Francisco, CA ${address.zip}`,
        lat: raw.coordinates.latitude,
        lng: raw.coordinates.longitude,
      }),
    );
}

export async function fetch(client: Client): Promise<Result> {
  const result = emptyResult();
  const data = embeddedJson(await client.text(PAGE), "Fusion.globalContent=");
  collect(result, data.communityResults.communities.items as Json[], parse);
  return result;
}
