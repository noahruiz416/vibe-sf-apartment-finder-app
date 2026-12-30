import { MapPin, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "../client/api";
import type { Found } from "../engine/geocode";
import type { Place } from "../engine/model";
import { Dialog } from "./Dialog";

interface Props {
  places: Place[];
  onChange: (places: Place[]) => void;
  /** Choose the spot on the map instead. */
  onPick: (name: string) => void;
  onClose: () => void;
}

export const MOST_PLACES = 8;
const IDEAS = ["Work", "School", "Family", "Gym", "Hometown"];

export function PlacesDialog({ places, onChange, onPick, onClose }: Props) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = name.trim() || "My place";

  const look = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    api.findPlace(text).then(setFound, (e) => setError(e.message)).finally(() => setBusy(false));
  };
  const add = ({ lat, lng }: Found) => {
    onChange([...places, { name: label, lat, lng }]);
    setName("");
    setText("");
    setFound(null);
  };

  return (
    <Dialog title="My places" onClose={onClose}>
      {error && <p className="banner" role="alert">{error}</p>}
      <section>
        <p>Vibe shows how far each home is from these places, and how long it takes by Muni, BART and Caltrain.</p>
        {places.length > 0 && (
          <div className="rows">
            {places.map((p, i) => (
              <div key={`${p.name} ${p.lat} ${p.lng}`}>
                <span>{p.name}{i === 0 && places.length > 1 && <small> Used for sorting</small>}</span>
                <span className="row">
                  {i > 0 && <button className="link" onClick={() => onChange([p, ...places.filter((x) => x !== p)])}>Make first</button>}
                  <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => onChange(places.filter((x) => x !== p))}><Trash2 /></button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      {places.length < MOST_PLACES ? (
        <section>
          <h3>Add a place</h3>
          <form onSubmit={look}>
            <label>Name<input value={name} maxLength={40} placeholder="Work" onChange={(e) => setName(e.target.value)} /></label>
            <div className="chips" role="group" aria-label="Suggested names">
              {IDEAS.filter((idea) => !places.some((p) => p.name === idea)).map((idea) => (
                <button type="button" key={idea} aria-pressed={name === idea} onClick={() => setName(idea)}>{idea}</button>
              ))}
            </div>
            <label>
              Address, landmark or city
              <input value={text} required maxLength={200} placeholder="415 Mission St, San Francisco"
                onChange={(e) => { setText(e.target.value); setFound(null); }} />
            </label>
            <div className="row">
              <button className="primary" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
              <button type="button" onClick={() => onPick(label)}>Choose on the map</button>
            </div>
          </form>
          {found && (found.length ? (
            <div className="rows actions">
              {found.map((f) => <button key={`${f.lat} ${f.lng}`} onClick={() => add(f)}><span>{f.label}</span> <MapPin /></button>)}
            </div>
          ) : <p>Nothing found. Try a street address with the city, or choose it on the map.</p>)}
          <p className="hint">
            Search sends what you type to OpenStreetMap. Your saved places stay on this device, and Vibe works out the times here.
            Search results © OpenStreetMap contributors.
          </p>
        </section>
      ) : <p className="hint">You can keep up to {MOST_PLACES} places.</p>}
    </Dialog>
  );
}
