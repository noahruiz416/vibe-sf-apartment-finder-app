/** Emails you homes worth a look after each refresh, from your own Gmail account to itself. */
import { createTransport } from "nodemailer";
import type { Alert, AlertApi } from "../src/shared/alerts";
import { summary } from "../src/shared/alerts";
import type { Engine } from "../src/engine";
import { EMPTY, type Listing } from "../src/engine/model";
import { LIKELY_SCAM } from "../src/engine/trust";
import type { Storage } from "../src/engine/storage";
import { oneAtATime } from "../src/engine/queue";
import { comparison, distance, dollars, place, price, size } from "../src/shared/format";

interface Saved extends Alert {
  password: string;
  /** Every matching post so far and its price then, so old news is never sent. */
  seen: Record<string, number | null>;
  /** Every post of your saved homes at the last check: the home's price (0 if unknown), or null once it is gone. */
  watched?: Record<string, number | null>;
  /** Sites that had listings at the last check. Everything on a new site is unseen, but that is not news. */
  sites?: string[];
  checked_at?: string;
}
interface Change {
  home: Listing;
  what: string;
}
const MOST_PEOPLE = 5;
const MOST = 20;
const TIMEOUT = 20_000;

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** At or under the typical rent, and probably real. */
const good = (l: Listing) => l.price_min !== null && l.scam < LIKELY_SCAM && (l.kind === "affordable" || (l.vs_median ?? 1) <= 0);

/** New since the last check, or cheaper than it was then. */
function news(l: Listing, { seen, sites, checked_at }: Saved): boolean {
  const known = l.offers.filter((o) => o.id in seen);
  if (!known.length) {
    if (sites && !l.offers.some((o) => sites.includes(o.source))) return false;
    // A post that was already up at the last check is one we missed then, unless a lower rent brought it into your search.
    const cheaper = l.previous_price !== null && l.previous_price > l.price_min!;
    return cheaper || !checked_at || !l.posted_at || Date.parse(l.posted_at) > Date.parse(checked_at) - 2 * 86_400_000;
  }
  return known.some((o) => o.price !== null && o.price < (seen[o.id] ?? Infinity));
}

const standing = (l: Listing) => (l.active ? (l.price_min ?? 0) : null);
const watching = (saved: Listing[]): NonNullable<Saved["watched"]> =>
  Object.fromEntries(saved.flatMap((l) => l.offers.map((o) => [o.id, standing(l)])));

/** What happened to the homes you saved. Homes saved since the last check have no news yet. */
function changes(saved: Listing[], before: NonNullable<Saved["watched"]>): Change[] {
  return saved.flatMap((home): Change[] => {
    const known = home.offers.find((o) => o.id in before);
    if (!known) return [];
    const [was, now] = [before[known.id], standing(home)];
    if (was === now) return [];
    if (now === null) return [{ home, what: "No longer listed" }];
    if (was === null) return [{ home, what: now ? `Listed again at ${dollars(now)}` : "Listed again" }];
    if (!was || !now) return [];
    return [{ home, what: `${now < was ? "Dropped" : "Went up"} from ${dollars(was)} to ${dollars(now)}` }];
  });
}

function compose(homes: Listing[], search: string, changed: Change[] = []) {
  const line = (l: Listing) => {
    const was = l.previous_price && l.previous_price > l.price_min! ? `was ${dollars(l.previous_price)}` : null;
    const facts = [size(l), place(l), comparison(l), l.muni_m !== null && `Muni ${distance(l.muni_m)}`, l.bart_m !== null && `${l.bart_name} BART ${distance(l.bart_m)}`];
    return { title: l.title, url: l.url, price: [price(l), was].filter(Boolean).join(", "), facts: facts.filter(Boolean).join(" · ") };
  };
  const lines = homes.slice(0, MOST).map(line);
  const news = changed.map(({ home, what }) => ({ ...line(home), price: what }));
  const more = homes.length > MOST ? `And ${homes.length - MOST} more in Vibe.` : "";
  const footer = homes.length > 0 && `Your search: ${search}. The new homes are new or just got cheaper, and cost no more than typical for their size and area.`;
  type Line = ReturnType<typeof line>;
  const plain = (l: Line) => `${l.price}: ${l.title}\n${l.facts}\n${l.url}`;
  const rich = (l: Line) => `<p><b>${escape(l.price)}</b> <a href="${escape(l.url)}" style="color:#b93a22">${escape(l.title)}</a><br>${escape(l.facts)}</p>`;
  return {
    subject: !homes.length ? `${changed.length === 1 ? "A home you saved" : `${changed.length} homes you saved`} changed: ${news[0].price}` : `${homes.length} good ${homes.length === 1 ? "home" : "homes"}: ${lines[0].price}, ${lines[0].facts.split(" · ").slice(0, 2).join(", ")}`,
    text: [news.length && "HOMES YOU SAVED", ...news.map(plain), news.length && lines.length && "NEW HOMES", ...lines.map(plain), more, footer].filter(Boolean).join("\n\n"),
    html: `<div style="font:16px/1.5 system-ui,sans-serif;max-width:600px;color:#17262e">${[
      news.length && "<h3>Homes you saved</h3>", ...news.map(rich),
      news.length && lines.length && "<h3>New homes</h3>", ...lines.map(rich),
      more && `<p>${more}</p>`, footer && `<p style="color:#566871;font-size:14px">${escape(footer)}</p>`,
    ].filter(Boolean).join("")}</div>`,
  };
}

