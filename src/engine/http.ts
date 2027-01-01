/** HTTP client with a pause between requests to the same host. */
import { Capacitor, CapacitorHttp } from "@capacitor/core";

const USER_AGENT = "Mozilla/5.0 (compatible; VibeApartmentFinder/0.1)";
const RETRY = new Set([500, 502, 503, 504]);
/** The site does not want this request, so repeating it would ignore the answer. */
const REFUSED = [401, 403, 429];

export interface Reply {
  status: number;
  url: string;
  text: string;
}
export interface Options {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
  /** Off for requests that must not be repeated, such as asking an agent. */
  retry?: boolean;
}
export type Transport = (url: string, options: Options) => Promise<Reply>;

/** On the iPhone, outside the web view, so cross-origin rules do not apply. */
const native: Transport = async (url, { method = "GET", headers, body, timeout = 30_000 }) => {
  const r = await CapacitorHttp.request({
    url,
    method,
    headers: { "User-Agent": USER_AGENT, ...headers },
    data: body,
    responseType: "text",
    connectTimeout: timeout,
    readTimeout: timeout,
  });
  if (r.data === undefined) throw new Error(`${new URL(url).host} sent a page that can't be read`);
  // The plugin parses JSON replies itself, so convert them back to text for the parsers.
  const text = typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? "");
  return { status: r.status, url: r.url || url, text };
};

/** On the server. */
const node: Transport = async (url, { method = "GET", headers, body, timeout = 30_000 }) => {
  const r = await fetch(url, {
    method,
    headers: { "User-Agent": USER_AGENT, ...headers },
    body,
    signal: AbortSignal.timeout(timeout),
  });
  return { status: r.status, url: r.url, text: await r.text() };
};

export class HttpError extends Error {
  constructor(
    public status: number,
    host: string,
    public text = "",
  ) {
    super(
      REFUSED.includes(status)
        ? `${host} refused the request (HTTP ${status})`
        : `${host} answered HTTP ${status}`,
    );
  }
}
export const refused = (error: unknown) => error instanceof HttpError && REFUSED.includes(error.status);

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export class Client {
  private queues = new Map<string, Promise<unknown>>();
  private last = new Map<string, number>();

  constructor(
    private delay = 1000,
    private transport: Transport = Capacitor.isNativePlatform() ? native : node,
  ) {}

  /** Requests to one host run one at a time, `delay` apart. Hosts run side by side. */
  request(url: string, options: Options = {}): Promise<Reply> {
    const host = new URL(url).host;
    const run = (this.queues.get(host) ?? Promise.resolve()).then(() => this.send(host, url, options));
    this.queues.set(host, run.catch(() => {}));
    return run;
  }

  private async send(host: string, url: string, options: Options): Promise<Reply> {
    for (let attempt = 0; ; attempt++) {
      const last = this.last.get(host);
      if (last !== undefined) {
        const wait = last + this.delay * 4 ** attempt - performance.now();
        if (wait > 0) await sleep(wait);
      }
      let reply: Reply;
      try {
        reply = await this.transport(url, options);
      } catch (error) {
        if (attempt === 2 || options.retry === false) throw error;
        continue;
      } finally {
        this.last.set(host, performance.now()); // unlike the time of day, this never jumps
      }
      if (RETRY.has(reply.status) && attempt < 2 && options.retry !== false) continue;
      if (reply.status >= 400) throw new HttpError(reply.status, host, reply.text);
      return reply;
    }
  }

  async text(url: string, headers?: Record<string, string>): Promise<string> {
    return (await this.request(url, { headers })).text;
  }

  async json(url: string, headers?: Record<string, string>): Promise<any> {
    return JSON.parse(await this.text(url, headers));
  }
}

export const withParams = (url: string, params: Record<string, string | number>) =>
  `${url}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
