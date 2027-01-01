/**
 * The scam classifier: a logistic regression that estimates the probability that a listing is fraudulent.
 * Its weights have a Gaussian prior centered on the hand-set values below. They are refitted on the device to your
 * reviews and to what became of removed posts, so the labels outweigh the prior as they accumulate.
 */
import { streetKey } from "./address";
import { meters } from "./geo";
import type { Row } from "./model";

/** The features, each between 0 and 1, with the prior mean of each weight in log-odds. */
const SIGNALS = {
  base: { prior: -3.4, says: "" },
  open: { prior: 1, says: "Anyone can post on this site" },
  cheap: { prior: 4.2, says: "Far below the typical rent" },
  teaser: { prior: 1.6, says: "Far below the typical rent, though it may be a starting price" },
  explained: { prior: -3.3, says: "Reads like a room or short stay, which explains the low rent" },
  undercut: { prior: 3, says: "Asks far less than other sites do for this size in the same building" },
  pasted: { prior: 2.5, says: "Shares its text with another suspiciously cheap post" },
  pressure: { prior: 2.6, says: "Mentions wiring money, gift cards, WhatsApp or an owner who's away" },
  misplaced: { prior: 4, says: "Describes land or a mobile home, not a home in San Francisco" },
  photoless: { prior: 0.7, says: "No photo" },
  copied: { prior: 1, says: "Its photo is also on a post in another part of the city" },
  confirmed: { prior: -1.5, says: "Listed on more than one site where landlords and managers list" },
} as const;
type Name = keyof typeof SIGNALS;
export type Signals = Record<Name, number>;
const NAMES = Object.keys(SIGNALS) as Name[];
const PRIOR_MEAN = NAMES.map((n) => SIGNALS[n].prior as number);

/** The precision (inverse variance) of the prior. At 5, about six reviews are needed to change the assessment of a type of listing. */
const PRIOR_PRECISION = 5;
/** The decision threshold on the estimated probability. */
export const LIKELY_SCAM = 0.5;

/** A labeled example. */
export interface Review {
  /** The label: true for a scam. The key keeps its first name, because saved reviews and outcomes use it. */
  fake: boolean;
  /** The features at the time, since the listing itself is eventually deleted. */
  signals: Partial<Signals>;
  /** The text of the listing, used to recognize it when it is posted again. */
  text?: string | null;
  /** The listing you reviewed. Its copies hold the same review. */
  home?: string;
}
export type Reviews = Record<string, Review>;

const OPEN_SITES = new Set(["added", "craigslist", "roomies", "spareroom"]);
const SHARED = /\b(roomm?ates?|shared?|housemates?|co-?living|co-?op|sro|en-?suite|hotel|hostel|pods?)\b/i;
const ROOM = /\brooms?\b/i;
const SHORT_STAY = /\b(week(ly|s)?|wk|night(ly|s)?|short[- ]?(term|notice)|airbnb|holidays?|winter|summer|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? ?\d{1,2})\b/i;
const PRESSURE = /\b(western union|moneygram|wire (me|the|transfer)|gift ?cards?|whats ?app|telegram|(before|without) (seeing|viewing)|out of (the )?(country|state)|overseas|missionary|mail (you )?the keys?)\b/i;

/** Text left over when a scammer reuses an old advertisement. */
const MISPLACED = /\b(\d+(\.\d+)? acres?|septic|mobile home|off route \d+|(steel|metal) garage|rv hook ?ups?)\b/i;

/** Evidence that requires comparing listings with each other. `copied` holds photos, the others listing ids. */
export interface Clues {
  copied: Set<string>;
  pasted: Set<string>;
  undercut: Set<string>;
}

const textOf = (r: Row) => `${r.title} ${r.description ?? ""} ${r.amenities.join(" ")}`;

