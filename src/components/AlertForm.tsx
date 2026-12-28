import { type FormEvent, useEffect, useState } from "react";
import { type Alert, summary } from "../shared/alerts";
import { alerts, onDevice } from "../client/api";
import type { Filters } from "../engine/model";

export function AlertForm({ filters }: { filters: Filters }) {
  const [alert, setAlert] = useState<Alert | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [gmail, setGmail] = useState(true);
  const [editing, setEditing] = useState(false);
  const load = () => alerts.getAlert().then(setAlert);
  useEffect(() => {
    if (!onDevice) Promise.all([load(), alerts.usesGmail().then(setGmail)]).catch((e) => setMessage(e.message));
  }, []);

  const run = (action: Promise<void>, done: string) => {
    setBusy(true);
    action.then(load).then(() => { setMessage(done); setEditing(false); }).catch((e) => setMessage(e.message)).finally(() => setBusy(false));
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const also = String(form.get("also")).split(/[\s,;]+/).filter(Boolean);
    run(alerts.putAlert({ email, also, password: String(form.get("password") ?? "") || null, filters }), `Sent a test email to ${email}.`);
  };

  return (
    <section>
      <h3>Email alerts</h3>
      {onDevice ? (
        <p>Your computer sends these. Set them up in the web app, under Settings.</p>
      ) : (
        <>
          <p>
            After each refresh, Vibe emails you homes that match your search, are new or just got cheaper,
            and cost no more than typical. It also tells you when a home you saved changes price or disappears.
          </p>
          {alert && (
            <p>
              On for {[alert.email, ...alert.also].join(", ")}: <strong>{summary(alert.filters)}</strong>.
            </p>
          )}
          {alert?.error && <p className="banner">{alert.error}.</p>}
          {!editing && (
            <div className="row">
              <button onClick={() => setEditing(true)}>{alert ? "Change" : "Set up email alerts"}</button>
              {alert && <button onClick={() => run(alerts.deleteAlert(), "Alerts are off.")} disabled={busy}>Turn off</button>}
            </div>
          )}
          {editing && <form key={alert?.email} onSubmit={save}>
            <label>{gmail ? "Gmail address" : "Your email address"}<input name="email" type="email" required defaultValue={alert?.email} /></label>
            <label>
              Also send to
              <input name="also" autoCapitalize="none" autoComplete="off" defaultValue={alert?.also.join(", ")} placeholder="Optional, such as a roommate" />
              <small>They get the same emails, from your address. Separate addresses with commas.</small>
            </label>
            {gmail && <label>
              App password
              <input name="password" type="password" autoComplete="off" required={!alert}
                placeholder={alert ? "Saved. Leave blank to keep it" : "16 letters"} />
              <small>
                Not your normal password. Create one at{" "}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">myaccount.google.com/apppasswords</a>.
              </small>
            </label>}
            <p>Search: <strong>{summary(filters)}</strong>. To change it, close this and set your filters first.</p>
            <div className="row">
              <button className="primary" disabled={busy}>
                {busy ? "Sending a test…" : alert ? "Switch to this search" : "Turn on alerts"}
              </button>
              <button type="button" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
