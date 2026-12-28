import { expect, test } from "vitest";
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
