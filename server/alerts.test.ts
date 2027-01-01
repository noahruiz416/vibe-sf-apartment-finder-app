// @vitest-environment node
/** Runs a tiny mail server, so the real sending code is tested. Listings are invented. */
import { createServer } from "node:net";
import { expect, test, vi } from "vitest";
import { Engine } from "../src/engine";
import { Client } from "../src/engine/http";
import { EMPTY, listing, type Raw } from "../src/engine/model";
import { Alerts } from "./alerts";

const HOODS = { features: [{ properties: { nhood: "Testville" }, geometry: { type: "Polygon", coordinates: [[[-123, 37], [-122, 37], [-122, 38], [-123, 38], [-123, 37]]] } }] };

async function mailbox() {
  const mails: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    let mail = "";
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (data) {
        mail += text;
        if (!mail.endsWith("\r\n.\r\n")) return;
        mails.push(mail.replaceAll("=\r\n", "").replaceAll("=3D", "="));
        [data, mail] = [false, ""];
        socket.write("250 ok\r\n");
      } else if (text.startsWith("DATA")) {
        data = true;
        socket.write("354 go\r\n");
      } else if (text.startsWith("QUIT")) socket.end("221 bye\r\n");
      else socket.write("250 ok\r\n");
    });
  });
  await new Promise<void>((done) => server.listen(0, process.platform === "linux" ? "0.0.0.0" : "127.0.0.1", done));
  return { mails, url: `smtp://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => server.close() };
}

test("emails only good homes that are new or cheaper, once", async () => {
  const box = await mailbox();
  const make = (id: string, price_min: number, title = `Home ${id}`) =>
    listing({ source: "craigslist", external_id: id, url: `https://example.com/${id}`, title, price_min, beds_min: 1, lat: 37.5, lng: -122.5 });
  const usual = Array.from({ length: 9 }, (_, i) => make(`u${i}`, 3000 + i));
  let found: Raw[] = usual;
  const files = new Map<string, unknown>();
  const storage = { read: async <T>(n: string) => (files.get(n) ?? null) as T | null, write: async (n: string, v: unknown) => void files.set(n, v) };
  const engine = new Engine(
    storage,
    [{ name: "craigslist", label: "", fetch: async () => ({ listings: found, complete: true, warnings: [] }) }],
    () => new Client(0, async (url) => ({ status: 200, url, text: JSON.stringify(url.includes("geojson") ? HOODS : []) })),
  );
  const alerts = new Alerts(storage, engine, box.url);
  await engine.refresh();
  await alerts.putAlert({ email: "me@example.com", also: ["roommate@example.com"], password: "a b", filters: { ...EMPTY, price_max: "3200" } });
  expect(box.mails).toHaveLength(1);
  expect(box.mails[0]).toContain("up to $3,200");
  expect(await alerts.getAlert()).not.toHaveProperty("password");
  expect(await alerts.check()).toBe(0); // nothing changed

  found = [...usual, make("new", 2800, "Sunny <b>flat</b>"), make("scam", 900), make("over", 5000), make("dear", 3190)];
  await engine.refresh();
  expect(await alerts.check()).toBe(1);
  expect(box.mails[1]).toContain("1 good home: $2,800");
  expect(box.mails[1]).toContain("Sunny &lt;b&gt;flat&lt;/b&gt;");
  expect(await alerts.check()).toBe(0);

  found = [...found.filter((f) => f.id !== "craigslist:dear"), make("dear", 2900)];
  await engine.refresh();
  box.close();
  await expect(alerts.check()).rejects.toThrow(); // the mail server is down
  expect((await alerts.getAlert())!.error).toContain("Couldn't send");
  const again = await mailbox();
  expect(await new Alerts(storage, engine, again.url).check()).toBe(1); // so it goes out later
  expect(again.mails[0]).toContain("was $3,190");

  // Saved homes are news whenever they change, whatever the search.
  await engine.setMark("craigslist:over", "saved", "");
  const watcher = new Alerts(storage, engine, again.url);
  expect(await watcher.check()).toBe(0);
  found = [...found.filter((f) => f.id !== "craigslist:over"), make("over", 4500)];
  await engine.refresh();
  expect(await watcher.check()).toBe(1);
  expect(again.mails[1]).toContain("Dropped from $5,000 to $4,500");
  expect(again.mails[1]).toContain("To: me@example.com, roommate@example.com");
  found = found.filter((f) => f.id !== "craigslist:over");
  await engine.refresh();
  expect(await watcher.check()).toBe(0); // one miss can be a hiccup
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 });
  await engine.refresh();
  vi.useRealTimers();
  expect(await watcher.check()).toBe(1);
  expect(again.mails[2]).toContain("No longer listed");
  expect(await watcher.check()).toBe(0);
  // Saved by a version without some of today's filters
  const { area: _, ...older } = EMPTY;
  await storage.write("alert", { ...(await storage.read<object>("alert")), filters: older });
  expect((await watcher.getAlert())!.filters).toEqual(EMPTY);
  await expect(watcher.putAlert({ email: "me@example.com", also: ["not an address"], password: null, filters: EMPTY })).rejects.toThrow("isn't an email");
  again.close();
});

