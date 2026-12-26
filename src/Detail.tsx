import { ChevronRight, EyeOff, Heart, MapPin, MessageCircle } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Dialog } from "./Dialog";
import type { Listing, Status } from "./engine/model";
import { ago, comparison, day, distance, dollars, size, timeline } from "./format";
import { Photo, Price } from "./ListingCard";

interface Props {
  listing: Listing;
  /** Names of the sites, by source. */
  labels: Record<string, string>;
  onMark: (status: Status, note: string) => void;
  onAsk: () => void;
  onMap: () => void;
  onClose: () => void;
}

const KIND = { apartment: null, room: "Private room", sublet: "Sublet", affordable: "Income-restricted" };

export function Detail({ listing: l, labels, onMark, onAsk, onMap, onClose }: Props) {
  const [note, setNote] = useState(l.mark_note);
  const saved = l.status === "saved";
  const site = (o: Listing["offers"][number]) =>
    o.source === "added" ? new URL(o.url).hostname.replace(/^www\.|^m\./, "") : (labels[o.source] ?? o.source);
  const compared = comparison(l);
  const place = [l.address?.split(",")[0], l.neighborhood].filter(Boolean).join(", ");
  const facts: [string, ReactNode][] = [
    ["Type", KIND[l.kind]],
    ["To your place", l.miles !== null && `${l.miles} mi`],
    ["Muni", l.muni_m !== null && distance(l.muni_m)],
    ["BART", l.bart_m !== null && `${distance(l.bart_m)}, ${l.bart_name}`],
    ["Pets", l.pets !== null && (l.pets ? "Allowed" : "Not allowed")],
    ["Posted", l.posted_at && ago(l.posted_at)],
  ];

  return (
    <Dialog
      title={l.neighborhood ?? "Listing"}
      onClose={onClose}
      action={
        <button className="icon heart" aria-pressed={saved} aria-label={saved ? "Remove from saved" : "Save"}
          onClick={() => onMark(saved ? null : "saved", saved ? "" : note)}>
          <Heart />
        </button>
      }
      footer={
        <a className="button primary" href={l.url} target="_blank" rel="noopener noreferrer">
          View on {site(l.offers.find((o) => o.id === l.id) ?? l.offers[0])}
        </a>
      }
    >
      <Photo listing={l} />
      <section className="intro">
        <Price listing={l} />
        <p>{size(l)}</p>
        <h3>{l.title}</h3>
        {place && <p className="muted">{place}</p>}
        {!l.active && <p className="warn">No longer listed. Last seen {day(l.last_seen)}.</p>}
      </section>

      {l.low_price ? (
        <p className="callout">
          <b>{compared}.</b> It could be a shared room, a teaser price or a scam. See it before you pay anything.
        </p>
      ) : (
        compared && <p className={l.vs_median! < -0.03 ? "callout good" : "callout plain"}>{compared}</p>
      )}

      {saved && (
        <textarea aria-label="Your note" placeholder="Add a note" value={note} maxLength={2000} rows={2}
          onChange={(e) => setNote(e.target.value)} onBlur={() => note !== l.mark_note && onMark("saved", note)} />
      )}

      <section>
        <dl className="rows">
          {facts.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          {l.incidents !== null && (
            <div>
              <dt>Police reports</dt>
              <dd>{l.incidents} nearby in 90 days <small>More than {l.incidents_pct}% of listings. Busy areas score higher.</small></dd>
            </div>
          )}
        </dl>
        {l.note && <p className="hint">{l.note}</p>}
      </section>

      <section>
        <h3>History</h3>
        <dl className="rows">
          {timeline(l, site).toReversed().map((e) => <div key={e.at + e.text}><dt>{day(e.at)}</dt><dd>{e.text}</dd></div>)}
        </dl>
      </section>

      {l.offers.length > 1 && (
        <section>
          <h3>Listed on {l.offers.length} pages</h3>
          <div className="rows">
            {l.offers.map((o) => (
              <a key={o.id} href={o.url} target="_blank" rel="noopener noreferrer">
                {site(o)} <span>{o.price !== null && dollars(o.price)} <ChevronRight /></span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="rows actions">
          {l.lat !== null && <button className="phone" onClick={onMap}>Show on map <MapPin /></button>}
          <button onClick={onAsk}>Ask your agents <MessageCircle /></button>
          <button onClick={() => onMark(l.status === "hidden" ? null : "hidden", "")}>
            {l.status === "hidden" ? "Unhide" : "Hide this listing"} <EyeOff />
          </button>
        </div>
      </section>
    </Dialog>
  );
}
