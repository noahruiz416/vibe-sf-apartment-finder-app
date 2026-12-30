import { useState } from "react";
import { control } from "../client/api";

/** Saves a copy of your data and stops the server. */
export function ServerControls({ onStopped }: { onStopped: () => void }) {
  const [busy, setBusy] = useState<"save" | "stop" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = <T,>(name: "save" | "stop", action: () => Promise<T>, then: (result: T) => void) => {
    setBusy(name);
    setMessage(null);
    setError(null);
    action().then(then).catch((e) => setError(e.message)).finally(() => setBusy(null));
  };

  return (
    <section>
      <h3>Save or stop</h3>
      <p>Vibe saves your changes as you make them. <strong>Save progress</strong> also keeps a backup copy on this computer. Stopping Vibe does not delete anything.</p>
      <div className="row">
        <button className="primary" disabled={busy !== null}
          onClick={() => run("save", control.saveProgress, (folder) => setMessage(`Progress saved. Backup copy: ${folder}`))}>
          {busy === "save" ? "Saving…" : "Save progress"}
        </button>
        <button disabled={busy !== null} onClick={() => run("stop", control.stopServer, onStopped)}>
          {busy === "stop" ? "Stopping…" : "Stop Vibe"}
        </button>
      </div>
      {message && <p role="status" className="path">{message}</p>}
      {error && <p className="banner" role="alert">{error}</p>}
    </section>
  );
}

/** Replaces the app after the server stops, because nothing in it would work. */
export function Stopped() {
  return (
    <main className="stopped" role="status">
      <h1>Vibe has stopped</h1>
      <p>Your data is saved. You can close this tab.</p>
      <p>To start again, open a terminal and type <code>vibe</code>. If you run Vibe from a cloned repository, use <code>npm start</code> there.</p>
    </main>
  );
}
