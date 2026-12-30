import { EMPTY, type Filters, type Meta } from "../engine/model";

export type Options = readonly (readonly [value: string, label: string])[];
export type ListKey = "beds" | "kind" | "neighborhood" | "area" | "source" | "feature";
export type ChoiceKey = "max_age_days" | "sqft_min" | "baths_min" | "bart_max_m";

export const BEDS: Options = [["0", "Studio"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4+"]];
export const KINDS: Options = [["apartment", "Apartments"], ["room", "Rooms"], ["sublet", "Sublets"], ["affordable", "Income-restricted"]];
export const FEATURES: Options = [["rent control", "Likely rent-controlled"], ["laundry", "In-unit laundry"], ["parking", "Parking"], ["dishwasher", "Dishwasher"], ["outdoor", "Outdoor space"], ["furnished", "Furnished"]];
export const AGES: Options = [["", "Any time"], ["1", "Last 24 hours"], ["3", "Last 3 days"], ["7", "Last week"], ["30", "Last month"]];
export const SIZES: Options = [["", "Any"], ["500", "500+ sq ft"], ["750", "750+ sq ft"], ["1000", "1,000+ sq ft"], ["1500", "1,500+ sq ft"]];
export const BATHS: Options = [["", "Any"], ["1", "1+"], ["1.5", "1.5+"], ["2", "2+"], ["2.5", "2.5+"], ["3", "3+"], ["4", "4+"]];
export const BART: Options = [["", "Any distance"], ["400", "Within ¼ mile"], ["805", "Within ½ mile"], ["1610", "Within 1 mile"]];

const label = (options: Options, value: string) => options.find(([key]) => key === value)?.[1] ?? value;
const dollars = (value: string) => "$" + Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function resetFilters({ view, sort, q }: Filters): Filters {
  return { ...EMPTY, view, sort, q };
}

/**
 * Adds or removes one value. An area is part of a neighborhood, so choosing one replaces the other:
 * with both on, the neighborhood would still show the homes outside the area.
 */
export function toggled(filters: Filters, areas: Meta["areas"], key: ListKey, value: string): Partial<Filters> {
  if (filters[key].includes(value)) return { [key]: filters[key].filter((v) => v !== value) };
  const added = { [key]: [...filters[key], value] };
  if (key === "area") {
    const parent = areas.find((a) => a.names.includes(value))?.neighborhood;
    return { ...added, neighborhood: filters.neighborhood.filter((v) => v !== parent) };
  }
  if (key === "neighborhood") {
    const inside = areas.find((a) => a.neighborhood === value)?.names ?? [];
    return { ...added, area: filters.area.filter((v) => !inside.includes(v)) };
  }
  return added;
}

/** The summary and the sheet share labels. Each action changes only the value it names. */
export function activeFilters(filters: Filters, sources: Record<string, string>) {
  const items: { id: string; text: string; remove: Partial<Filters> }[] = [];
  const multi = (key: ListKey, describe: (value: string) => string) => {
    for (const value of new Set(filters[key])) {
      items.push({ id: key + ":" + value, text: describe(value), remove: { [key]: filters[key].filter((v) => v !== value) } });
    }
  };
  const single = (key: Exclude<keyof Filters, ListKey | "sort" | "q" | "view">, text: string) => {
    if (filters[key]) items.push({ id: key, text, remove: { [key]: EMPTY[key] } });
  };

  multi("beds", (v) => v === "0" ? "Studio" : label(BEDS, v) + (v === "1" ? " bed" : " beds"));
  single("price_min", "From " + dollars(filters.price_min));
  single("price_max", "Up to " + dollars(filters.price_max));
  multi("kind", (v) => label(KINDS, v));
  multi("feature", (v) => label(FEATURES, v));
  single("pets", "Pets allowed");
  single("hide_fake", "Hide likely scams");
  single("max_age_days", label(AGES, filters.max_age_days));
  single("sqft_min", label(SIZES, filters.sqft_min));
  single("baths_min", label(BATHS, filters.baths_min) + " baths");
  single("bart_max_m", "BART · " + label(BART, filters.bart_max_m));
  multi("neighborhood", (v) => v);
  multi("area", (v) => "Area: " + v); // some areas have the same name as a neighborhood
  multi("source", (v) => Object.hasOwn(sources, v) ? sources[v] : v);
  return items;
}
