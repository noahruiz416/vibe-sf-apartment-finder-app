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
    const least = (values: (number | null | undefined)[]) => {
      const known = values.filter((v): v is number => Boolean(v));
      return known.length ? Math.min(...known) : null;
    };
    return listing({
      source: "rentdotcom",
      external_id: `${raw.id}-${option.beds}`,
      url: `https://www.rent.com${raw.urlPathname}`,
      title: raw.name || raw.address,
      price_min: toInt(option.prices?.low),
      price_max: toInt(option.prices?.high),
      beds_min: option.beds,
      baths: least(plans.map((p: Json) => p.bathCount)),
      sqft: least(plans.map((p: Json) => p.sqFtRange?.min)),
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
