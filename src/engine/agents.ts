/** Agents on the phone. */
import { Capacitor } from "@capacitor/core";
import { Client, HttpError } from "./http";
import { oneAtATime } from "./queue";
import type { Storage } from "./storage";

export interface Agent {
  id: string;
  name: string;
  url: string;
  model: string;
  instructions: string;
  has_key: boolean;
}
/** `key: null` keeps the saved key. */
export type AgentInput = Omit<Agent, "id" | "has_key"> & { key: string | null };
export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

type Saved = Record<string, Omit<Agent, "id" | "has_key"> & { key: string }>;

const trimmed = (url: string) => url.trim().replace(/\/+$/, "");

export class Agents {
  private inTurn = oneAtATime();

  constructor(
    private storage: Storage,
    private client = new Client(0),
  ) {}

  private load = async (): Promise<Saved> => (await this.storage.read<Saved>("agents")) ?? {};

  async list(): Promise<Agent[]> {
    return Object.entries(await this.load()).map(([id, { key, ...agent }]) => ({ id, ...agent, has_key: Boolean(key) }));
  }

  put = (id: string, { key, ...agent }: AgentInput) => this.inTurn(async () => {
    if (!/^https?:\/\//.test(agent.url)) throw new Error("The address must start with http:// or https://");
    const saved = { ...(await this.load()) };
    const old = saved[id];
    // Never carry a key over to a different address.
    saved[id] = { ...agent, key: key ?? (old && trimmed(old.url) === trimmed(agent.url) ? old.key : "") };
    await this.storage.write("agents", saved);
  });

  remove = (id: string) => this.inTurn(async () => {
    const { [id]: _, ...rest } = await this.load();
    await this.storage.write("agents", rest);
  });

  async chat(id: string, messages: Message[]): Promise<string> {
    const agent = (await this.load())[id];
    if (!agent) throw new Error("No such agent");
    const base = trimmed(agent.url);
    let text: string;
    try {
      const reply = await this.client.request(base.endsWith("/chat/completions") ? base : `${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(agent.key && { Authorization: `Bearer ${agent.key}` }),
        },
        body: JSON.stringify({ model: agent.model, messages, stream: false }),
        timeout: 300_000,
        retry: false,
      });
      text = reply.text;
    } catch (error) {
      if (error instanceof HttpError) throw new Error(`${agent.name} answered ${why(error.text) ?? `HTTP ${error.status}`}`);
      throw new Error(`Could not reach ${agent.name}. Is it running, and on the same Wi-Fi?${Capacitor.isNativePlatform()
        ? " If your iPhone just asked about your local network, allow it and ask again. It's under Settings > Privacy & Security > Local Network." : ""}`);
    }
    let content: unknown;
    try {
      content = JSON.parse(text).choices[0].message.content;
    } catch {
      // handled below
    }
    // Some models put their thinking in the reply.
    if (typeof content === "string") content = content.replace(/^\s*<think>[\s\S]*?<\/think>/, "");
    if (typeof content !== "string" || !content.trim()) throw new Error(`${agent.name} sent a reply Vibe could not read`);
    return content.trim();
  }
}

/** The server's own explanation, such as "model not found". */
function why(text: string): string | null {
  try {
    const { error } = JSON.parse(text);
    const said = typeof error === "string" ? error : error?.message;
    return typeof said === "string" ? `"${said.slice(0, 300)}"` : null;
  } catch {
    return null;
  }
}
