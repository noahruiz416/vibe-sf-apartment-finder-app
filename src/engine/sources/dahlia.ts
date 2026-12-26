/** DAHLIA, the City of San Francisco's affordable housing portal (rentals only). */
import type { Client } from "../http";
import { listing, toInt } from "../model";
import { collect, emptyResult, type Json, type Result } from "./base";

const API = "https://housing.sfgov.org/api/v1/listings.json";
const money = (value: number) => `$${Math.trunc(value).toLocaleString("en-US")}`;

function note(raw: Json, unit: Json): string {
  const low = unit.absoluteMinIncome;
  const high = unit.absoluteMaxIncome;
  return [
    raw.Listing_Type,
    low && high
      ? `Household income ${money(low)}–${money(high)}/mo`
      : high && `Household income up to ${money(high)}/mo`,
    unit.maxQualifyingAMI && `Up to ${unit.maxQualifyingAMI}% AMI`,
    !unit.minMonthlyRent && unit.minPercentIncome && `Rent is ${unit.minPercentIncome}% of income`,
    raw.Reserved_community_type && `Reserved: ${raw.Reserved_community_type}`,
    raw.Application_Due_Date && `Apply by ${raw.Application_Due_Date.slice(0, 10)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function parse(raw: Json, now: Date) {
  if (!/rent/i.test(raw.Tenure ?? "") || raw.Status !== "Active") return null;
  // Safari needs a colon in the offset: +0000 -> +00:00
  const due = raw.Application_Due_Date?.replace(/([+-]\d\d)(\d\d)$/, "$1:$2");
  if (due && new Date(due) < now) return null;
  const units = new Map<string, Json>();
  for (const unit of [...(raw.unitSummaries?.general ?? []), ...(raw.unitSummaries?.reserved ?? [])])
    if (!units.has(unit.unitType)) units.set(unit.unitType, unit);
  return [...units].map(([type, unit]) =>
    listing({
      source: "dahlia",
      external_id: `${raw.Id}-${type.replaceAll(" ", "").toLowerCase()}`,
      url: `https://housing.sfgov.org/listings/${raw.Id}`,
      title: `${raw.Name} (${type})`,
      kind: "affordable",
      price_min: toInt(unit.minMonthlyRent),
      price_max: toInt(unit.maxMonthlyRent),
      beds_min: /^(studio|sro)$/i.test(type) ? 0 : toInt(type),
      sqft: toInt(unit.minSquareFt),
      address: `${raw.Building_Street_Address}, San Francisco, CA ${raw.Building_Zip_Code ?? ""}`.trim(),
      image: raw.imageURL,
      note: note(raw, unit),
    }),
  );
}

export async function fetch(client: Client): Promise<Result> {
  const result = emptyResult();
  const now = new Date();
  collect(result, (await client.json(API)).listings as Json[], (raw) => parse(raw, now));
  return result;
}
