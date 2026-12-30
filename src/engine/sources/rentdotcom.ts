/** Rent.com, via its server-rendered page data. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, embeddedJson, emptyResult, type Json, paginate } from "./base";

const URL = "https://www.rent.com/california/san-francisco-apartments";

/** One listing per bedroom count, so price and bedroom filters line up. */
function parse(raw: Json) {
  if ((raw.location.city ?? "").toLowerCase() !== "san francisco") return null;
  const amenities: string[] = raw.amenitiesHighlighted ?? [];
  return (raw.bedCountData ?? []).map((option: Json) => {
    const plans = (raw.floorPlans ?? []).filter((p: Json) => p.bedCount === option.beds);
    const known = (values: (number | null | undefined)[]) => values.filter((v): v is number => Boolean(v));
    const least = (values: number[]) => (values.length ? Math.min(...values) : null);
    const baths = known(plans.map((p: Json) => p.bathCount));
    return listing({
      source: "rentdotcom",
      external_id: `${raw.id}-${option.beds}`,
      url: `https://www.rent.com${raw.urlPathname}`,
      title: raw.name || raw.address,
      price_min: toInt(option.prices?.low),
      price_max: toInt(option.prices?.high),
      beds_min: option.beds,
      baths: least(baths),
      baths_max: baths.length ? Math.max(...baths) : null,
      sqft: least(known(plans.map((p: Json) => p.sqFtRange?.min))),
      // Sometimes "1830 Alemany Blvd unit 1830 Alemany Blvd., Unit 702, San Francisco"
      address: raw.addressFull?.replace(/^(\d+ )(.*?) unit \1/i, "$1").replace(/\bunit (?=unit\b)/i, ""),
      lat: raw.location.lat,
      lng: raw.location.lng,
      image: raw.photos?.[0] ? `https://i.rent.com/t_3x2_fixed_webp_md/${raw.photos[0].id}` : null,
      pets: amenities.includes("Pet Friendly") ? true : null,
      amenities,
      note: raw.dealsText,
    });
  });
}

export const fetch = (client: Client) =>
  paginate(client, (page) => (page > 1 ? `${URL}?page=${page}` : URL), 25, (html) => {
    const result = emptyResult();
    const data = embeddedJson(html, 'id="__NEXT_DATA__"');
    collect(result, data.props.pageProps.pageData.location.listingSearch.listings as Json[], parse);
    return result;
  });
