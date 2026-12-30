import { expect, test } from "vitest";
import { activeFilters, resetFilters, toggled } from "./filterOptions";
import { emptyMessage, fromQuery, listingFilters, toQuery } from "./searchState";
import { EMPTY } from "../engine/model";

test("filters survive a trip through the address bar, and nonsense is ignored", () => {
  const filters = { ...EMPTY, q: "a & b", beds: ["1", "2"], pets: true, view: "saved" as const, sort: "price" };
  expect(fromQuery(toQuery(filters))).toEqual(filters);
  expect(toQuery(EMPTY).toString()).toBe("");
  expect(fromQuery(new URLSearchParams("view=junk&sort=toString&nope=1"))).toEqual(EMPTY);
});

test("saved and hidden homes ignore search restrictions without losing them", () => {
  const filters = { ...EMPTY, q: "park", sort: "price", pets: true, beds: ["2"] };
  for (const view of ["saved", "hidden"] as const) {
    expect(listingFilters({ ...filters, view })).toEqual({ ...EMPTY, view, sort: "price", q: "park" });
  }
  expect(listingFilters(filters)).toEqual(filters);
  expect(filters.pets).toBe(true);
});

test("only an active refresh shows the first search message", () => {
  expect(emptyMessage(EMPTY, 0, false, true)[0]).toBe("Finding homes");
  expect(emptyMessage({ ...EMPTY, q: "sunny" }, 0, false, true)[0]).toBe("Finding homes");
  expect(emptyMessage(EMPTY, 0, true, false)[0]).toBe("No homes found");
  expect(emptyMessage(EMPTY, 0, false, false)[0]).toBe("No homes yet");
  expect(emptyMessage(EMPTY, 1, true, false)[0]).toBe("No matches");
  expect(emptyMessage({ ...EMPTY, view: "saved" }, 0, true, false)[0]).toBe("No saved homes");
});

test("a search can hide locally saved homes even before any site refreshes", () => {
  const filters = { ...EMPTY, view: "saved" as const, q: "sunny" };
  expect(emptyMessage(filters, 0, false, false)).toEqual(["No matches", "Nothing here mentions “sunny”."]);
});

test("each selected option can be removed without changing the rest of a search", () => {
  const filters = {
    ...EMPTY, view: "new" as const, q: "park", sort: "price", beds: ["0", "1"], pets: true, feature: ["laundry"],
    price_min: "2000", price_max: "3100", source: ["dahlia"], not_source: ["rentable"], neighborhood: ["Sunset"], area: ["Lower Nob Hill"], not_neighborhood: ["Mission"], not_area: ["Cow Hollow"], baths_min: "1.5", bart_max_m: "400", safety_min: "3",
    kind: ["room"], max_age_days: "7", sqft_min: "500", hide_fake: true,
  };
  const labels = { dahlia: "DAHLIA" };
  const items = activeFilters(filters, labels);
  expect(items.map((i) => i.text)).toEqual([
    "Studio", "1 bed", "From $2,000", "Up to $3,100", "Rooms", "In-unit laundry", "Pets allowed", "Hide likely scams",
    "Last week", "500+ sq ft", "1.5+ baths", "BART · Within ¼ mile", "Safety · About average or better", "Sunset", "Area: Lower Nob Hill", "Not Mission", "Not area: Cow Hollow", "DAHLIA", "Not rentable",
  ]);
  expect(items[0].remove).toEqual({ beds: ["1"] });
  for (const item of items) {
    const updated = fromQuery(toQuery({ ...filters, ...item.remove }));
    expect(activeFilters(updated, labels).map((i) => i.id)).toEqual(items.filter((i) => i !== item).map((i) => i.id));
  }
  expect(resetFilters(filters)).toEqual({ ...EMPTY, q: "park", sort: "price", view: "new" });
});

test("Biggest drop limits Homes results but still shows all saved homes", () => {
  const filters = { ...EMPTY, sort: "drop" };
  expect(emptyMessage(filters, 0, true, false)[0]).toBe("No matching price drops");
  expect(emptyMessage({ ...filters, view: "saved" }, 0, true, false)[0]).toBe("No saved homes");
});

test("choosing part of a neighborhood replaces the whole, and the other way around", () => {
  const areas = [{ neighborhood: "Nob Hill", names: ["Lower Nob Hill", "Nob Hill"] }];
  const whole = { ...EMPTY, neighborhood: ["Nob Hill", "Mission"] };
  const part = { ...whole, ...toggled(whole, areas, "area", "Lower Nob Hill") };
  expect(part).toMatchObject({ neighborhood: ["Mission"], area: ["Lower Nob Hill"] });
  expect({ ...part, ...toggled(part, areas, "neighborhood", "Nob Hill") }).toMatchObject({ neighborhood: ["Mission", "Nob Hill"], area: [] });
  expect(toggled(part, areas, "area", "Lower Nob Hill")).toEqual({ area: [] });
});

test("excluding a place and showing it replace each other", () => {
  const areas = [{ neighborhood: "Nob Hill", names: ["Lower Nob Hill", "Nob Hill"] }];
  const shown = { ...EMPTY, neighborhood: ["Nob Hill"], area: ["Cow Hollow"] };
  // A neighborhood without one of its parts
  const part = { ...shown, ...toggled(shown, areas, "not_area", "Lower Nob Hill") };
  expect(part).toMatchObject({ neighborhood: ["Nob Hill"], not_area: ["Lower Nob Hill"] });
  const none = { ...part, ...toggled(part, areas, "not_neighborhood", "Nob Hill") };
  expect(none).toMatchObject({ neighborhood: [], area: ["Cow Hollow"], not_neighborhood: ["Nob Hill"], not_area: [] });
  expect({ ...none, ...toggled(none, areas, "area", "Lower Nob Hill") }).toMatchObject({ area: ["Cow Hollow", "Lower Nob Hill"], not_neighborhood: [] });
  expect(toggled({ ...EMPTY, source: ["dahlia"] }, areas, "not_source", "dahlia")).toEqual({ not_source: ["dahlia"], source: [] });
  expect(toggled(none, areas, "not_neighborhood", "Nob Hill")).toEqual({ not_neighborhood: [] });
});
