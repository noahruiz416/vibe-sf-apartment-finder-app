import { Heart } from "lucide-react";
import { useState } from "react";
import type { Listing } from "./engine/model";
import { dollars, price, size, verdict } from "./format";
import { LIKELY_FAKE } from "./engine/trust";
import { Victorians } from "./Victorians";

/** The photo, or some painted houses when there isn't one that loads. */
export function Photo({ listing: l }: { listing: Listing }) {
  const [broken, setBroken] = useState(false);
  const found = l.image && !broken;
  return (
    <div className={found ? "photo" : "photo none"}>
      {found ? (
        <img src={l.image!} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <Victorians id={l.id} />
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

/** Something smells. */
const Fishy = () => (
  <svg className="fishy" viewBox="0 0 24 16" aria-hidden="true">
    <path fillRule="evenodd" d="M1 2l6 4.2C9 3 12 1.5 15 1.5c4 0 7 3 8.5 6.5-1.5 3.5-4.5 6.5-8.5 6.5-3 0-6-1.5-8-4.700L1 14l1.5-6zM18 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
  </svg>
);

/** Just enough to decide whether to look closer. The rest is in Detail. */
export function ListingCard({ listing: l, onOpen, onSave }: Props) {
  const said = verdict(l);
  const saved = l.status === "saved";
  const place = [l.neighborhood, l.miles !== null && `${l.miles} mi away`].filter(Boolean).join(" · ");
  return (
    <article className="card">
      <button className="open" onClick={onOpen}>
        <Photo listing={l} />
        {!l.active ? <span className="badge">No longer listed</span> : l.is_new && <span className="badge">New</span>}
        <span className="body">
          <Price listing={l} />
          <span>{size(l) || l.title}</span>
          {place && <span className="muted">{place}</span>}
          {said && <span className={said.tone}>{l.fake >= LIKELY_FAKE && <Fishy />}{said.text}</span>}
          {l.status && l.mark_note && <span className="muted note">“{l.mark_note}”</span>}
        </span>
      </button>
      <button className="heart" aria-pressed={saved} aria-label={saved ? "Remove from saved" : "Save"} onClick={onSave}>
        <Heart key={String(saved)} />
      </button>
    </article>
  );
}
