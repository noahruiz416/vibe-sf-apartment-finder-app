/** Email alerts. The server sends them, so they only exist in the web app. */
import type { Filters } from "../engine/model";
import { LEVELS } from "../engine/safety";

export interface Alert {
  email: string;
  /** Other people who get the same emails, such as a roommate. */
  also: string[];
  filters: Filters;
  last_sent: string | null;
  /** Why the last email failed, if it did. */
  error: string | null;
}
export interface AlertApi {
  /** False when VIBE_SMTP_URL is set, which needs no app password. */
  usesGmail(): Promise<boolean>;
  getAlert(): Promise<Alert | null>;
  /** Sends a test email before saving. `password: null` keeps the saved one. */
  putAlert(alert: { email: string; also: string[]; password: string | null; filters: Filters }): Promise<void>;
  deleteAlert(): Promise<void>;
}
export const ALERT_METHODS = ["usesGmail", "getAlert", "putAlert", "deleteAlert"] as const satisfies (keyof AlertApi)[];

/** A search in words, such as "1 bed, up to $3,000, Mission". */
export function summary(f: Filters): string {
  const money = (n: string) => `$${Number(n).toLocaleString("en-US")}`;
  const beds = f.beds.map((b) => (b === "0" ? "studio" : b === "4" ? "4+ bed" : `${b} bed`));
  const parts = [
    f.q && `"${f.q}"`, beds.join(" or "), f.kind.join(" or "),
    f.price_min && `from ${money(f.price_min)}`, f.price_max && `up to ${money(f.price_max)}`,
    [...f.neighborhood, ...f.area].join(" or "),
    f.not_neighborhood.length + f.not_area.length > 0 && `not in ${[...f.not_neighborhood, ...f.not_area].join(" or ")}`,
    ...f.feature, f.pets && "pets allowed",
    f.sqft_min && `${f.sqft_min}+ sq ft`, f.baths_min && `${f.baths_min}+ baths`,
    f.bart_max_m && `within ${(Number(f.bart_max_m) / 1609).toFixed(2)} miles of BART`,
    f.safety_min && `safety score ${LEVELS[Number(f.safety_min) - 1]?.toLowerCase()} or better`,
    f.source.length && `on ${f.source.join(" or ")}`,
    f.not_source.length && `not only on ${f.not_source.join(" or ")}`,
  ];
  return parts.filter(Boolean).join(", ") || "any home in San Francisco";
}
