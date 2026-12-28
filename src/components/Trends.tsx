import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { api } from "../client/api";
import { EMPTY, type Listing, type Trend } from "../engine/model";
import { day, dollars, price } from "../shared/format";
import { Photo } from "./ListingCard";

const SIZES = ["Studio", "1 bed", "2 bed", "3 bed"];
const [HEIGHT, LEFT, RIGHT, TOP, BOTTOM] = [240, 36, 52, 12, 24];
const date = (t: Trend) => day(`${t.day}T12:00`);

function Chart({ trends }: { trends: Trend[] }) {
  const [at, setAt] = useState(trends.length - 1);
  // Draw at the real width, so text stays the same size on every screen.
  const box = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const values = trends.flatMap((t) => t.medians).filter((v) => v !== null);
  const low = Math.floor(Math.min(...values) / 1000) * 1000;
  const high = Math.ceil(Math.max(...values) / 1000) * 1000;
  const times = trends.map((t) => Date.parse(t.day));
  const x = (i: number) => LEFT + ((times[i] - times[0]) / (times.at(-1)! - times[0])) * (width - LEFT - RIGHT);
  const y = (v: number) => TOP + ((high - v) / (high - low || 1)) * (HEIGHT - TOP - BOTTOM);
  const step = high - low > 4000 ? 2000 : 1000;
  const grid = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, i) => low + i * step);

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const { left } = event.currentTarget.getBoundingClientRect();
    const mouse = event.clientX - left;
    setAt(trends.reduce((best, _, i) => (Math.abs(x(i) - mouse) < Math.abs(x(best) - mouse) ? i : best), 0));
  };
  const keys = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (move) setAt(Math.max(0, Math.min(trends.length - 1, at + move)));
  };

  return (
    <figure className="chart" ref={box}>
      <figcaption aria-live="polite">
        <span className="muted">{date(trends[at])}</span>
        {SIZES.map((name, s) => (
          <span key={name} className={`figure s${s}`}>
            <b>{trends[at].medians[s] === null ? "–" : dollars(trends[at].medians[s]!)}</b>
            <small><i /> {name}</small>
          </span>
        ))}
      </figcaption>
      {trends.length < 2 && <p className="muted">The chart starts tomorrow, once there are two days to compare.</p>}
      {trends.length > 1 && width > 0 && <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onKeyDown={keys}
        aria-label="Typical asking rent over time by size. Use the arrow keys to read each day.">
        {grid.map((v) => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 8} y={y(v) + 4} textAnchor="end">${v / 1000}k</text>
          </g>
        ))}
        <text x={LEFT} y={HEIGHT - 4}>{date(trends[0])}</text>
        <text x={width - RIGHT} y={HEIGHT - 4} textAnchor="end">{date(trends.at(-1)!)}</text>
        <line className="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} />
        {SIZES.map((name, s) => {
          const points = trends.flatMap((t, i) => (t.medians[s] === null ? [] : [[x(i), y(t.medians[s]!)]]));
          if (!points.length) return null;
          const value = trends[at].medians[s];
          return (
            <g key={name} className={`s${s}`}>
              <polyline points={points.map((p) => p.join()).join(" ")} />
              {value !== null && <circle cx={x(at)} cy={y(value)} r="5" />}
              <text x={width - RIGHT + 10} y={points.at(-1)![1] + 4}>{name}</text>
            </g>
          );
        })}
      </svg>}
    </figure>
  );
}

interface Props {
  /** Changes when there may be new data. */
  version: number;
  onOpen: (listing: Listing) => void;
}

export function Trends({ version, onOpen }: Props) {
  const [data, setData] = useState<{ trends: Trend[]; saved: Listing[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api.getTrends(), api.getListings({ ...EMPTY, view: "saved" }, null)])
      .then(([trends, saved]) => setData({ trends, saved }))
      .catch((e) => setError(e.message));
  }, [version]);

  return (
    <div className="page">
      <h1>Trends</h1>
      {error && <p className="banner" role="alert">{error}</p>}
      {data && (
        <>
          <section>
            <h2>Typical rent in San Francisco</h2>
            {data.trends.length > 0 ? <Chart trends={data.trends} /> : <p className="muted">Refresh to record today's rents.</p>}
            {data.trends.length > 1 && (
              <details>
                <summary>See every day</summary>
                <table>
                  <thead><tr><th>Day</th>{SIZES.map((s) => <th key={s}>{s}</th>)}</tr></thead>
                  <tbody>
                    {data.trends.toReversed().map((t) => (
                      <tr key={t.day}>
                        <td>{date(t)}</td>
                        {t.medians.map((m, i) => <td key={SIZES[i]}>{m === null ? "–" : dollars(m)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </section>
          <section>
            <h2>Homes you saved</h2>
            {data.saved.length ? (
              <div className="rows saved">
                {data.saved.map((l) => <SavedRow key={l.id} home={l} onOpen={() => onOpen(l)} />)}
              </div>
            ) : (
              <p className="muted">Tap the heart on a home to follow its price here.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function SavedRow({ home: l, onOpen }: { home: Listing; onOpen: () => void }) {
  const first = l.history[0];
  const change = first && l.price_min ? l.price_min - first.price : 0;
  return (
    <button onClick={onOpen}>
      <Photo listing={l} />
      <span className="what">
        <b>{l.title}</b>
        <small>{l.active ? `Found ${day(l.first_seen)}${first ? ` at ${dollars(first.price)}` : ""}` : `Gone since ${day(l.last_seen)}`}</small>
      </span>
      <span className="change">
        <b>{price(l)}</b>
        <small className={change < 0 ? "good" : change ? "warn" : ""}>{change ? `${change < 0 ? "↓" : "↑"} ${dollars(Math.abs(change))}` : "No change"}</small>
      </span>
    </button>
  );
}
