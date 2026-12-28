/** Listings as plain text, which pastes well into any message or email. */
import type { Listing } from "../engine/model";
import { LIKELY_SCAM } from "../engine/trust";
import { comparison, place, price, size } from "./format";

export function asText(homes: Listing[], notes: boolean): string {
  return homes
    .map((l) => {
      return [
        [l.short ? `${price(l)} for a short stay` : `${price(l)}/month`, size(l)].filter(Boolean).join(" · "),
        place(l) || l.title,
        l.scam < LIKELY_SCAM ? comparison(l) : "Caution: this listing may be a scam",
        !l.active && "No longer listed",
        notes && l.mark_note && `Note: ${l.mark_note}`,
        l.url,
      ].filter(Boolean).join("\n");
    })
    .join("\n\n");
}

export const subject = (homes: Listing[]) =>
  homes.length === 1
    ? [price(homes[0]), size(homes[0]), homes[0].neighborhood].filter(Boolean).join(", ")
    : `${homes.length} homes in San Francisco`;
