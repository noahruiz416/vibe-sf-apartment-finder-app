import { expect, test, vi } from "vitest";
import { notHome, perMonth, shortStay } from "./terms";

test("recognizes posts that do not offer a home", () => {
  for (const title of ["Monthly Parking in SoMa – Free EV Charging Included", "Garage Parking + FREE EV Charging", "Spacious Therapy Office Sublet Available",
    "40F physician looking for housing", "Family Seeking North Side Home for Rent", "Live‑In Aide & IHSS health care provider"])
    expect([title, notHome(title, null)]).toEqual([title, true]);
  for (const title of ["Brightly lit garage unit", "Modern Studios-Roof Deck, Bike Storage (INCL)", "Parking included! Apartment with views", "Garage parking and large 2 br flat",
    "Outer Richmond Community House Seeking Housemates", "Room looking for SFSU students", "Private 1BR with office", "Room in live/work warehouse space", "MISSION STUDIO WITH OFFICE SPACE", "SF Co-op House looking for 1 new member"])
    expect([title, notHome(title, null)]).toEqual([title, false]);
  expect(notHome("Sunny flat, private office", 2)).toBe(false);
});

test("reads what a price covers", () => {
  const unit = (price: number, text: string) => perMonth(price, text)?.unit ?? null;
  expect(unit(270, "Shared bath available for 270/week")).toBe("week");
  expect(unit(600, "Room on a weekly ($600) basis plus $600 security")).toBe("week");
  expect(unit(1200, "$1,200 per week")).toBe("week");
  expect(unit(279, "RATES: - $279+tax per week for 1 person")).toBe("week");
  expect(unit(325, "Daily rooms from $70 and up and weekly rooms for rent for $325 and up")).toBe("week");
  expect(unit(2400, "Weekly cleaning included for $2,400")).toBeNull();
  expect(unit(95, "Full 1b/1b |$95/night")).toBe("night");
  expect(unit(1900, "Studio, $1900 a month. Weekly cleaning, open 7 days")).toBeNull();
  expect(unit(1900, "$1900/month or $600/week")).toBeNull();
  expect(unit(700, "$2,700 weekly")).toBeNull();
});

test("recognizes stays under four weeks", () => {
  for (const text of ["December 17 - 24 (7 nights only)", "Sublet – December 20 to January 3", "Cottage 23-28 Dec 2026", "from Wed, 23 Dec 2026 until Mon, 28 Dec 2026",
    "Available 17th of December until 2nd of January", "Dec 29-Jan 6", "3-week holiday sublet", "Room in Sunset -1/22-2/1", "Dec 17-24,2026", "Dec 17 - 24 holiday sublet", "Dec 20 - Jan 2 room", "Dec 20-27 room in the Mission", "December 17 - 24 bedroom sublet", "Open house Jan 3 - 4. Available Dec 17 - 24", "Virtual tour. Dec 17 - 24"])
    expect([text, shortStay(text)]).toEqual([text, true]);
  for (const text of ["Jan10 to Feb10", "Feb 1-Mar 3", "Available January 1", "mid-May-early July (5/14-7/3)", "TMLP 12-mo. lease", "Open house Dec 28 to see it", "1 WEEK FREE", "Dec 21 - Jan 21",
    "Available May 1 - 2 bedroom in the Mission", "May 1 – 3 bed/2 bath house", "Available Jan 1 - 12-month lease", "June 1 - 2.5 baths", "Feb 1 - 2,500 sq ft", "Mar 5 - 24 hour gym",
    "Move in Jan 1 - 2 blocks to BART", "Available 1/1 - 1/2 off the first month",
    "May 1 - 2nd floor unit", "Jan 1 - 6 mo lease", "Feb 1 - 10 min to BART", "Jan 1 - 2 weeks free", "Jan 1 - 10% off", "May 1 - 2 large bedrooms", "June 1 - 2 level home", "Open house Jan 3 - 4", "Open house: Sat and Sun, Jan 3-4", "Showings on Jan 3 to Jan 10", "Open house 1/3 - 1/4", "Viewings 3 - 4 January", "Available May 1 - June 30"])
    expect([text, shortStay(text)]).toEqual([text, false]);
});

test("no lookbehind, which iOS before 16.4 cannot parse", () => {
  const plain = globalThis.RegExp;
  const built: string[] = [];
  vi.stubGlobal("RegExp", function (source: string, flags: string) { built.push(source); return new plain(source, flags); });
  expect(perMonth(300, "$300/week")?.unit).toBe("week");
  expect(perMonth(300, "$1,300/week")).toBeNull();
  vi.unstubAllGlobals();
  expect(built.filter((source) => /\(\?<[!=]/.test(source))).toEqual([]);
  expect(built.length).toBeGreaterThan(0);
});
