import { Share } from "@capacitor/share";
import { Copy, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import type { Listing } from "../engine/model";
import { price, size } from "../shared/format";
import { asText, subject } from "../shared/share";

/** Pick homes, then send them with whatever you already use. Vibe never sends anything itself. */
export function ShareDialog({ homes, onClose }: { homes: Listing[]; onClose: () => void }) {
  const [skipped, setSkipped] = useState<string[]>(homes.filter((l) => !l.active).map((l) => l.id));
  const [notes, setNotes] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => void Share.canShare().then(({ value }) => setCanShare(value)), []);

  const chosen = homes.length === 1 ? homes : homes.filter((l) => !skipped.includes(l.id));
  const text = asText(chosen, notes);
  const email = `mailto:?subject=${encodeURIComponent(subject(chosen))}&body=${encodeURIComponent(text)}`;
  const long = email.length > 2000; // more than some mail apps accept, such as Outlook
  const toggle = (id: string) => setSkipped((all) => (all.includes(id) ? all.filter((s) => s !== id) : [...all, id]));
  useEffect(() => setMessage(""), [text]);
  const copy = () => navigator.clipboard.writeText(text).then(() => setMessage("Copied"), () => setMessage("Couldn't copy. Select the text above instead."));
  // Closing the system's sheet without sending also lands in catch, and needs no message.
  const share = () => Share.share({ title: subject(chosen), text }).then(onClose, () => {});

  return (
    <Dialog title={homes.length === 1 ? "Share home" : `Share ${chosen.length} ${chosen.length === 1 ? "home" : "homes"}`} onClose={onClose}
      footer={canShare
        ? <button className="primary" onClick={share} disabled={!chosen.length}>Share</button>
        : <div className="pair">
            <button onClick={copy} disabled={!chosen.length}>{message || "Copy"}</button>
            <a className="button primary" href={chosen.length ? email : undefined}>Write an email</a>
          </div>}>
      {homes.length > 1 && (
        <section>
          <div className="rows">
            {homes.map((l) => (
              <label key={l.id}>
                <span>{price(l)} <small>{[size(l), l.neighborhood, !l.active && "no longer listed"].filter(Boolean).join(" · ")}</small></span>
                <input type="checkbox" checked={!skipped.includes(l.id)} onChange={() => toggle(l.id)} />
              </label>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3>Message</h3>
        <pre className="message">{text || "Pick at least one home."}</pre>
        {long && !canShare && <p className="hint">This may be too long for your mail app. If the email opens empty, use Copy instead.</p>}
      </section>
      <section>
        <div className="rows actions">
          {homes.some((l) => l.mark_note) && (
            <label>
              Include my notes
              <input type="checkbox" className="switch" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
            </label>
          )}
          {canShare && <button onClick={copy} disabled={!chosen.length}>{message || "Copy"} <Copy /></button>}
          {canShare && chosen.length > 0 && <a href={email}>Write an email <Mail /></a>}
        </div>
      </section>
    </Dialog>
  );
}
