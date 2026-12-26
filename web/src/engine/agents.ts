/** Agents on the phone. Mirrors vibe/agents.py: any OpenAI-style chat completions endpoint. */
import type { Agent, AgentInput, Message } from "../agents";
import { Client, HttpError } from "./http";
import type { Storage } from "./storage";

type Saved = Record<string, Omit<Agent, "id" | "has_key"> & { key: string }>;

export class Agents {
  constructor(
    private storage: Storage,
    private client = new Client(0),
  ) {}

  private load = async (): Promise<Saved> => (await this.storage.read<Saved>("agents")) ?? {};

  async list(): Promise<Agent[]> {
    return Object.entries(await this.load()).map(([id, { key, ...agent }]) => ({ id, ...agent, has_key: Boolean(key) }));
  }

  async put(id: string, { key, ...agent }: AgentInput) {
    if (!/^https?:\/\//.test(agent.url)) throw new Error("The address must start with http:// or https://");
    const saved = await this.load();
    const old = saved[id];
    // Never carry a key over to a different address.
    saved[id] = { ...agent, key: key ?? (old?.url === agent.url ? old.key : "") };
    await this.storage.write("agents", saved);
  }

  async remove(id: string) {
    const { [id]: _, ...rest } = await this.load();
    await this.storage.write("agents", rest);
  }

  async chat(id: string, messages: Message[]): Promise<string> {
    const agent = (await this.load())[id];
    if (!agent) throw new Error("No such agent");
    const base = agent.url.replace(/\/+$/, "");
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
      if (error instanceof HttpError) throw new Error(`${agent.name} answered HTTP ${error.status}`);
      throw new Error(`Could not reach ${agent.name}. Is it running, and on the same Wi-Fi?`);
    }
    let content: unknown;
    try {
      content = JSON.parse(text).choices[0].message.content;
    } catch {
      // handled below
    }
    if (typeof content !== "string" || !content.trim()) throw new Error(`${agent.name} sent a reply Vibe could not read`);
    return content.trim();
  }
}
