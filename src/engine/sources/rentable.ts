/** Rentable (formerly Abodo), via the tiles on its search pages. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { byBedroom, collect, emptyResult, paginate, parseHtml, textOf } from "./base";

const SITE = "https://www.rentable.co";
const URL = `${SITE}/san-francisco-ca`;

function parse(tile: Element) {
  const link = tile.querySelector(".property-name a")!;
  const ordinals = (text: string | null) => text?.replace(/(\d)(St|Nd|Rd|Th)\b/g, (_, n, end) => n + end.toLowerCase()); // it writes "23Rd St"
  const address = ordinals(textOf(tile.querySelector(".property-address"))) ?? "";
  if (!/san francisco/i.test(address)) return null;
  const title = ordinals(textOf(link)) ?? address;
  // Some tiles leave the street out of the address but use it as the name.
  const street = address.replace(/,?\s*San Francisco, CA/i, "").trim() || (/^\d+ /.test(title) ? title : "");
  const image = tile.parentElement?.querySelector("amp-img")?.getAttribute("src");
  const path = link.getAttribute("href")!;
  const room = /per\s*room/i.test(tile.querySelector(".rent-types")?.textContent ?? "");
  // "Studio - 2 BR" or "1 - 3 BR" or "2 BR"
  const [low, high] = (/((?:studio|\d+)(?:\s*-\s*\d+)?)\s*(?:br|\||$)/i.exec(textOf(tile.querySelector(".property-details-section")) ?? "")?.[1] ?? "")
    .split("-")
    .map((part) => (/studio/i.test(part) ? 0 : toInt(part)));
  const home = {
    source: "rentable",
    url: SITE + path,
    title,
    address: [street, "San Francisco, CA"].filter(Boolean).join(", "),
    image: image?.includes("/no-photo") ? null : image,
  };
  const id = path.split("/").at(-1)!;
  const price = toInt(textOf(tile.querySelector(".rent-range-item")));
  if (room) return listing({ ...home, external_id: id, kind: "room", price_min: price });
  const beds = low === null || low === undefined ? [null] : Array.from({ length: (high ?? low) - low + 1 }, (_, i) => low + i);
  return byBedroom(home, id, beds, price);
}

/**
 * The site shuffles its homes between pages, so every visit misses some that are still for rent.
 * Never call it complete: a home then has to be missing for days before it counts as gone.
 */
export const fetch = async (client: Client) => ({ ...(await search(client)), complete: false });

const search = (client: Client) =>
  paginate(client, (page) => (page > 1 ? `${URL}?page=${page}` : URL), 25, (html) => {
    const result = emptyResult();
    collect(result, parseHtml(html).querySelectorAll(".property-tile-info-container"), parse);
    return result;
  });
