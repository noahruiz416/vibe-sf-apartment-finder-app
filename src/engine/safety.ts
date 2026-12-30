/** Vibe's safety score for each neighborhood. scripts/safety.py makes the file and explains the score. */
import data from "./bundled/safety.json";

/** Everything is from 1 to 99, where 50 is the average of the city and more is safer. */
export interface Safety {
  score: number;
  /** From 1 (well below average) to 5 (well above). */
  level: number;
  feeling: number;
  violence: number;
  theft: number;
  traffic: number;
}

export const LEVELS = ["Well below average", "Below average", "About average", "Above average", "Well above average"];
export const PARTS = [["feeling", "Residents feel safe"], ["violence", "Little violence"], ["theft", "Little theft or damage"], ["traffic", "Few traffic injuries"]] as const;
const scores: Record<string, Safety> = data.neighborhoods;

/** Null if the city knows too little about the place, such as a park. */
export const safety = (neighborhood: string | null): Safety | null =>
  neighborhood !== null && Object.hasOwn(scores, neighborhood) ? scores[neighborhood] : null;