/** Whether this one page of a home has a warning sign of its own, while the home also has a page on a managed site. */
export const risky = (row: Row, members: Row[], clues: Clues): boolean =>
  OPEN_SITES.has(row.source) && members.some((m) => !OPEN_SITES.has(m.source)) &&
  (PRESSURE.test(textOf(row)) || MISPLACED.test(textOf(row)) || clues.undercut.has(row.id) || clues.pasted.has(row.id));

export function signals(home: Row, members: Row[], clues: Clues): Signals {
  const text = textOf(home);
  // The home shows the text of its best copy. A scam that copies a real home would hide behind it.
  const said = [text, ...members.map(textOf)];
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
    pressure: Number(said.some((t) => PRESSURE.test(t))),
    misplaced: Number(said.some((t) => MISPLACED.test(t))),
    photoless: Number(!home.image),
    undercut: Number(members.some((m) => clues.undercut.has(m.id))),
    pasted: Number(members.some((m) => clues.pasted.has(m.id))),
    copied: Number(members.some((m) => clues.copied.has(m.image ?? ""))),
    confirmed: Number(new Set(members.map((m) => m.source).filter((s) => !OPEN_SITES.has(s))).size > 1),
  };
}

/** Photos that appear on posts more than a mile apart. */
function copiedPhotos(rows: Row[]): Set<string> {
  const first = new Map<string, Row>();
  const copied = new Set<string>();
  for (const row of rows) {
    if (!row.image || row.lat === null) continue;
    const other = first.get(row.image);
    if (!other) first.set(row.image, row);
    else if (meters(row.lat, row.lng!, other.lat!, other.lng!) > MILE) copied.add(row.image);
  }
  return copied;
}

const MILE = 1609;
const PASSAGE = 10; // words in a row
const passages = (text: string) => {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.slice(PASSAGE - 1).map((_, i) => words.slice(i, i + PASSAGE).join(" "));
};

/**
 * Cheap posts that repeat a passage from a cheap post in another part of the city, or from one you labeled a scam.
 * Honest managers reuse text all the time, so posts at normal rents are left out.
 */
function pastedText(rows: Row[], scams: string[]): Set<string> {
  const known = new Set(scams.flatMap(passages));
  const first = new Map<string, Row>();
  const pasted = new Set<string>();
  for (const row of rows) {
    if (!OPEN_SITES.has(row.source) || !row.description || (row.vs_median ?? -1) > -0.4) continue;
    for (const passage of passages(row.description)) {
      if (known.has(passage)) pasted.add(row.id);
      const other = first.get(passage);
      if (!other) first.set(passage, row);
      else if (row.lat !== null && other.lat !== null && meters(row.lat, row.lng!, other.lat, other.lng!) > MILE / 2)
        pasted.add(row.id).add(other.id);
    }
  }
  return pasted;
}

/** Posts asking under 70% of the lowest rent that managed sites show for that size in the same building. */
function undercutting(rows: Row[]): Set<string> {
  const lowest = new Map<string, number>();
  const key = (r: Row) => {
    const street = r.kind === "apartment" && r.active && r.price_min !== null && r.beds_min !== null && streetKey(r.address);
    return street ? `${street} ${r.beds_min}` : null;
  };
  for (const row of rows) {
    const home = OPEN_SITES.has(row.source) ? null : key(row);
    if (home) lowest.set(home, Math.min(row.price_min!, lowest.get(home) ?? Infinity));
  }
  return new Set(rows.filter((r) => OPEN_SITES.has(r.source) && r.price_min! < 0.7 * (lowest.get(key(r) ?? "") ?? 0)).map((r) => r.id));
}

export const investigate = (rows: Row[], reviews: Reviews): Clues => ({
  copied: copiedPhotos(rows),
  pasted: pastedText(rows, distinct(reviews).filter((r) => r.fake).map((r) => r.text ?? "")),
  undercut: undercutting(rows),
});

const vector = (s: Partial<Signals>) => NAMES.map((n) => s[n] ?? 0);
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const probability = (weights: number[], x: number[]) => 1 / (1 + Math.exp(-dot(weights, x)));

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