/** An engine with stub sources, and alerts that go to a local test SMTP server. */
async function setUp(sites: Record<string, () => Raw[]>, url?: string) {
  const box = await mailbox();
  const files = new Map<string, unknown>();
  const storage = { read: async <T>(n: string) => (files.get(n) ?? null) as T | null, write: async (n: string, v: unknown) => void files.set(n, v) };
  const sources = Object.entries(sites).map(([name, get]) => ({ name, label: "", fetch: async () => ({ listings: get(), complete: true, warnings: [] }) }));
  const engine = new Engine(storage, sources, () => new Client(0, async (url) => ({ status: 200, url, text: JSON.stringify(url.includes("geojson") ? HOODS : []) })));
  return { box, engine, alerts: new Alerts(storage, engine, url ?? box.url) };
}
const home = (source: string, id: string, price_min: number | null) =>
  listing({ source, external_id: id, url: `https://example.com/${id}`, title: `Home ${id}`, price_min, beds_min: 1, lat: 37.5, lng: -122.5 });
const usual = Array.from({ length: 9 }, (_, i) => home("appfolio", `u${i}`, 3000 + i));
const ALERT = { email: "me@example.com", also: [], password: "a\u00a0b c", filters: EMPTY };

test("a site's first listings are not news, and neither are homes you saved yourself", async () => {
  let [late, more]: Raw[][] = [[], []];
  const { box, engine, alerts } = await setUp({ appfolio: () => [...usual, ...more], rentsfnow: () => late });
  await alerts.putAlert(ALERT); // before the first refresh
  await engine.refresh();
  expect(await alerts.check()).toBe(0);
  late = [home("rentsfnow", "1", 2000)];
  await engine.refresh();
  expect(await alerts.check()).toBe(0);

  more = [home("appfolio", "mine", 2500), home("appfolio", "unpriced", null)];
  await engine.refresh();
  await engine.setMark("appfolio:mine", "saved", "");
  expect(await alerts.check()).toBe(0);
  more = [home("appfolio", "mine", 2500), home("appfolio", "unpriced", 2600)];
  await engine.refresh();
  expect(await alerts.check()).toBe(1); // it has a rent now
  expect(box.mails.at(-1)).toContain("$2,600");
  box.close();
});

test("turning alerts off while an email is going out keeps them off", async () => {
  let more: Raw[] = [];
  const { box, engine, alerts } = await setUp({ appfolio: () => [...usual, ...more] });
  await engine.refresh();
  await alerts.putAlert(ALERT);
  more = [home("appfolio", "new", 2500)];
  await engine.refresh();
  expect(await Promise.all([alerts.check(), alerts.check(), alerts.deleteAlert()])).toEqual([1, 0, undefined]);
  expect(await alerts.getAlert()).toBeNull();
  expect(box.mails).toHaveLength(2);
  box.close();
});

test("explains a mail server address it cannot use", async () => {
  for (const url of ["smtps://me:pa#ss@mail.example.com", "smtps://me:pa/ss@mail.example.com", "mail.example.com", "https://example.com"])
    await expect(setUp({}, url)).rejects.toThrow("VIBE_SMTP_URL should look like");
});

test("the password is never sent without encryption, except on this computer", async () => {
  const box = await mailbox();
  const storage = { read: async () => null, write: async () => {} };
  const engine = new Engine(storage, [], () => new Client(0, async (url) => ({ status: 200, url, text: "[]" })));
  const alert = { email: "me@example.com", also: [], password: "x", filters: EMPTY };
  // Another name for this computer that does not look like one
  const elsewhere = new Alerts(storage, engine, box.url.replace("127.0.0.1", "127.0.0.2").replace("//", "//me:secret@"));
  await expect(elsewhere.putAlert(alert)).rejects.toThrow("Couldn't send");
  await new Alerts(storage, engine, box.url).putAlert(alert);
  expect(box.mails).toHaveLength(1);
  box.close();
});
