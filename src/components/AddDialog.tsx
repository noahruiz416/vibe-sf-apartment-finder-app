import { type FormEvent, useState } from "react";
import { api } from "../client/api";
import { Dialog } from "./Dialog";
import type { Filters, Kind, Post } from "../engine/model";
import { readPost } from "../shared/post";

interface Props {
  /** Text shared from another app or page. */
  shared: string;
  filters: Filters;
  /** Saving waits for a running refresh. */
  refreshing: boolean;
  neighborhoods: string[];
  onAdded: () => void;
  onClose: () => void;
}

const query = (params: Record<string, string>) =>
  new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();

/** The same search on the sites Vibe cannot read. */
function elsewhere({ price_min, price_max, beds }: Filters) {
  const least = beds.length ? String(Math.min(...beds.map(Number))) : "";
  const zillow = {
    filterState: {
      fr: { value: true }, fsba: { value: false }, fsbo: { value: false }, nc: { value: false },
      cmsn: { value: false }, auc: { value: false }, fore: { value: false },
      ...(price_max && { mp: { max: Number(price_max) } }),
      ...(least && { beds: { min: Number(least) } }),
    },
  };
  const words = ["san francisco", least && (least === "0" ? "studio" : `${least} bedroom`)].filter(Boolean).join(" ");
  return [
    ["Facebook", `https://www.facebook.com/marketplace/sanfrancisco/propertyrentals?${query({ minPrice: price_min, maxPrice: price_max, minBedrooms: least, sortBy: "creation_time_descend" })}`],
    ["Reddit", `https://www.reddit.com/r/SFBayHousing/search/?${query({ q: words, restrict_sr: "1", sort: "new" })}`],
    ["Zillow", `https://www.zillow.com/san-francisco-ca/rentals/?${query({ searchQueryState: JSON.stringify(zillow) })}`],
  ];
}

export function AddDialog({ shared, filters, refreshing, neighborhoods, onAdded, onClose }: Props) {
  const [pasted, setPasted] = useState(shared);
  const [post, setPost] = useState<Post>(() => readPost(shared, neighborhoods));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [edited, setEdited] = useState<Partial<Post>>({}); // pasting more keeps what you corrected
  const change = (patch: Partial<Post>) => {
    setPost({ ...post, ...patch });
    setEdited({ ...edited, ...patch });
  };
  const number = (value: string) => (value === "" ? null : Number(value));
  const paste = (text: string) => {
    setPasted(text);
    setPost({ ...readPost(text, neighborhoods), ...edited, text: readPost(text, neighborhoods).text });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    api.addPost(post).then(onAdded).catch((e) => setError(e.message)).finally(() => setSaving(false));
  };

  return (
    <Dialog title="Add a listing" onClose={onClose}
      footer={pasted && <button className="primary" form="add" disabled={saving}>{saving ? (refreshing ? "Waiting for the refresh…" : "Saving…") : "Save"}</button>}>
      <section>
        <p>Facebook, Reddit and Zillow don't let apps collect listings. Open your search there, then paste what you like here.</p>
        <div className="chips">
          {elsewhere(filters).map(([name, url]) => (
            <a key={name} className="button" href={url} target="_blank" rel="noopener noreferrer">{name}</a>
          ))}
        </div>
      </section>
      <section>
        <form id="add" onSubmit={save}>
          <label>
            Link and text of the post
            <textarea rows={4} value={pasted} onChange={(e) => paste(e.target.value)}
              placeholder="Paste the link, and the text too if you can" />
          </label>
          {pasted && <>
          <label>Link<input type="url" required value={post.url} onChange={(e) => change({ url: e.target.value })} /></label>
          <label>Title<input required maxLength={160} value={post.title} onChange={(e) => change({ title: e.target.value })} /></label>
          <div className="pair">
            <label>Rent<input type="number" inputMode="numeric" min="200" value={post.price ?? ""} onChange={(e) => change({ price: number(e.target.value) })} /></label>
            <label>Bedrooms<input type="number" inputMode="numeric" min="0" max="9" placeholder="0 for a studio" value={post.beds ?? ""} onChange={(e) => change({ beds: number(e.target.value) })} /></label>
          </div>
          <label>
            Type
            <select value={post.kind} onChange={(e) => change({ kind: e.target.value as Kind })}>
              <option value="apartment">Apartment</option>
              <option value="room">Room</option>
              <option value="sublet">Sublet</option>
            </select>
          </label>
          <label>
            Address or neighborhood
            <input list="hoods" value={post.place} onChange={(e) => change({ place: e.target.value })} />
            <datalist id="hoods">{neighborhoods.map((n) => <option key={n} value={n} />)}</datalist>
          </label>
          </>}
          {error && <p className="banner" role="alert">{error}</p>}
        </form>
      </section>
    </Dialog>
  );
}
