// @vitest-environment node
/** Runs a tiny mail server, so the real sending code is tested. Listings are invented. */
import { createServer } from "node:net";
import { expect, test } from "vitest";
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
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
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
  await engine.refresh();
  expect(await watcher.check()).toBe(1);
  expect(again.mails[2]).toContain("No longer listed");
  expect(await watcher.check()).toBe(0);
  await expect(watcher.putAlert({ email: "me@example.com", also: ["not an address"], password: null, filters: EMPTY })).rejects.toThrow("isn't an email");
  again.close();
});
