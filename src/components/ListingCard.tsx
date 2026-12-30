import { Heart } from "lucide-react";
import { useState } from "react";
import type { Listing } from "../engine/model";
import { neighborhood, dollars, price, size, verdict } from "../shared/format";

/** The photo, or the neighborhood's name when no photo loads. */
export function Photo({ listing: l }: { listing: Listing }) {
  const [broken, setBroken] = useState(false);
  const found = l.image && !broken;
  return (
    <div className={found ? "photo" : "photo none"}>
      {found ? (
        <img src={l.image!} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span>{l.neighborhood ?? "No photo"}</span>
      )}
    </div>
  );
}

export function Price({ listing: l }: { listing: Listing }) {
  const dropped = l.previous_price && l.price_min && l.previous_price > l.price_min;
  return (
    <span className="price">
      {price(l)} {dropped && <s>{dollars(l.previous_price!)}</s>}
    </span>
  );
}

interface Props {
  listing: Listing;
  onOpen: () => void;
  onSave: () => void;
}

/** A summary of the home. Detail shows the rest. */
export function ListingCard({ listing: l, onOpen, onSave }: Props) {
  const said = verdict(l);
  const saved = l.status === "saved";
  const dimensions = size(l);
  const place = [neighborhood(l), l.trips[0] && (l.trips[0].minutes === null ? `${l.trips[0].miles} mi to ${l.trips[0].to}` : `${l.trips[0].minutes} min to ${l.trips[0].to}`)].filter(Boolean).join(" · ");
  return (
    <article className="card">
      <button className="open" onClick={onOpen}>
        <Photo listing={l} />
        {!l.active ? <span className="badge">No longer listed</span> : l.is_new && <span className="badge">New</span>}
        <span className="body">
          <Price listing={l} />
          <span>{dimensions || l.title}</span>
          {(place || dimensions) && <span className="muted">{place || l.title}</span>}
          {said && <span className={said.tone}>{said.text}</span>}
          {l.status && l.mark_note && <span className="muted note">“{l.mark_note}”</span>}
        </span>
      </button>
      <button className="heart" aria-pressed={saved} aria-label={`Save ${l.title}`} onClick={onSave}>
        <Heart />
      </button>
    </article>
  );
}
