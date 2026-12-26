/**
 * Guesses whether a listing is fake. A logistic regression that starts from the weights below and
 * is refitted to your reviews, which pull it away from them as they add up.
 */
import { meters } from "./geo";
import type { Row } from "./model";

/** Everything the model looks at, each between 0 and 1. */
const SIGNALS = {
  base: { start: -3.4, says: "" },
  open: { start: 1, says: "Anyone can post on this site" },
  cheap: { start: 4.2, says: "Far below the typical rent" },
  teaser: { start: 1.6, says: "Far below the typical rent, though it may be a starting price" },
  explained: { start: -3.3, says: "Reads like a room or short stay, which explains the low rent" },
  pressure: { start: 2.6, says: "Mentions wiring money, gift cards, WhatsApp or an owner who's away" },
  misplaced: { start: 4, says: "Describes land or a mobile home, not a home in San Francisco" },
  photoless: { start: 0.7, says: "No photo" },
  copied: { start: 1, says: "Its photo is also on a post in another part of the city" },
  confirmed: { start: -1.5, says: "Listed on more than one site" },
} as const;
type Name = keyof typeof SIGNALS;
type Signals = Record<Name, number>;
const NAMES = Object.keys(SIGNALS) as Name[];
const START = NAMES.map((n) => SIGNALS[n].start as number);

/** How firmly to hold on to the starting weights. At 5, it takes about six reviews to stop doubting a type of listing. */
const CAUTION = 5;
export const LIKELY_FAKE = 0.5;

export interface Review {
  fake: boolean;
  /** What the listing looked like then, since the listing itself is eventually deleted. */
  signals: Partial<Signals>;
}
export type Reviews = Record<string, Review>;

const OPEN_SITES = new Set(["added", "craigslist", "roomies", "spareroom"]);
const SHARED = /\b(roomm?ates?|shared?|housemates?|co-?living|co-?op|sro|en-?suite|hotel|hostel|pods?)\b/i;
const ROOM = /\brooms?\b/i;
const SHORT_STAY = /\b(week(ly|s)?|wk|night(ly|s)?|short[- ]?(term|notice)|airbnb|holidays?|winter|summer|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? ?\d{1,2})\b/i;
const PRESSURE = /\b(western union|moneygram|wire (me|the|transfer)|gift ?cards?|whats ?app|telegram|(before|without) (seeing|viewing)|out of (the )?(country|state)|overseas|missionary|mail (you )?the keys?)\b/i;

/** Left behind when a scammer pastes over an old ad. */
const MISPLACED = /\b(\d+(\.\d+)? acres?|septic|mobile home|off route \d+|(steel|metal) garage|rv hook ?ups?)\b/i;

/** `elsewhere` is whether the same photo is on a post in another part of the city. */
export function signals(home: Row, members: Row[], elsewhere: boolean): Signals {
  const text = `${home.title} ${home.description ?? ""} ${home.amenities.join(" ")}`;
  // Nothing at 20% below typical, everything at 70% below.
  const cheap = Math.min(1, Math.max(0, (-0.2 - (home.vs_median ?? 0)) / 0.5));
  const open = members.every((m) => OPEN_SITES.has(m.source));
  const tiny = home.sqft !== null && home.sqft < (home.beds_min === 0 ? 200 : 250);
  // Rooms are already compared with other rooms, so just being one explains nothing.
  const room = home.kind !== "room" && (ROOM.test(text) || tiny);
  const explained = room || SHARED.test(text) || SHORT_STAY.test(text);
  return {
    base: 1,
    open: Number(open),
    cheap: open ? cheap : 0,
    teaser: open ? 0 : cheap,
    explained: open && explained ? cheap : 0,
    pressure: Number(PRESSURE.test(text)),
    misplaced: Number(MISPLACED.test(text)),
    photoless: Number(!home.image),
    copied: Number(elsewhere),
    confirmed: Number(new Set(members.map((m) => m.source)).size > 1),
  };
}

/** Photos that appear on posts more than a mile apart. */
export function copiedPhotos(rows: Row[]): Set<string> {
  const first = new Map<string, Row>();
  const copied = new Set<string>();
  for (const row of rows) {
    if (!row.image || row.lat === null) continue;
    const other = first.get(row.image);
    if (!other) first.set(row.image, row);
    else if (meters(row.lat, row.lng!, other.lat!, other.lng!) > 1609) copied.add(row.image);
  }
  return copied;
}

const vector = (s: Partial<Signals>) => NAMES.map((n) => s[n] ?? 0);
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const chance = (weights: number[], x: number[]) => 1 / (1 + Math.exp(-dot(weights, x)));

/** Solve Ax = b by Gaussian elimination. A is small and always invertible here. */
function solve(a: number[][], b: number[]): number[] {
  const m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < m.length; i++) {
    for (let j = i + 1; j < m.length; j++) {
      const factor = m[j][i] / m[i][i];
      for (let k = i; k <= m.length; k++) m[j][k] -= factor * m[i][k];
    }
  }
  const x: number[] = Array(m.length).fill(0);
  for (let i = m.length - 1; i >= 0; i--) x[i] = (m[i][m.length] - dot(m[i].slice(0, -1), x)) / m[i][i];
  return x;
}

/** The weights that best fit the reviews without straying far from the start (Newton's method). */
export function train(reviews: Review[]): number[] {
  const data = reviews.map((r) => ({ x: vector(r.signals), y: Number(r.fake) }));
  let weights = START;
  for (let round = 0; round < (data.length ? 12 : 0); round++) {
    const slope = weights.map((w, i) => CAUTION * (w - START[i]));
    const curve = NAMES.map((_, i) => NAMES.map((_, j) => (i === j ? CAUTION : 0)));
    for (const { x, y } of data) {
      const p = chance(weights, x);
      x.forEach((xi, i) => {
        slope[i] += (p - y) * xi;
        x.forEach((xj, j) => (curve[i][j] += p * (1 - p) * xi * xj));
      });
    }
    const step = solve(curve, slope);
    weights = weights.map((w, i) => w - step[i]);
  }
  return weights;
}

/** The chance it's fake, and the signals that mattered, strongest first. */
export function judge(weights: number[], s: Signals): { fake: number; reasons: { text: string; bad: boolean }[] } {
  const x = vector(s);
  const reasons = NAMES.map((n, i) => ({ text: SIGNALS[n].says as string, pull: weights[i] * x[i] }))
    .filter((r) => r.text && Math.abs(r.pull) > 0.3)
    .sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull))
    .map((r) => ({ text: r.text, bad: r.pull > 0 }));
  if (!s.open) reasons.push({ text: "On a site where landlords and managers list", bad: false });
  return { fake: chance(weights, x), reasons };
}

export interface Report {
  reviews: number;
  fakes: number;
  /** How many reviews the starting weights get right. */
  before: number;
  /** The same after learning. Each review is judged by a model that never saw it. */
  after: number;
}

const TESTED = 200;

export function report(all: Reviews): Report {
  const reviews = Object.values(all).slice(-TESTED);
  const right = (weights: number[], r: Review) => chance(weights, vector(r.signals)) >= LIKELY_FAKE === r.fake;
  return {
    reviews: reviews.length,
    fakes: reviews.filter((r) => r.fake).length,
    before: reviews.filter((r) => right(START, r)).length,
    after: reviews.filter((r, i) => right(train(reviews.toSpliced(i, 1)), r)).length,
  };
}
