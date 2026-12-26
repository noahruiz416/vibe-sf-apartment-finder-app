/** Reads a rental post copied from anywhere: a best guess that you can correct before saving. */
import type { Kind, Post } from "./engine/model";

const NICKNAMES: Record<string, string> = {
  soma: "South of Market", fidi: "Financial District/South Beach", nopa: "Hayes Valley", dogpatch: "Potrero Hill",
  castro: "Castro/Upper Market", haight: "Haight Ashbury", sunset: "Sunset/Parkside", "inner sunset": "Inner Sunset",
};
const ADDRESS =
  /\b\d{1,5}(?:-\d+)? +(?:[A-Z0-9][\w'.]* +){1,3}(?:St|Street|Ave|Avenue|Blvd|Boulevard|Way|Dr|Drive|Pl|Place|Ct|Court|Ter|Terrace|Rd|Road|Ln|Lane|Aly|Alley)\b/i;

function rent(text: string): number | null {
  const amounts = [...text.matchAll(/\$ ?(\d[\d,]*(?:\.\d+)?) ?(k\b)?/gi)]
    .filter((m) => !/(deposit|fee|income)[^\n$]{0,12}$/i.test(text.slice(0, m.index)))
    .map((m) => Number(m[1].replaceAll(",", "")) * (m[2] ? 1000 : 1));
  return amounts.find((n) => n >= 400 && n <= 30_000) ?? null;
}

function kindOf(text: string): Kind {
  if (/\b(sublet|sublease|subletting|lease takeover)\b/i.test(text)) return "sublet";
  if (/\b(room ?mates?|housemates?|(private|furnished|master|spare) (bed)?room|room (for rent|available|in a))\b/i.test(text)) return "room";
  return "apartment";
}

function placeOf(text: string, neighborhoods: string[]): string {
  const address = ADDRESS.exec(text);
  if (address) return address[0];
  const names: [string, string][] = [
    ...neighborhoods.flatMap((full) => full.split("/").map((part): [string, string] => [part.toLowerCase(), full])),
    ...Object.entries(NICKNAMES),
  ];
  names.sort((a, b) => b[0].length - a[0].length); // "Inner Sunset" before "Sunset"
  const lower = text.toLowerCase();
  return names.find(([name]) => new RegExp(`\\b${name}\\b`).test(lower))?.[1] ?? "";
}

export function readPost(text: string, neighborhoods: string[]): Post {
  const url = /https?:\/\/[^\s<>"]+/.exec(text)?.[0] ?? "";
  const words = text.replace(/https?:\/\/[^\s<>"]+/g, "").trim();
  const beds = /\bstudio\b/i.test(words) ? 0 : (/\b(\d) ?-? ?(?:bed|bd|br|b\d?b)/i.exec(words)?.[1] ?? null);
  return {
    url,
    title: words.split("\n").map((line) => line.trim()).find((line) => line.length > 3)?.slice(0, 120) ?? "",
    kind: kindOf(words),
    price: rent(words),
    beds: beds === null ? null : Number(beds),
    place: placeOf(words, neighborhoods),
    text: words,
  };
}
