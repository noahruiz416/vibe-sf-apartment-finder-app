/** Emails you homes worth a look after each refresh, from your own Gmail account to itself. */
import { createTransport } from "nodemailer";
import type { Alert, AlertApi } from "../src/alerts";
import { summary } from "../src/alerts";
import type { Engine } from "../src/engine";
import type { Listing } from "../src/engine/model";
import { LIKELY_FAKE } from "../src/engine/trust";
import type { Storage } from "../src/engine/storage";
import { comparison, distance, price, size } from "../src/format";

interface Saved extends Alert {
  password: string;
  /** Every matching post so far and its price then, so old news is never sent. */
  seen: Record<string, number | null>;
}
const MOST = 20;
const TIMEOUT = 20_000;

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** At or under the typical rent, and probably real. */
const good = (l: Listing) => l.price_min !== null && l.fake < LIKELY_FAKE && (l.kind === "affordable" || (l.vs_median ?? 1) <= 0);

/** New since the last check, or cheaper than it was then. */
function news(l: Listing, seen: Saved["seen"]): boolean {
  const known = l.offers.filter((o) => o.id in seen);
  return !known.length || known.some((o) => o.price !== null && o.price < (seen[o.id] ?? 0));
}

export function compose(homes: Listing[], search: string) {
  const shown = homes.slice(0, MOST);
  const lines = shown.map((l) => {
    const place = [l.address?.split(",")[0], l.neighborhood].filter(Boolean).join(", ");
    const was = l.previous_price && l.previous_price > l.price_min! ? `was $${l.previous_price.toLocaleString("en-US")}` : null;
    const facts = [size(l), place, comparison(l), l.muni_m !== null && `Muni ${distance(l.muni_m)}`, l.bart_m !== null && `${l.bart_name} BART ${distance(l.bart_m)}`];
    return { title: l.title, url: l.url, price: [price(l), was].filter(Boolean).join(", "), facts: facts.filter(Boolean).join(" · ") };
  });
  const more = homes.length > MOST ? `And ${homes.length - MOST} more in Vibe.` : "";
  const footer = `Your search: ${search}. These are new or just got cheaper, and cost no more than typical for their size and area.`;
  return {
    subject: `${homes.length} good ${homes.length === 1 ? "home" : "homes"}: ${lines[0].price}, ${lines[0].facts.split(" · ").slice(0, 2).join(", ")}`,
    text: [...lines.map((l) => `${l.price}: ${l.title}\n${l.facts}\n${l.url}`), more, footer].filter(Boolean).join("\n\n"),
    html: `<div style="font:16px/1.5 system-ui,sans-serif;max-width:600px;color:#17262e">${lines
      .map((l) => `<p><b>${escape(l.price)}</b> <a href="${escape(l.url)}" style="color:#b93a22">${escape(l.title)}</a><br>${escape(l.facts)}</p>`)
      .join("")}<p>${more}</p><p style="color:#566871;font-size:14px">${escape(footer)}</p></div>`,
  };
}

export class Alerts implements AlertApi {
  constructor(
    private storage: Storage,
    private engine: Engine,
    /** Another mail server than Gmail's, such as smtps://user:password@mail.example.com */
    private server?: string,
  ) {}

  async getAlert(): Promise<Alert | null> {
    const saved = await this.storage.read<Saved>("alert");
    if (!saved) return null;
    const { password: _, seen: __, ...alert } = saved;
    return alert;
  }

  private send({ email, password }: Pick<Saved, "email" | "password">, mail: { subject: string; text: string; html?: string }) {
    const server = this.server ? { url: this.server } : { host: "smtp.gmail.com", port: 465, secure: true, auth: { user: email, pass: password } };
    const patience = { connectionTimeout: TIMEOUT, greetingTimeout: TIMEOUT, socketTimeout: TIMEOUT };
    return createTransport({ ...server, ...patience }).sendMail({ from: email, to: email, ...mail });
  }

  private matches = (filters: Alert["filters"]) =>
    this.engine.getListings({ ...filters, view: "all", max_age_days: "", sort: "value" }, null);

  async putAlert({ email, password, filters }: Parameters<AlertApi["putAlert"]>[0]) {
    const old = await this.storage.read<Saved>("alert");
    const saved: Saved = {
      email,
      filters,
      password: password?.replaceAll(" ", "") ?? (old?.email === email ? old.password : ""),
      last_sent: old?.last_sent ?? null,
      error: null,
      seen: remember({}, await this.matches(filters)),
    };
    try {
      await this.send(saved, {
        subject: "Vibe alerts are on",
        text: `You'll get an email when Vibe finds a good home for this search: ${summary(filters)}.`,
      });
    } catch (error) {
      throw new Error(explain(error));
    }
    await this.storage.write("alert", saved);
  }

  deleteAlert = () => this.storage.write("alert", null);

  /** Call after a refresh. Returns how many homes were sent. */
  async check(): Promise<number> {
    const saved = await this.storage.read<Saved>("alert");
    if (!saved) return 0;
    const found = await this.matches(saved.filters);
    const homes = found.filter((l) => good(l) && news(l, saved.seen));
    try {
      if (homes.length) await this.send(saved, compose(homes, summary(saved.filters)));
    } catch (error) {
      // Leave `seen` alone, so the same homes go out next time.
      await this.storage.write("alert", { ...saved, error: explain(error) });
      throw error;
    }
    await this.storage.write("alert", {
      ...saved,
      error: null,
      last_sent: homes.length ? new Date().toISOString() : saved.last_sent,
      seen: remember(saved.seen, found),
    });
    return homes.length;
  }
}

const remember = (seen: Saved["seen"], homes: Listing[]): Saved["seen"] => ({
  ...seen,
  ...Object.fromEntries(homes.flatMap((h) => h.offers.map((o) => [o.id, o.price]))),
});

const explain = (error: unknown) =>
  (error as { code?: string }).code === "EAUTH"
    ? "Gmail didn't accept that. Use an app password, not your normal one"
    : `Couldn't send the email: ${(error as Error).message}`;
