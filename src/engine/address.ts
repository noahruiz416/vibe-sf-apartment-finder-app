/** Normalizes street addresses, which each site formats differently. */
const SUFFIXES: Record<string, string> = {
  street: "st", avenue: "ave", boulevard: "blvd", drive: "dr", place: "pl", court: "ct",
  terrace: "ter", road: "rd", lane: "ln", alley: "aly", av: "ave",
};
const SHORT = new Set(Object.values(SUFFIXES));

/** '1660 Sutter Street # 302, San Francisco' -> '1660 sutter st' */
export function streetKey(address: string | null): string | null {
  const match = /^\s*(\d+)[a-z]?(?:-\d*[a-z]?)?\s+([^,#]+)/i.exec(address ?? "");
  if (!match) return null;
  const words: string[] = [];
  for (const word of match[2].toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (["apt", "unit", "suite", "ste"].includes(word)) break;
    words.push(SUFFIXES[word] ?? word);
    if (words.length > 1 && SHORT.has(words.at(-1)!)) break;
  }
  return [match[1], ...words].join(" ");
}

/** RentSFNow writes "2619 Mission" for 2619 Mission St. "1200 3rd" could be a street or an avenue, so that has to be spelled out. */
export function sameStreet(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return !/ \d+(st|nd|rd|th)$/.test(short) && long.startsWith(`${short} `) && SHORT.has(long.slice(short.length + 1));
}

/** The same for any two keys that `sameStreet` accepts: "2619 mission st" -> "2619 mission" */
export function streetStem(key: string): string {
  const words = key.split(" ");
  return words.length > 2 && SHORT.has(words.at(-1)!) ? words.slice(0, -1).join(" ") : key;
}

/** "340 Ritch St #5" -> "5" */
export const unitOf = (address: string | null) =>
  [...(address ?? "").matchAll(/(?:#|\b(?:apt|unit|suite|ste)\b)[\s.#]*([a-z0-9]+)/gi)].at(-1)?.[1].toLowerCase().replace(/^0+(?=.)/, "");

/** Both addresses name a unit, and not the same one. */
export const otherUnit = (a: string | undefined, b: string | undefined) => Boolean(a && b) && a !== b;
