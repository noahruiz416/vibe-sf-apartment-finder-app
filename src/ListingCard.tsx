import { useEffect, useRef, useState } from "react";
import type { Listing, Status } from "./engine/model";
import { ago, comparison, day, distance, price, size, timeline } from "./format";

interface Props {
  listing: Listing;
  selected: boolean;
  labels: Record<string, string>;
  onSelect: () => void;
  onAsk: () => void;
  onMark: (status: Status, note: string) => void;
}

const KIND = { apartment: null, room: null, sublet: "Sublet", affordable: "Income-restricted" };

export function ListingCard({ listing: l, selected, labels, onSelect, onAsk, onMark }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [note, setNote] = useState(l.mark_note);
  const [broken, setBroken] = useState(false);
  const photo = l.image && !broken;
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  const site = (o: Listing["offers"][number]) =>
    o.source === "added" ? new URL(o.url).hostname.replace(/^www\.|^m\./, "") : (labels[o.source] ?? o.source);
  const compared = comparison(l);
  const place = [l.address?.split(",")[0], l.neighborhood].filter(Boolean).join(", ");
  const dropped = l.previous_price && l.price_min && l.previous_price > l.price_min;

  return (
    <article ref={ref} className={`card${selected ? " selected" : ""}`}>
      <button className={photo ? "photo" : "photo none"} onClick={onSelect} aria-label={`Show ${l.title} on the map`}>
        {photo ? (
          <img src={l.image!} alt="" loading="lazy" onError={() => setBroken(true)} />
        ) : (
          <span>No photo</span>
        )}
      </button>
      <div className="body">
        <div className="top">
          {l.is_new && <span className="new">New</span>}
          <strong className="price">{price(l)}</strong>
          {dropped && <s>${l.previous_price!.toLocaleString("en-US")}</s>}
          <span className="size">{size(l)}</span>
        </div>
        <h3>
          <a href={l.url} target="_blank" rel="noopener noreferrer">
            {l.title}
          </a>
        </h3>
        {place && <p className="place">{place}</p>}
        {l.low_price ? (
          <p className="warn">
            {compared}. Could be a shared room, a teaser price or a scam. See it before you pay
            anything.
          </p>
        ) : (
          compared && <p className={l.vs_median! < -0.03 ? "good" : "muted"}>{compared}</p>
        )}
        {l.note && <p className="note">{l.note}</p>}
        <p className="facts">
          {!l.active && <b>No longer listed</b>}
          {KIND[l.kind] && <b>{KIND[l.kind]}</b>}
          {l.miles !== null && <span>{l.miles} mi to your place</span>}
          {l.muni_m !== null && <span>Muni {distance(l.muni_m)}</span>}
          {l.bart_m !== null && (
            <span>
              {l.bart_name} BART {distance(l.bart_m)}
            </span>
          )}
          {l.pets !== null && <span>{l.pets ? "Pets OK" : "No pets"}</span>}
          {l.incidents !== null && (
            <span title="Police incident reports within 400 m in the last 90 days. Busy commercial areas always score higher.">
              {l.incidents} incident reports nearby (more than {l.incidents_pct}% of listings)
            </span>
          )}
        </p>
        <details>
          <summary>History</summary>
          <ul>{timeline(l, site).map((e) => <li key={e.at + e.text}><time dateTime={e.at}>{day(e.at)}</time> {e.text}</li>)}</ul>
        </details>
        {l.status === "saved" && (
          <textarea
            aria-label="Your note"
            placeholder="Add a note: called, tour Tuesday at 5…"
            value={note}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== l.mark_note && onMark("saved", note)}
          />
        )}
        <div className="actions">
          <button
            aria-pressed={l.status === "saved"}
            onClick={() => onMark(l.status === "saved" ? null : "saved", l.status === "saved" ? "" : note)}
          >
            {l.status === "saved" ? "Saved" : "Save"}
          </button>
          <button onClick={() => onMark(l.status === "hidden" ? null : "hidden", "")}>
            {l.status === "hidden" ? "Unhide" : "Hide"}
          </button>
          <button onClick={onAsk}>Ask agents</button>
          <span className="offers">
            {l.offers.slice(0, 3).map((o) => (
              <a key={o.id} href={o.url} target="_blank" rel="noopener noreferrer">
                {site(o)}
                {o.price !== null && o.price !== l.price_min && ` $${o.price.toLocaleString("en-US")}`}
              </a>
            ))}
            {l.offers.length > 3 && <span>+{l.offers.length - 3}</span>}
            {l.posted_at && <time dateTime={l.posted_at}>{ago(l.posted_at)}</time>}
          </span>
        </div>
      </div>
    </article>
  );
}
