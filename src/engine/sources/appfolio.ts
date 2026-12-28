/** Local property managers whose vacancies are hosted on AppFolio. */
import { type Client, refused } from "../http";
import { listing, toInt } from "../model";
import { collect, emptyResult, message, parseHtml, type Result, textOf } from "./base";

export const MANAGERS = [
  "adventproperties", "amore", "anchorrlty", "apg", "azaripm", "chandlerproperties", "gaetanirealestate", "gbarproperties", "ggproperties",
  "gordon", "hrhre", "jacksongroup", "luminor", "progressivesf", "rmc", "sfcityrents", "skylinepmg", "structureproperties",
  "thehousingguild", "vestaassetmgmt", "wcpm",
];

/** The page embeds its map markers as JSON; index them by listing id. */
function coordinates(html: string): Map<string, [number, number]> {
  const found = new Map<string, [number, number]>();
  for (const [blob] of html.matchAll(/\{"latitude":[^{}]*\}/g)) {
    const id = /\/listings\/detail\/([\w-]+)/.exec(blob)?.[1];
    try {
      const { latitude, longitude } = JSON.parse(blob);
      if (id && latitude && longitude) found.set(id, [Number(latitude), Number(longitude)]);
    } catch {
      // not a marker
    }
  }
  return found;
}

function parse(node: Element, manager: string, coords: Map<string, [number, number]>) {
  const text = (selector: string) => textOf(node.querySelector(selector));
  const address = text(".js-listing-address") ?? "";
  if (!/san francisco/i.test(address)) return null;
  const link = node.querySelector(".js-listing-title a")!.getAttribute("href")!;
  const id = link.split("/").at(-1)!;
  const facts = text(".js-listing-blurb-bed-bath") ?? "";
  const beds = /([\d.]+)\s*bd/i.exec(facts)?.[1];
  const baths = /([\d.]+)\s*ba/i.exec(facts)?.[1];
  const prices = ((text(".js-listing-blurb-rent") ?? "").match(/\$[\d,]+/g) ?? []).map(toInt);
  const title = text(".js-listing-title") ?? address;
  if (/^not vacant/i.test(title)) return null; // placeholders for roommate swaps
  if (/\b(commercial|retail|offices?|parking|garage (space|for)|storage)\b/i.test(title) && !Number(beds))
    return null;
  const pets = text(".js-listing-pet-policy")?.toLowerCase();
  const [lat, lng] = coords.get(id) ?? [null, null];
  return listing({
    source: "appfolio",
    external_id: `${manager}-${id}`,
    url: `https://${manager}.appfolio.com${link}`,
    title,
    price_min: prices[0],
    price_max: prices.at(-1),
    beds_min: /studio/i.test(facts) ? 0 : beds ? Number(beds) : null,
    baths: baths ? Number(baths) : null,
    address,
    lat,
    lng,
    image: node.querySelector(".js-listing-image")?.getAttribute("data-original"),
    available: text("dd.js-listing-available"),
    // Drop the negatives first, since "not allowed" contains "allowed".
    pets: pets ? pets.replaceAll("not allowed", "").includes("allowed") : null,
    description: text(".js-listing-description"),
  });
}

async function one(client: Client, manager: string, errors: unknown[]): Promise<Result> {
  const result = emptyResult();
  try {
    const reply = await client.request(`https://${manager}.appfolio.com/listings`);
    if (new URL(reply.url).host !== `${manager}.appfolio.com`) {
      result.warnings.push(`${manager}: no longer on AppFolio`);
      return result;
    }
    const coords = coordinates(reply.text);
    const nodes = parseHtml(reply.text).querySelectorAll(".js-listing-item");
    if (!nodes.length && !/no vacancies|no available properties/i.test(reply.text)) throw new Error("page layout changed");
    collect(result, nodes, (node) => parse(node, manager, coords));
  } catch (error) {
    errors.push(error);
    result.complete = false;
    result.warnings.push(`${manager}: ${message(error)}`);
  }
  return result;
}

export async function fetch(client: Client): Promise<Result> {
  const errors: unknown[] = [];
  const results = await Promise.all(MANAGERS.map((m) => one(client, m, errors)));
  const warnings = results.flatMap((r) => r.warnings);
  if (results.every((r) => !r.complete && !r.listings.length)) throw errors.find(refused) ?? new Error(warnings[0]);
  return {
    listings: results.flatMap((r) => r.listings),
    complete: results.every((r) => r.complete),
    warnings,
  };
}