export class Alerts implements AlertApi {
  constructor(
    private storage: Storage,
    private engine: Engine,
    /** Another mail server than Gmail's, such as smtps://user:password@mail.example.com */
    private server?: string,
  ) {
    if (!server) return;
    const url = URL.canParse(server) ? new URL(server) : null;
    if (!url || !/^smtps?:$/.test(url.protocol) || url.hash || url.pathname.length > 1)
      throw new Error("VIBE_SMTP_URL should look like smtps://user:password@mail.example.com. In the password, write # as %23, / as %2F and @ as %40");
  }

  private inTurn = oneAtATime();

  /** An alert from an earlier version lacks the filters that came later. */
  private async read(): Promise<Saved | null> {
    const saved = await this.storage.read<Saved>("alert");
    return saved && { ...saved, filters: { ...EMPTY, ...saved.filters } };
  }

  usesGmail = async () => !this.server;

  async getAlert(): Promise<Alert | null> {
    const saved = await this.read();
    if (!saved) return null;
    const { password: _, seen: __, watched: ___, sites: ____, checked_at: _____, ...alert } = saved;
    return { ...alert, also: alert.also ?? [] };
  }

  private send({ email, password, also = [] }: Pick<Saved, "email" | "password"> & { also?: string[] }, mail: { subject: string; text: string; html?: string }) {
    // smtp: starts without encryption. Without requireTLS, someone on the network can keep it that way and read the password.
    const server = this.server ? { url: this.server, requireTLS: !LOCAL.test(new URL(this.server).hostname) } : { host: "smtp.gmail.com", port: 465, secure: true, auth: { user: email, pass: password } };
    const patience = { connectionTimeout: TIMEOUT, greetingTimeout: TIMEOUT, socketTimeout: TIMEOUT };
    return createTransport({ ...server, ...patience }).sendMail({ from: email, to: [email, ...also], ...mail });
  }

  private matches = (filters: Alert["filters"]) =>
    this.engine.getListings({ ...filters, view: "all", max_age_days: "", sort: "value" }, null);

  private saved = () => this.engine.getListings({ ...EMPTY, view: "saved" }, null);

  putAlert = ({ email, also, password, filters }: Parameters<AlertApi["putAlert"]>[0]) => this.inTurn(async () => {
    if (also.length > MOST_PEOPLE) throw new Error(`Up to ${MOST_PEOPLE} other people can get these emails`);
    const wrong = also.find((a) => !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(a));
    if (wrong) throw new Error(`"${wrong}" isn't an email address`);
    const old = await this.storage.read<Saved>("alert");
    const saved: Saved = {
      email,
      also,
      filters,
      password: password?.replace(/\s/g, "") ?? (old?.email === email ? old.password : ""),
      last_sent: old?.last_sent ?? null,
      error: null,
      seen: remember({}, await this.matches(filters)),
      watched: watching(await this.saved()),
      sites: await this.sites(),
      checked_at: new Date().toISOString(),
    };
    try {
      // Only to you: nobody else needs the test.
      await this.send({ ...saved, also: [] }, {
        subject: "Vibe alerts are on",
        text: `You'll get an email when Vibe finds a good home for this search: ${summary(filters)}. You'll also hear when a home you saved changes price or disappears.`,
      });
    } catch (error) {
      throw new Error(this.explain(error));
    }
    await this.storage.write("alert", saved);
  });

  private sites = async () => (await this.engine.getMeta()).sources.filter((s) => s.count).map((s) => s.name);

  deleteAlert = () => this.inTurn(() => this.storage.write("alert", null));

  /** Call after a refresh. Returns how many homes were in the email. */
  check = (): Promise<number> => this.inTurn(async () => {
    const saved = await this.read();
    if (!saved) return 0;
    const found = await this.matches(saved.filters);
    const mine = await this.saved();
    const changed = changes(mine, saved.watched ?? {});
    const told = new Set(changed.map((c) => c.home.id));
    const homes = found.filter((l) => good(l) && news(l, saved) && l.status !== "saved" && !told.has(l.id));
    const count = homes.length + changed.length;
    try {
      if (count) await this.send(saved, compose(homes, summary(saved.filters), changed));
    } catch (error) {
      // Leave `seen` alone, so the same homes go out next time.
      await this.storage.write("alert", { ...saved, error: this.explain(error) });
      throw error;
    }
    await this.storage.write("alert", {
      ...saved,
      error: null,
      last_sent: count ? new Date().toISOString() : saved.last_sent,
      seen: remember(saved.seen, found),
      watched: watching(mine),
      sites: await this.sites(),
      checked_at: new Date().toISOString(),
    });
    return count;
  });

  private explain(error: unknown) {
    if ((error as { code?: string }).code !== "EAUTH") return `Couldn't send the email: ${(error as Error).message}`;
    return this.server
      ? "The mail server didn't accept the name and password in VIBE_SMTP_URL"
      : "Gmail didn't accept that. Use an app password, not your normal one";
  }
}

const remember = (seen: Saved["seen"], homes: Listing[]): Saved["seen"] => ({
  ...seen,
  ...Object.fromEntries(homes.flatMap((h) => h.offers.map((o) => [o.id, o.price ?? seen[o.id] ?? null]))),
});
