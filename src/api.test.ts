import { expect, test } from "vitest";
import { fromQuery, toQuery } from "./api";
import { EMPTY } from "./engine/model";

test("filters survive a trip through the address bar, and nonsense is ignored", () => {
  const filters = { ...EMPTY, q: "a & b", beds: ["1", "2"], pets: true, view: "saved" as const, sort: "price" };
  expect(fromQuery(toQuery(filters))).toEqual(filters);
  expect(toQuery(EMPTY).toString()).toBe("");
  expect(fromQuery(new URLSearchParams("view=junk&sort=toString&nope=1"))).toEqual(EMPTY);
});
