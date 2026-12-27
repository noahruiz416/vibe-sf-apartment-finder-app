/** Reads the terms of a post: whether it offers a home at all, for how long, and what its price covers. */
import type { Row } from "./model";

/** These count only if the title does not mention a home as well. */
const PLACES = [
  /^\W*(monthly |garage |covered |secure |private |indoor )*(parking|garage|storage)\b/i,
  /\b(therapy|medical|dental|private|shared|creative) office\b|\b(office|retail|commercial|warehouse|salon) (space|suite|sublet|sublease|for (rent|lease))\b/i,
];
const HOME = /\b(\d ?)?(bed(room)?s?|bd|br|ba|studio|apartment|apt|flat|condo|loft|rooms?|house)\b/i;
const PEOPLE = [
  /\b(looking|searching) for (a )?(housing|place|room|apartment|home)\b|\b(seeking|seeks|iso|in search of)\b.*\b(home|house|housing|apartment|place|room) (for|to) rent\b/i,
  /\b(live.?in (aide|cantonese|caregiver|nanny)|ihss|work exchange|caregiver support)\b/i,
];

/** Parking, offices, live-in jobs, and people who are looking for a home themselves. */
export const notHome = (title: string, beds: number | null) =>
  PEOPLE.some((p) => p.test(title)) || (!beds && !HOME.test(title) && PLACES.some((p) => p.test(title)));

/** How many months' worth of `price` make up a month, if the text says that it covers a week or a night. */
export function perMonth(price: number, text: string): { times: number; unit: string } | null {
  const amount = `\\$? ?${price < 1000 ? price : `${Math.floor(price / 1000)},?${String(price % 1000).padStart(3, "0")}`}(?:\\.00)?(?: ?(?:\\+|plus) ?tax)?`;
  // No lookbehind: iOS before 16.4 cannot parse it
  const says = (unit: string, often: string) =>
    new RegExp(`(?:^|[^\\d,])${amount} ?(?:/|per |a |each |every )? ?(?:${unit}|${often})\\b|\\b${often}\\b[^\\d.]{0,30}${amount}(?!\\d)`, "i").test(text);
  // Anything higher is a monthly rent
  if (price < 1500 && says("(?:week|wk)", "weekly")) return { times: 52 / 12, unit: "week" };
  if (price < 500 && says("(?:night|day)", "(?:nightly|daily)")) return { times: 365 / 12, unit: "night" };
  return null;
}

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const MONTH = `(${MONTHS})[a-z]*\\.?`;
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const YEAR = "(?:,? ?20\\d\\d)?";
const TO = "\\s*(?:-|–|—|to|til|till|until|through|thru)\\s*(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? )?";
const MONTH_FIRST = new RegExp(`\\b${MONTH} ?${DAY}${YEAR}${TO}(?:${MONTH} ?)?${DAY}\\b`, "gi");
const NUMBERS = new RegExp(`\\b(1[0-2]|[1-9])/(\\d{1,2})${TO}(1[0-2]|[1-9])/(\\d{1,2})\\b(?! ?(?:off|month))`, "gi");
const DAY_FIRST = new RegExp(`\\b${DAY}(?: of)?(?: ${MONTH})?${YEAR}${TO}${DAY}(?: of)? ${MONTH}`, "gi");

/** What follows a number that is not a date, as in "Available May 1 - 2nd floor", "June 1 - 2.5 baths" or "Jan 1 - 6 mo lease". */
const MEASURE = /^([./]\d|,\d{3}\b|\+| ?%| ?-?(am|pm|mos?|months?|weeks?|wks?|years?|yrs?|mins?|minutes?|hours?|hrs?|blocks?|sq|sqft|square|ft|foot|feet|floors?|fl|people)\b)/i;
/** The same for small numbers only: "May 1 - 2 large bedrooms" counts, but "Dec 20 - 27 room in the Mission" does not. */
const PART = /^ ?-?([a-z]+ ){0,2}(bed|bd|br\b|ba\b|bath|room|stor(y|ies)|level|unit|parking|housemate|(car|pet|cat|dog)s?\b)/i;

/** What comes before dates for seeing the home, as in "Open house Sat and Sun, Jan 3 - 4". */
const VISIT = /\b(open house|showing|viewing|tour)s?([\s,:&(–-]|\b(on|from|this|and|(mon|tue|wed|thu|fri|sat|sun)[a-z]*)\b)*$/i;

/** True for stays under four weeks, such as "December 17 - 24", "7 nights only" or "3-week sublet". */
export function shortStay(text: string): boolean {
  if (/\b([1-9]|1\d|2[0-7]) (nights?|days) only\b|\b(one|two|three|[1-3])[ -]weeks? (holiday |summer |winter )?(sublet|sublease|stay|rental)\b/i.test(text)) return true;
  const index = (month: string) => MONTHS.split("|").indexOf(month.slice(0, 3).toLowerCase());
  const nights = (m1: number, d1: string, m2: number, d2: string) => ((m2 - m1 + 12) % 12) * 30.4 + Number(d2) - Number(d1);
  const isDate = ({ 0: found, 3: month, 4: day, index }: RegExpMatchArray) => {
    const rest = text.slice(index! + found.length);
    return Boolean(month) || !(MEASURE.test(rest) || (Number(day) <= 6 && PART.test(rest)));
  };
  const isStay = ({ index }: RegExpMatchArray) => !VISIT.test(text.slice(0, index));
  const ranges = [
    ...[...text.matchAll(MONTH_FIRST)].filter(isStay).filter(isDate).map(([, m1, d1, m2, d2]) => nights(index(m1), d1, index(m2 ?? m1), d2)),
    ...[...text.matchAll(DAY_FIRST)].filter(isStay).map(([, d1, m1, d2, m2]) => nights(index(m1 ?? m2), d1, index(m2), d2)),
    ...[...text.matchAll(NUMBERS)].filter(isStay).map(([, m1, d1, m2, d2]) => nights(Number(m1), d1, Number(m2), d2)),
  ];
  return ranges.some((n) => n > 0 && n < 28);
}

type Terms = Pick<Row, "kind" | "title" | "description" | "price_min">;
export const isShort = (home: Terms) => home.kind !== "affordable" && shortStay(`${home.title} ${(home.description ?? "").slice(0, 300)}`);
/** How to convert the price to a monthly rent, or null if it is one already. */
export const conversion = (home: Terms) =>
  home.price_min && home.kind !== "affordable" ? perMonth(home.price_min, `${home.title} ${home.description ?? ""}`) : null;
/** A rent that can be compared with others. Null for short stays, whose price may cover the whole stay. */
export const monthlyRent = (home: Terms) =>
  !home.price_min || isShort(home) ? null : Math.round(home.price_min * (conversion(home)?.times ?? 1));
