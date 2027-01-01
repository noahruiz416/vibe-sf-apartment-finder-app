import { Check, ChevronRight, CircleAlert, EyeOff, Heart, MapPin, MessageCircle, Share, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../client/api";
import { type Amenity, WALK } from "../engine/amenities";
import { Dialog } from "./Dialog";
import { rentControlled, VIOLATION_YEARS } from "../engine/buildings";
import type { Listing, Status } from "../engine/model";
import { EVICTION_YEARS, PROJECT_YEARS } from "../engine/nearby";
import { LEVELS, PARTS, safety } from "../engine/safety";
import { TENANT_YEARS } from "../engine/tenants";
import { LIKELY_SCAM } from "../engine/trust";
import { ago, comparison, day, distance, dollars, goodPrice, percent, place, route, size, tenantRent, timeline } from "../shared/format";
import { Photo, Price } from "./ListingCard";

interface Props {
  listing: Listing;
  /** Names of the sites, by source. */
  labels: Record<string, string>;
  onMark: (status: Status, note: string) => void;
  /** Null takes the answer back. */
  onReview: (scam: boolean | null) => void;
  /** Deletes a listing you added. */
  onRemove: () => void;
  /** Opens your places, to add or change one. */
  onPlaces: () => void;
  onShare: () => void;
  onAsk: () => void;
  onMap: () => void;
  onClose: () => void;
}

const AMENITIES: Record<string, string> = {
  park: "Parks", playground: "Playgrounds", grocery: "Groceries", corner: "Corner stores", cafe: "Cafes", restaurant: "Restaurants",
  bar: "Bars", pharmacy: "Pharmacies", gym: "Gyms", laundry: "Laundromats", library: "Libraries",
};
const KIND = { apartment: null, room: "Private room", sublet: "Sublet", affordable: "Income-restricted" };

export function Detail({ listing: l, labels, onMark, onReview, onRemove, onPlaces, onShare, onAsk, onMap, onClose }: Props) {
  const [note, setNote] = useState(l.mark_note);
  const saved = l.status === "saved";
  const keep = () => saved && note !== l.mark_note && onMark("saved", note);
  useEffect(() => {
    const timer = setTimeout(keep, 600);
    return () => clearTimeout(timer);
  }, [note]);
  // Leaving the app does not blur the note, and iOS may never bring it back.
  useEffect(() => {
    const leaving = () => document.hidden && keep();
    document.addEventListener("visibilitychange", leaving);
    return () => document.removeEventListener("visibilitychange", leaving);
  });
  const safe = safety(l);
  const [around, setAround] = useState<Amenity[] | null>(null);
  useEffect(() => {
    let stale = false;
    api.getAmenities(l.id).then((found) => stale || setAround(found)).catch(() => {}); // the listing is still useful without it
    return () => { stale = true; };
  }, [l.id, l.lat, l.lng]);
  const site = (o: Listing["offers"][number]) =>
    o.source === "added" ? new URL(o.url).hostname.replace(/^www\.|^m\./, "") : (labels[o.source] ?? o.source);
  const compared = comparison(l);
  const doubtful = l.scam >= LIKELY_SCAM;
  const facts: [string, ReactNode][] = [
    ["Type", KIND[l.kind]],
    ["Area", l.area !== l.neighborhood && l.area],
    ["Muni", l.muni_m !== null && distance(l.muni_m)],
    ["BART", l.bart_m !== null && `${distance(l.bart_m)}, ${l.bart_name}`],
    ["Move in", l.available],
    ["Pets", l.pets !== null && (l.pets ? "Allowed" : "Not allowed")],
    ["Posted", l.posted_at && ago(l.posted_at)],
  ];

  return (
    <Dialog
      title={l.neighborhood ?? "Listing"}
      onClose={onClose}
      action={
        <>
        <button className="icon heart" aria-pressed={saved} aria-label="Save"
          onClick={() => onMark(saved ? null : "saved", note)}>
          <Heart />
        </button>
        <button className="icon" aria-label="Share" onClick={onShare}><Share /></button>
        </>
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
        {place(l) && <p className="muted">{place(l)}</p>}
        {!l.active && <p className="warn">No longer listed. Last seen {day(l.last_seen)}.</p>}
      </section>

      {l.short && <p className="callout plain">This is a stay of less than four weeks. The price may cover the whole stay.</p>}
      {compared && <p className={goodPrice(l) ? "callout good" : "callout plain"}>{compared}</p>}

      <section>
        <h3>Is it a scam?</h3>
        <div className="rows trust">
          <div className={doubtful ? "warn" : ""}>
            <b>{l.review ? l.review === "scam" ? "You marked this a scam" : "You marked this legitimate" : doubtful ? `${percent(l.scam)} likely to be a scam` : `${percent(1 - l.scam)} likely to be legitimate`}</b>
          </div>
          {l.reasons.map((r) => <div key={r.text}>{r.text} {r.bad ? <CircleAlert className="warn" /> : <Check className="good" />}</div>)}
        </div>
        {doubtful && <p className="hint">See it in person before you pay anything.</p>}
        <div className="pair">
          <button aria-pressed={l.review === "legitimate"} onClick={() => onReview(l.review === "legitimate" ? null : false)}>Legitimate</button>
          <button aria-pressed={l.review === "scam"} onClick={() => onReview(l.review === "scam" ? null : true)}>Scam</button>
        </div>
        <p className="hint">{!l.review ? "This is an estimate. Your review trains the model." : l.review === "scam" && !saved ? "Added to the training data and moved to Hidden." : "Added to the training data."}</p>
      </section>

      {saved && (
        <textarea aria-label="Your note" placeholder="Add a note" value={note} maxLength={2000} rows={2}
          onChange={(e) => setNote(e.target.value)} onBlur={keep} />
      )}

      <section>
        <dl className="rows">
          {facts.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          {l.tenants && (
            <div>
              <dt>Tenants pay</dt>
              <dd>{tenantRent(l.tenants)} <small>Typical for {l.tenants.homes.toLocaleString("en-US")} homes this size within ¼ mile, rented in the last {TENANT_YEARS} years. Reported by owners.</small></dd>
            </div>
          )}
          {safe && (
            <div>
              <dt>Safety score</dt>
              <dd>{safe.score} of 100, {LEVELS[safe.level - 1].toLowerCase()} <small>For all of {safe.place}. 50 is the city's average. {PARTS.filter(([key]) => safe[key] !== null).map(([key, label]) => `${label} ${safe[key]}`).join(" · ")}</small></dd>
            </div>
          )}
          {l.incidents !== null && (
            <div>
              <dt>Police reports</dt>
              <dd>{l.incidents} nearby in 90 days <small>Theft, violence and damage. More than {l.incidents_pct}% of listings. Busy areas have more.</small></dd>
            </div>
          )}
          {typeof l.noise === "number" && (
            <div>
              <dt>Noise complaints</dt>
              <dd>{l.noise} places nearby in a year <small>More than {l.noise_pct}% of listings. Busy areas score higher.</small></dd>
            </div>
          )}
          {typeof l.projects === "number" && (
            <div>
              <dt>Construction</dt>
              <dd>{l.projects || "No"} large {l.projects === 1 ? "project" : "projects"} within 330 feet <small>Unfinished permits from the last {PROJECT_YEARS} years. Work may not have started.</small></dd>
            </div>
          )}
          {l.evictions && (
            <div>
              <dt>Eviction notices</dt>
              <dd>{l.evictions.notices || "None"} on this block <small>{l.evictions.no_fault > 0 && `${l.evictions.no_fault} for an owner moving in or leaving the rental business. `}Filed in the last {EVICTION_YEARS} years, not necessarily for this building.</small></dd>
            </div>
          )}
        </dl>
        {l.note && <p className="hint">{l.note}</p>}
      </section>

      {l.lat !== null && (
        <section>
          <h3>Getting around</h3>
          {l.trips.length > 0 && (
            <dl className="rows">
              {l.trips.map((t) => (
                <div key={t.to}>
                  <dt>{t.to}</dt>
                  <dd>{t.minutes === null ? `${t.miles} mi` : route(t)} <small>{t.minutes === null ? "No route by Muni, BART or Caltrain" : `${t.miles} mi in a straight line`}</small></dd>
                </div>
              ))}
            </dl>
          )}
          {l.trips.some((t) => t.lines.length) && <p className="hint">Typical weekday morning, including the walk and the average wait. Check a trip planner before you decide.</p>}
          <div><button onClick={onPlaces}>{l.trips.length ? "Edit my places" : "Add work or another place"}</button></div>
        </section>
      )}

      {around && (
        <section>
          <h3>Nearby</h3>
          <dl className="rows">
            {around.map(({ kind, count, nearest }) => (
              <div key={kind}>
                <dt>{AMENITIES[kind] ?? kind}</dt>
                <dd>{count || "None"} <small>{nearest.slice(0, count || 1).map((p) => `${p.name}, ${p.minutes} min`).join(" · ")}</small></dd>
              </div>
            ))}
          </dl>
          <p className="hint">
            Within a {WALK} minute walk{!/^\s*\d/.test(l.address ?? "") && ", measured from an approximate position"}. Places can be missing or closed.
            © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>
          </p>
        </section>
      )}

      {(l.description || l.amenities.length > 0) && (
        <section>
          <h3>From the listing</h3>
          {l.amenities.length > 0 && <p className="muted">{l.amenities.slice(0, 12).join(" · ")}</p>}
          {l.description && <p>{l.description}</p>}
        </section>
      )}

      {l.built !== null && (
        <section>
          <h3>Building</h3>
          <dl className="rows">
            <div><dt>Built</dt><dd>{l.built}, {l.units} homes</dd></div>
            {l.kind !== "affordable" && (
              <div>
                <dt>Rent control</dt>
                <dd>
                  {rentControlled(l) ? "Likely" : "Unlikely"}
                  <small>{rentControlled(l) ? "It covers most buildings finished before June 1979." : "The building is probably too new."} Ask the landlord.</small>
                </dd>
              </div>
            )}
            {l.violations !== null && (
              <div>
                <dt>Open violations</dt>
                <dd className={l.violations ? "warn" : ""}>{l.violations || "None"}<small>Housing inspector cases from the last {VIOLATION_YEARS} years</small></dd>
              </div>
            )}
          </dl>
        </section>
      )}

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
                {site(o)}{o.risky && " (signs of a scam)"} <span>{o.price !== null && dollars(o.price)} <ChevronRight /></span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="rows actions">
          {l.lat !== null && <button className="phone" onClick={onMap}>Show on map <MapPin /></button>}
          <button onClick={onAsk}>Ask your agents <MessageCircle /></button>
          <button onClick={() => onMark(l.status === "hidden" ? null : "hidden", note)}>
            {l.status === "hidden" ? "Unhide" : "Hide this listing"} <EyeOff />
          </button>
          {l.offers.some((o) => o.source === "added") && (
            <button onClick={() => confirm("Delete the listing you added?") && onRemove()}>Delete <Trash2 /></button>
          )}
        </div>
      </section>
    </Dialog>
  );
}
