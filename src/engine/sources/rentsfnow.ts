/** RentSFNow, one of the city's biggest landlords, via the request its own search page makes. */
import type { Client } from "../http";
import { listing, type Raw, toInt } from "../model";
import { collect, emptyResult, paginate, parseHtml, type Result, textOf } from "./base";

const SITE = "https://www.rentsfnow.com";
const SEARCH = `${SITE}/wp-admin/admin-ajax.php`;

export function parsePage(html: string): Result {
  const result = emptyResult();
  collect(result, parseHtml(html).querySelectorAll(".searchListingContainer"), (node) => {
    const link = node.querySelector("a[href*='/apartments/rental/']")!.getAttribute("href")!;
    const facts = textOf(node.querySelector(".apartment-info")) ?? "";
    const name = textOf(node.querySelector("h2"))!; // 635 Ellis #103
    const beds = /(\d+)\s*bed/i.exec(facts)?.[1];
    return listing({
      source: "rentsfnow",
      external_id: link.split("/").filter(Boolean).at(-1)!,
      url: new URL(link, SITE).href,
      title: name,
      price_min: toInt(/\$[\d,]+/.exec(facts)?.[0]),
      beds_min: /studio/i.test(facts) ? 0 : beds ? Number(beds) : null,
      baths: Number(/([\d.]+)\s*bath/i.exec(facts)?.[1]) || null,
      address: `${name}, San Francisco, CA`,
      neighborhood: textOf(node.querySelector("h3")),
      image: node.querySelector(".show-for-print img")?.getAttribute("src"),
      pets: node.querySelector(".apartment-features .cat, .apartment-features .dog") ? true : null,
    });
  });
  return result;
}

export const fetch = (client: Client): Promise<Result> =>
  paginate(
    client,
    () => SEARCH,
    40,
    parsePage,
    (page) => `action=wpas_ajax_load&type=search&view=map&city=San+Francisco&page=${page}`,
  );

export async function details(client: Client, url: string): Promise<Partial<Raw>> {
  const page = parseHtml(await client.text(url));
  const text = textOf(page.body) ?? "";
  return { sqft: toInt(/([\d,]+)\s*sq ?ft/i.exec(text)?.[1]) };
}
