/** SpareRoom rooms, via the data attributes on its result list. It gives no exact locations. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, emptyResult, paginate, parseHtml, textOf } from "./base";

const SITE = "https://www.spareroom.com";
const URL = `${SITE}/rooms-for-rent/san_francisco`;

function parse(node: Element) {
  const data = (name: string) => node.getAttribute(`data-listing-${name}`) ?? "";
  if (data("type") !== "offered" || !data("url").startsWith("/rooms-for-rent/san_francisco/")) return null;
  const image = node.querySelector(".listing-card__image-wrapper img")?.getAttribute("src") ?? "";
  const days = toInt(data("days-old"));
  const posted = days === null ? null : new Date(Date.now() - days * 86_400_000);
  posted?.setUTCHours(0, 0, 0, 0);
  return listing({
    source: "spareroom",
    external_id: data("id"),
    url: SITE + data("url"),
    title: data("title"),
    kind: "room",
    price_min: data("ad-rate-normalised-period") === "pcm" ? toInt(data("ad-rate-normalised")) : null,
    address: `${data("neighbourhood")}, San Francisco, CA ${data("postcode")}`.trim(),
    neighborhood: data("neighbourhood"),
    image: image.startsWith("//") ? `https:${image}` : image,
    posted_at: posted?.toISOString(),
    description: textOf(node.querySelector(".listing-card__short_description")),
    note: textOf(node.querySelector(".listing-card__bills-included"))?.includes("inc") ? "Bills included" : null,
  });
}

export const fetch = (client: Client) =>
  paginate(client, (page) => (page > 1 ? `${URL}/page${page}` : URL), 12, (html) => {
    const result = emptyResult();
    collect(result, parseHtml(html).querySelectorAll("li.listing-result"), parse);
    return result;
  });
