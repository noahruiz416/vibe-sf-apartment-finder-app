/** Apartment List, via the cards on its search pages. */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, emptyResult, paginate, parseHtml, type Result, textOf } from "./base";

const URL = "https://www.apartmentlist.com/ca/san-francisco";

function parse(address: Element, images: Map<string, string>) {
  const where = textOf(address) ?? "";
  if (!/san francisco/i.test(where)) return null;
  const card = address.closest("section")!;
  const link = card.querySelector("h3 a")!;
  // The link's own text, without the "(opens in new tab)" inside it.
  const name = [...link.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join("").trim();
  const slug = link.getAttribute("href")!.split("/").at(-1)!;
  const texts = [...card.querySelectorAll("div, span")]
    .filter((n) => !n.querySelector("div"))
    .map((n) => textOf(n) ?? "");
  const price = toInt(texts.find((t) => /^\$[\d,]+/.test(t)));
  const sizes = texts.find((t) => /^(Studio|\d+ beds?)( • (Studio|\d+ beds?))*$/.test(t));
  const beds = sizes ? [...new Set(sizes.split(" • ").map((s) => (s === "Studio" ? 0 : toInt(s))))] : [null];
  const extras = texts.includes("Amenities") ? (texts[texts.indexOf("Amenities") + 1] ?? "") : "";
  const amenities = extras.split("+ more")[0].split(",").map((a) => a.trim()).filter(Boolean);
  // The card gives one starting price, which belongs to the smallest unit.
  return beds.map((size, i) =>
    listing({
      source: "apartmentlist",
      external_id: size === null ? slug : `${slug}-${size}`,
      url: `${URL}/${slug}`,
      title: name || where,
      price_min: i === 0 ? price : null,
      beds_min: size,
      address: where,
      image: images.get(name),
      pets: amenities.includes("Pet friendly") ? true : null,
      amenities,
      note: i > 0 && price ? `Smaller units here start at $${price.toLocaleString("en-US")}` : null,
    }),
  );
}

export function parsePage(html: string): Result {
  if (!html.includes("Apartments for Rent in San Francisco"))
    throw new Error("page layout changed: not a search page");
  const result = emptyResult();
  const page = parseHtml(html);
  // The page streams some card fragments late, in <div id="S:1f">, leaving a
  // <template id="P:1f"> where each belongs. Put them back, as the browser would.
  for (const slot of page.querySelectorAll('template[id^="P:"]')) {
    const fragment = page.getElementById(`S:${slot.id.slice(2)}`);
    if (fragment) slot.replaceWith(fragment);
  }
  const images = new Map<string, string>();
  for (const image of page.querySelectorAll("[data-card-gallery] img[title]")) {
    const title = image.getAttribute("title")!;
    if (!images.has(title)) images.set(title, image.getAttribute("src") ?? "");
  }
  const cards = [...page.querySelectorAll("address")].filter((a) => a.closest("section")?.querySelector("h3 a"));
  collect(result, cards, (address) => parse(address, images));
  return result;
}

export const fetch = (client: Client) =>
  paginate(client, (page) => (page > 1 ? `${URL}/page-${page}` : URL), 15, parsePage);