/** One review for each home, however many copies hold it. */
export const distinct = (reviews: Reviews): Review[] =>
  [...new Map(Object.entries(reviews).map(([id, r]) => [r.home ?? id, r])).values()];

/** The sample weight of an outcome. It is a noisier label than a review: users also flag spam, and scammers delete posts too. */
const OUTCOME = 0.3;

/** The maximum a posteriori weights: weighted log loss plus an L2 penalty toward the prior mean, by Newton's method. */
export function train(reviews: Review[], outcomes: Review[] = []): number[] {
  const example = (weight: number) => (r: Review) => ({ x: vector(r.signals), y: Number(r.fake), weight });
  const data = [...reviews.map(example(1)), ...outcomes.map(example(OUTCOME))];
  /** The objective that is minimized. */
  const loss = (w: number[]) => data.reduce((sum, { x, y, weight }) => {
    const z = dot(w, x);
    return sum + weight * (Math.max(z, 0) + Math.log1p(Math.exp(-Math.abs(z))) - y * z);
  }, w.reduce((sum, v, i) => sum + (PRIOR_PRECISION / 2) * (v - PRIOR_MEAN[i]) ** 2, 0));
  let weights = PRIOR_MEAN;
  for (let round = 0; round < (data.length ? 12 : 0); round++) {
    const gradient = weights.map((w, i) => PRIOR_PRECISION * (w - PRIOR_MEAN[i]));
    const hessian = NAMES.map((_, i) => NAMES.map((_, j) => (i === j ? PRIOR_PRECISION : 0)));
    for (const { x, y, weight } of data) {
      const p = probability(weights, x);
      x.forEach((xi, i) => {
        gradient[i] += weight * (p - y) * xi;
        x.forEach((xj, j) => (hessian[i][j] += weight * p * (1 - p) * xi * xj));
      });
    }
    const step = solve(hessian, gradient);
    // A full step can overshoot when many labels agree and then not converge, so it is halved until the loss falls.
    let size = 1;
    const next = () => weights.map((w, i) => w - size * step[i]);
    while (size > 1e-3 && loss(next()) > loss(weights)) size /= 2;
    weights = next();
  }
  return weights;
}

/** The estimated probability of a scam, and the features that contributed most to it, in log-odds. */
export function classify(weights: number[], s: Signals): { scam: number; reasons: { text: string; bad: boolean }[] } {
  const x = vector(s);
  const reasons = NAMES.map((n, i) => ({ text: SIGNALS[n].says as string, contribution: weights[i] * x[i] }))
    .filter((r) => r.text && Math.abs(r.contribution) > 0.3)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .map((r) => ({ text: r.text, bad: r.contribution > 0 }));
  if (!s.open) reasons.push({ text: "On a site where landlords and managers list", bad: false });
  return { scam: probability(weights, x), reasons };
}

export interface Report {
  reviews: number;
  /** Removed posts with a known outcome, and how many of them were flagged. */
  outcomes: number;
  flagged: number;
  /** How many of both were tested, and how many the prior weights classify correctly. */
  tested: number;
  before: number;
  /** The same after training, by leave-one-out cross-validation: each one is classified by a model fitted without it. */
  after: number;
}

const TESTED = 100;

export function report(reviews: Reviews, outcomes: Reviews): Report {
  const [mine, others] = [distinct(reviews), Object.values(outcomes)];
  const right = (weights: number[], r: Review) => probability(weights, vector(r.signals)) >= LIKELY_SCAM === r.fake;
  const tested = [...others, ...mine].slice(-TESTED);
  const but = (all: Review[], one: Review) => all.filter((r) => r !== one);
  return {
    reviews: mine.length,
    outcomes: others.length,
    flagged: others.filter((r) => r.fake).length,
    tested: tested.length,
    before: tested.filter((r) => right(PRIOR_MEAN, r)).length,
    after: tested.filter((r) => right(train(but(mine, r), but(others, r)), r)).length,
  };
}
