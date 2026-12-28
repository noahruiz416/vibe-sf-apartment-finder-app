/** Reads a rental post copied from anywhere: a best guess that you can correct before saving. */
import { NICKNAMES } from "../engine/geo";
import { bedsIn, type Kind, type Post } from "../engine/model";

const ADDRESS =
  /\b\d{1,5}(?:-\d+)? +(?:(?:\d+(?:st|nd|rd|th)|(?!be?d|br|bath|min|block)[A-Z][\w'.]*) +){1,3}(?:St|Street|Ave|Avenue|Blvd|Boulevard|Way|Dr|Drive|Pl|Place|Ct|Court|Ter|Terrace|Rd|Road|Ln|Lane|Aly|Alley)\b/i;

function rent(text: string): number | null {
  const amounts = [...text.matchAll(/\$ ?(\d[\d,]*(?:\.\d+)?) ?(k\b)?/gi)].map((m) => ({
    amount: Number(m[1].replaceAll(",", "")) * (m[2] ? 1000 : 1),
    before: text.slice(0, m.index),
    after: text.slice(m.index + m[0].length),
  })).filter(({ amount, before, after }) =>
    amount >= 400 && amount <= 30_000 &&
    !/(deposit|fee|income)[^\n$,]{0,12}$/i.test(before) && !/^ ?(security |sec\.? )?(deposit|fee|off\b|discount|credit|bonus)/i.test(after));
  const sure = amounts.find(({ before, after }) => /^ ?(\/|per |a |each )? ?mo(nth|\b)/i.test(after) || /\b(rent|price)( is)?:? ?$/i.test(before));
  const amount = (sure ?? amounts[0])?.amount;
  return amount === undefined ? null : Math.round(amount);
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
  // Punctuation after a link belongs to the sentence, or to Reddit's [text](link)
  const url = /https?:\/\/[^\s<>"]+/.exec(text)?.[0].replace(/[.,;:!?\])]+$/, "") ?? "";
  const words = text.replace(/https?:\/\/[^\s<>"]+/g, "").trim();
  return {
    url,
    title: words.split("\n").map((line) => line.trim()).find((line) => line.length > 3)?.slice(0, 120) ?? "",
    kind: kindOf(words),
    price: rent(words),
    beds: kindOf(words) === "room" ? null : bedsIn(words),
    place: placeOf(words, neighborhoods),
    text: words,
  };
}
