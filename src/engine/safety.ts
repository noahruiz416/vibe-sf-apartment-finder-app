/** Vibe's safety score for each neighborhood and its smaller areas. scripts/safety.py makes the file, and docs/pipeline.md explains the score. */
import data from "./bundled/safety.json";

/** Everything is from 1 to 99, where 50 is the average of the city and more is safer. */
export interface Safety {
  score: number;
  /** From 1 (well below average) to 5 (well above). */
  level: number;
  /** Null if too few residents answered the survey. */
  feeling: number | null;
  violence: number;
  calls: number;
  theft: number;
  traffic: number;
}

export const LEVELS = ["Well below average", "Below average", "About average", "Above average", "Well above average"];
export const PARTS = [["feeling", "Residents feel safe"], ["violence", "Little reported violence"], ["calls", "Few 911 calls about violence"], ["theft", "Little theft or damage"], ["traffic", "Few traffic injuries"]] as const;
const areas: Record<string, Safety> = data.areas;
const neighborhoods: Record<string, Safety> = data.neighborhoods;

/** The score of the smaller area if it has one, or else of the neighborhood. Null if the city knows too little, as for a park. */
export function safety({ neighborhood, area }: { neighborhood: string | null; area?: string | null }): (Safety & { place: string }) | null {
  if (area && Object.hasOwn(areas, area)) return { ...areas[area], place: area };
  if (neighborhood && Object.hasOwn(neighborhoods, neighborhood)) return { ...neighborhoods[neighborhood], place: neighborhood };
  return null;
}
