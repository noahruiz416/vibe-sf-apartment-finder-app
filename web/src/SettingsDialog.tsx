import { Capacitor } from "@capacitor/core";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Agent } from "./agents";
import { deleteAgent, onDevice, putAgent } from "./api";
import { getReminder, setReminder } from "./engine/reminder";

interface Props {
  agents: Agent[];
  onAgentsChanged: () => void;
  onClose: () => void;
}

export function SettingsDialog({ agents, onAgentsChanged, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Agent | "new" | null>(agents.length ? null : "new");
  const [reminder, setTime] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const old = editing === "new" ? null : editing;

  useEffect(() => {
    dialog.current!.showModal();
    if (Capacitor.isNativePlatform()) getReminder().then(setTime).catch(() => {});
  }, []);

  const run = (action: Promise<unknown>, then: () => void) =>
    action.then(() => { setError(null); then(); }).catch((e) => setError(e.message));

  const changeReminder = (time: string | null) => run(setReminder(time), () => setTime(time));

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const id = old?.id ?? `agent-${Date.now().toString(36)}`;
    const agent = {
      name: text("name"),
      url: text("url"),
      model: text("model"),
      instructions: text("instructions"),
      key: text("key") || (form.has("forget") ? "" : null),
    };
    run(putAgent(id, agent), () => { setEditing(null); onAgentsChanged(); });
  };

  return (
    <dialog ref={dialog} onClose={onClose}>
      <div className="panel-head">
        <h2>Settings</h2>
        <button onClick={() => dialog.current!.close()}>Done</button>
      </div>
      {error && <p className="banner" role="alert">{error}</p>}

      <section>
        <h3>Daily listings</h3>
        {onDevice ? (
          <>
            <p>
              Vibe collects new listings the first time you open it each day. A reminder can prompt
              you; iPhone apps can't reliably download in the background.
            </p>
            <label className="row">
              <input type="checkbox" checked={reminder !== null}
                onChange={(e) => changeReminder(e.target.checked ? "08:00" : null)} />
              Remind me every day
              {reminder !== null && (
                <input type="time" aria-label="Reminder time" value={reminder}
                  onChange={(e) => e.target.value && changeReminder(e.target.value)} />
              )}
            </label>
          </>
        ) : (
          <p>
            Run <code>vibe schedule 07:00</code> once on this computer. It collects listings every
            day at that time, even when Vibe is closed.
          </p>
        )}
      </section>

      <section>
        <h3>Agents</h3>
        {agents.map((a) => (
          <div key={a.id} className="row agent">
            <span><strong>{a.name}</strong> <small>{a.url}</small></span>
            <span className="row">
              <button onClick={() => setEditing(a)}>Edit</button>
              <button onClick={() => run(deleteAgent(a.id), () => { if (old?.id === a.id) setEditing(null); onAgentsChanged(); })}>Remove</button>
            </span>
          </div>
        ))}
        {editing ? (
          <form key={old?.id ?? "new"} onSubmit={save}>
            <label>Name<input name="name" required maxLength={60} defaultValue={old?.name} placeholder="Skeptic" /></label>
            <label>
              Address
              <input name="url" type="url" required maxLength={500} defaultValue={old?.url}
                autoCapitalize="none" autoCorrect="off"
                placeholder={onDevice ? "http://my-mac.local:11434/v1" : "http://localhost:11434/v1"} />
              <small>
                Any OpenAI-compatible server: your harness, Ollama, LM Studio or a hosted model.
                {onDevice && " Use your computer's name, not localhost, and stay on the same Wi-Fi."}
              </small>
            </label>
            <label>Model<input name="model" maxLength={200} defaultValue={old?.model} autoCapitalize="none" autoCorrect="off" placeholder="llama3.3" /></label>
            <label>
              API key
              <input name="key" type="password" autoComplete="off" maxLength={500}
                placeholder={old?.has_key ? "Saved. Leave blank to keep it" : "Only if it needs one"} />
            </label>
            {old?.has_key && <label className="row"><span><input type="checkbox" name="forget" /> Forget the saved key</span></label>}
            <label>
              Instructions
              <textarea name="instructions" maxLength={4000} defaultValue={old?.instructions}
                placeholder="You are skeptical. I work in SoMa, have a cat and can pay up to $3,500." />
            </label>
            <div className="row">
              <button className="primary">Save agent</button>
              {agents.length > 0 && <button type="button" onClick={() => setEditing(null)}>Cancel</button>}
            </div>
          </form>
        ) : (
          <div><button onClick={() => setEditing("new")}>Add an agent</button></div>
        )}
        <p><small>Asking an agent sends it the listings on screen and your notes about them.</small></p>
      </section>
    </dialog>
  );
}
