import { Capacitor } from "@capacitor/core";
import { type FormEvent, useEffect, useState } from "react";
import { AlertForm } from "./AlertForm";
import type { Agent } from "../engine/agents";
import { api, onDevice } from "../client/api";
import { Dialog } from "./Dialog";
import { ServerControls } from "./ServerControls";
import type { Filters } from "../engine/model";
import type { Report } from "../engine/trust";
import { getReminder, setReminder } from "../engine/reminder";

interface Props {
  agents: Agent[];
  /** The current search, for email alerts. */
  filters: Filters;
  onAgentsChanged: () => void;
  /** Show the listings most worth reviewing. */
  onReview: () => void;
  /** The server has ended, so the app cannot work any more. */
  onStopped: () => void;
  onClose: () => void;
}

export function SettingsDialog({ agents, filters, onAgentsChanged, onReview, onStopped, onClose }: Props) {
  const [editing, setEditing] = useState<Agent | "new" | null>(null);
  const [reminder, setTime] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const old = editing === "new" ? null : editing;

  useEffect(() => {
    api.getReport().then(setReport).catch((e) => setError(e.message));
    if (Capacitor.isNativePlatform()) getReminder().then(setTime).catch(() => {});
  }, []);

  const run = (action: Promise<unknown>, then: () => void) =>
    action.then(() => { setError(null); then(); }).catch((e) => setError(e.message));

  const changeReminder = (time: string | null) => {
    setTime(time);
    setReminder(time).then(() => setError(null), async (e) => { setError(e.message); setTime(await getReminder()); });
  };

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
    run(api.putAgent(id, agent), () => { setEditing(null); onAgentsChanged(); });
  };

  return (
    <Dialog title="Settings" onClose={onClose}>
      {error && <p className="banner" role="alert">{error}</p>}

      {!onDevice && <ServerControls onStopped={onStopped} />}

      <section>
        <h3>Daily listings</h3>
        {onDevice ? (
          <>
            <p>
              Vibe collects new listings the first time you open it each day. A reminder can prompt
              you; iPhone apps can't reliably download in the background.
            </p>
            <div className="rows"><label>
              Remind me every day
              <span className="row">
              {reminder !== null && (
                <input type="time" aria-label="Reminder time" value={reminder}
                  onChange={(e) => e.target.value && changeReminder(e.target.value)} />
              )}
              <input type="checkbox" className="switch" checked={reminder !== null}
                onChange={(e) => changeReminder(e.target.checked ? "08:00" : null)} />
              </span>
            </label></div>
          </>
        ) : (
          <p>
            On a Mac or Linux, run <code>vibe schedule 07:00</code> once in a terminal. It collects listings every
            day at that time, even when Vibe is closed. In a cloned repository, use <code>npm run schedule 07:00</code>.
          </p>
        )}
      </section>

      <AlertForm filters={filters} />

      <section>
        <h3>Scam classifier</h3>
        {report && report.tested > 0 ? (
          <>
            <p>
              Trained on {report.reviews} {report.reviews === 1 ? "review" : "reviews"} of yours
              and {report.outcomes} old Craigslist {report.outcomes === 1 ? "post" : "posts"}, {report.flagged} of them flagged for removal.
            </p>
            <div className="rows">
              <div>Correct before training <span>{report.before} of {report.tested}</span></div>
              <div>Correct after training <span>{report.after} of {report.tested}</span></div>
            </div>
            <p className="hint">Leave-one-out: each one is tested on a model trained without it. {report.tested < 20 && "With fewer than about 20, these numbers are unreliable."}</p>
          </>
        ) : (
          <p>Vibe estimates the probability that a listing is a scam. It is trained on your reviews and on what happens to old Craigslist posts.</p>
        )}
        <div><button onClick={onReview}>Review suspicious listings</button></div>
      </section>

      <section>
        <h3>Agents</h3>
        {agents.map((a) => (
          <div key={a.id} className="row agent">
            <span><strong>{a.name}</strong> <small>{a.url}</small></span>
            <span className="row">
              <button onClick={() => setEditing(a)}>Edit</button>
              <button onClick={() => run(api.deleteAgent(a.id), () => { if (old?.id === a.id) setEditing(null); onAgentsChanged(); })}>Remove</button>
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
              <button type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        ) : (
          <div><button onClick={() => setEditing("new")}>Add an agent</button></div>
        )}
        <p><small>Asking an agent sends it the listings on screen, your notes about them, and the names of your places with the travel times.</small></p>
      </section>
    </Dialog>
  );
}
