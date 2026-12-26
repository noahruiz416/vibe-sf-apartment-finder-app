/** Roomies.com rooms, via the schema.org data on its listing pages. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, emptyResult, type Json, paginate, parseHtml } from "./base";

const URL = "https://www.roomies.com/rooms/san-francisco-ca";

function items(html: string): Json[] {
  for (const script of parseHtml(html).querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(script.textContent!);
    if (data["@type"] === "CollectionPage") return data.mainEntity.itemListElement.map((e: Json) => e.item);
  }
  return [];
}

function parse(raw: Json) {
  const { about, offers } = raw;
  const monthly = (offers.priceSpecification?.unitCode ?? "MON") === "MON";
  return listing({
    source: "roomies",
    external_id: raw.url.split("/").at(-1),
    url: raw.url,
    title: raw.name.split("|")[0],
    kind: "room",
    price_min: monthly ? toInt(offers.price) : null,
    lat: about.latitude,
    lng: about.longitude,
    image: raw.image,
    posted_at: raw.datePosted,
    available: offers.availabilityStarts?.slice(0, 10),
    pets: about.petsAllowed,
    amenities: (about.amenityFeature ?? []).filter((a: Json) => a.value).map((a: Json) => a.name),
    description: raw.description,
  });
}

export const fetch = (client: Client) =>
  paginate(client, (page) => (page > 1 ? `${URL}?page=${page}` : URL), 12, (html) => {
    const result = emptyResult();
    collect(result, items(html), parse);
    return result;
  });
