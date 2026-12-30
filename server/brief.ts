import type { Listing } from "../src/engine/model";

/**
 * A list without the parts that only an open listing shows, because the browser asks for the list again on every key
 * you press. The interface gets the rest with `getListing`. A single result stays whole, because agents are told all about it.
 */
export const brief = (listings: Listing[]): Listing[] =>
  listings.length < 2 ? listings : listings.map((l) => ({
    ...l, description: null, offers: l.offers.map((o) => ({ ...o, history: [] })),
  }));
