import { expect, test } from "vitest";
import { readPost } from "./post";

const HOODS = ["Mission", "Inner Sunset", "Sunset/Parkside", "South of Market"];
const read = (text: string) => {
  const { url, kind, price, beds, place } = readPost(text, HOODS);
  return { url, kind, price, beds, place };
};

test("reads posts the way people write them", () => {
  expect(read("https://www.reddit.com/r/SFBayHousing/x\n[Offering] Private room in the Inner Sunset, $1.4k/mo\nDeposit $1,000")).toEqual({
    url: "https://www.reddit.com/r/SFBayHousing/x", kind: "room", price: 1400, beds: null, place: "Inner Sunset",
  });
  expect(read("Security deposit: $5,000. 2br/1ba, $4,250 a month. 123 Valencia St, near BART")).toEqual({
    url: "", kind: "apartment", price: 4250, beds: 2, place: "123 Valencia St",
  });
  expect(read("Summer sublet: SoMa studio $2600")).toEqual({
    url: "", kind: "sublet", price: 2600, beds: 0, place: "South of Market",
  });
  expect(read("$1,200 deposit, $3,400/mo. Two bedroom near a yoga studio, 1 bed 123 Main St")).toMatchObject({ price: 3400, place: "123 Main St" });
  expect(read("$500 off your first month! Rent: $3,200. 1.5 bed at 12 3rd St")).toMatchObject({ price: 3200, beds: 1, place: "12 3rd St" });
  expect(read("See [the photos](https://example.com/a_b). 1 bed $3,000/mo").url).toBe("https://example.com/a_b");
  expect(readPost("https://facebook.com/marketplace/item/1", HOODS)).toMatchObject({ title: "", price: null, place: "" });
});
