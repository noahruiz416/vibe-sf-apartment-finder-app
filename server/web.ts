/** The web server: the interface and the methods it may call. It has no login, so only this computer may reach it. */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join } from "node:path";

export type Method = (...args: unknown[]) => Promise<unknown>;

const MAX_BODY = 5_000_000;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml",
};
/**
 * A second line of defense against listing text, which strangers write: no script but our own runs, and nothing but
 * photos and map tiles loads from elsewhere. Other websites cannot show Vibe in a frame and trick you into clicking in it.
 */
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'", "connect-src 'self'",
  "img-src 'self' data: http: https:", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

async function body(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request.setEncoding("utf8")) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Error("Request too large");
  }
  return JSON.parse(text);
}

/** Listen on 127.0.0.1 only. `folder` holds the built interface. */
export function webServer(api: Map<string, Method>, folder: string) {
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const reply = (status: number, type: string, content: string | Buffer) =>
      response.writeHead(status, { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": POLICY }).end(content);
    // There is no login, so other websites must not reach this. Refusing foreign host names stops
    // DNS rebinding, and requiring JSON makes browsers ask permission, which is never given.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")) return reply(403, "text/plain", "Forbidden");
    const path = new URL(`http://localhost${request.url}`).pathname;
    if (path.startsWith("/api/")) {
      const method = api.get(path.slice("/api/".length));
      if (!method || request.method !== "POST" || request.headers["content-type"] !== "application/json")
        return reply(404, "text/plain", "Not found");
      try {
        const result = await method(...(await body(request)));
        return reply(200, "application/json", JSON.stringify({ result }));
      } catch (error) {
        return reply(400, "application/json", JSON.stringify({ error: (error as Error).message }));
      }
    }
    const file = join(folder, path === "/" ? "index.html" : path); // the URL parser has removed any ".."
    const content = await readFile(file).catch(() => null);
    return content ? reply(200, TYPES[extname(file)] ?? "application/octet-stream", content) : reply(404, "text/plain", "Not found");
  };
  return createServer((request, response) => {
    answer(request, response).catch(() => response.writeHead(400).end());
  });
}
