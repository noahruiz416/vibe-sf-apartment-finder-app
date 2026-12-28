import { ArrowUp, MessageCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Agent, Message } from "../engine/agents";
import { conversation, MAX_LISTINGS } from "../shared/agents";
import { api } from "../client/api";
import type { Listing } from "../engine/model";
import { price } from "../shared/format";

interface Props {
  /** Hiding keeps the conversation for next time. */
  open: boolean;
  agents: Agent[];
  listings: Listing[];
  /** Agents would be told there are no homes. */
  loading: boolean;
  about: Listing | null;
  onClearAbout: () => void;
  onSetUp: () => void;
}
interface Said {
  /** An agent's id, or null for you. */
  agent: string | null;
  name: string;
  /** Null while the agent is thinking. */
  text: string | null;
  failed?: boolean;
}

const ONE = ["Is this worth seeing? What would worry you?", "Is the rent fair for what it is?", "What should I ask the landlord?"];
const MANY = ["Which three would you see first, and why?", "Which of these look like scams?", "Which is the best value?"];

export function AgentPanel({ open, agents, listings, loading, about, onClearAbout, onSetUp }: Props) {
  const [off, setOff] = useState<string[]>([]);
  const [thread, setThread] = useState<Said[]>([]);
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const chosen = agents.filter((a) => !off.includes(a.id));
  const busy = thread.some((s) => s.text === null);
  const count = Math.min(listings.length, MAX_LISTINGS);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread, open]);

  const ask = (text: string) => {
    if (busy || loading || !text.trim() || !chosen.length) return;
    setDraft("");
    const start = thread.length + 1;
    setThread([
      ...thread,
      { agent: null, name: "You", text: text.trim() },
      ...chosen.map((a) => ({ agent: a.id, name: a.name, text: null })),
    ]);
    chosen.forEach((agent, i) => {
      const finish = (result: Pick<Said, "text" | "failed">) =>
        setThread((t) => t.map((said, at) => (at === start + i ? { ...said, ...result } : said)));
      // Each agent sees your messages and its own replies, not the other agents'.
      const chat: Message[] = thread
        .filter((s) => !s.failed && s.text && (s.agent === null || s.agent === agent.id))
        .map((s) => ({ role: s.agent ? "assistant" : "user", content: s.text! }));
      chat.push({ role: "user", content: text.trim() });
      api
        .askAgent(agent.id, conversation(agent, listings, listings.length, chat))
        .then((reply) => finish({ text: reply }))
        .catch((e) => finish({ text: e.message, failed: true }));
    });
  };

  return (
    <aside className="panel" hidden={!open} aria-label="Ask agents">
      <h1>Ask</h1>
      {agents.length > 0 && <div className="panel-about">
        {about ? (
          <>
            <span>About {about.title}, {price(about)}</span>
            <button className="link" onClick={onClearAbout}>Use my results</button>
          </>
        ) : (
          <span>
            {count === 0
              ? "No homes to talk about. Try fewer filters."
              : count < listings.length
                ? `About the first ${count} of ${listings.length.toLocaleString("en-US")} homes in your list. Filter to change them.`
                : count === 1 ? "About the home in your list" : `About the ${count} homes in your list`}
          </span>
        )}
      </div>}
      {agents.length > 0 && (
        <div className="chips" role="group" aria-label="Agents to ask">
          {agents.map((a) => (
            <button key={a.id} aria-pressed={!off.includes(a.id)}
              onClick={() => setOff(off.includes(a.id) ? off.filter((x) => x !== a.id) : [...off, a.id])}>
              {a.name}
            </button>
          ))}
        </div>
      )}
      <div className="thread" aria-live="polite">
        {agents.length === 0 ? (
          <div className="empty">
            <MessageCircle />
            <h2>Get a second opinion</h2>
            <p>Connect your own AI agent and ask it about the homes you're looking at.</p>
            <button className="primary" onClick={onSetUp}>Connect an agent</button>
          </div>
        ) : (
          thread.length === 0 && (
            <div className="starters">
              {(about ? ONE : MANY).map((q) => (
                <button key={q} onClick={() => ask(q)} disabled={!chosen.length || !count}>{q}</button>
              ))}
            </div>
          )
        )}
        {thread.map((s, i) => (
          <div key={i} className={`said${s.agent ? "" : " user"}${s.failed ? " failed" : ""}`}>
            {s.agent && <b>{s.name}</b>}
            {s.text ?? "Thinking…"}
          </div>
        ))}
        <div ref={end} />
      </div>
      {agents.length > 0 && (
        <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
          <textarea aria-label="Message" rows={1} placeholder="Ask about these homes" value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(draft);
              }
            }} />
          <button className="icon primary" aria-label="Send" onMouseDown={(e) => e.preventDefault() /* or the tab bar comes back and moves this button mid-tap */} disabled={busy || loading || !draft.trim() || !chosen.length}><ArrowUp /></button>
        </form>
      )}
    </aside>
  );
}
