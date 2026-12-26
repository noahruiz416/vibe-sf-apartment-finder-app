import { type KeyboardEvent, type PointerEvent, useEffect, useState } from "react";
import { api } from "./api";
import { Dialog } from "./Dialog";
import { EMPTY, type Listing, type Trend } from "./engine/model";
import { day, dollars } from "./format";

const SIZES = ["Studio", "1 bed", "2 bed", "3 bed"];
const [WIDTH, HEIGHT, LEFT, RIGHT, TOP, BOTTOM] = [520, 240, 48, 56, 12, 24];
const date = (t: Trend) => day(`${t.day}T12:00`);

function Chart({ trends }: { trends: Trend[] }) {
  const [at, setAt] = useState(trends.length - 1);
  const values = trends.flatMap((t) => t.medians).filter((v) => v !== null);
  const low = Math.floor(Math.min(...values) / 1000) * 1000;
  const high = Math.ceil(Math.max(...values) / 1000) * 1000;
  const times = trends.map((t) => Date.parse(t.day));
  const x = (i: number) => LEFT + ((times[i] - times[0]) / (times.at(-1)! - times[0])) * (WIDTH - LEFT - RIGHT);
  const y = (v: number) => TOP + ((high - v) / (high - low || 1)) * (HEIGHT - TOP - BOTTOM);
  const step = high - low > 4000 ? 2000 : 1000;
  const grid = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, i) => low + i * step);

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const mouse = ((event.clientX - box.left) / box.width) * WIDTH;
    setAt(trends.reduce((best, _, i) => (Math.abs(x(i) - mouse) < Math.abs(x(best) - mouse) ? i : best), 0));
  };
  const keys = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (move) setAt(Math.max(0, Math.min(trends.length - 1, at + move)));
  };

  return (
    <figure className="chart">
      <figcaption aria-live="polite">
        <span>{date(trends[at])}</span>
        {SIZES.map((name, s) => (
          <span key={name}>
            <i className={`key s${s}`} /> <b>{trends[at].medians[s] === null ? "–" : dollars(trends[at].medians[s]!)}</b> {name}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onKeyDown={keys}
        aria-label="Typical asking rent over time by size. Use the arrow keys to read each day.">
        {grid.map((v) => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={WIDTH - RIGHT} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 8} y={y(v) + 4} textAnchor="end">${v / 1000}k</text>
          </g>
        ))}
        <text x={LEFT} y={HEIGHT - 4}>{date(trends[0])}</text>
        <text x={WIDTH - RIGHT} y={HEIGHT - 4} textAnchor="end">{date(trends.at(-1)!)}</text>
        <line className="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} />
        {SIZES.map((name, s) => {
          const points = trends.flatMap((t, i) => (t.medians[s] === null ? [] : [[x(i), y(t.medians[s]!)]]));
          if (!points.length) return null;
          const value = trends[at].medians[s];
          return (
            <g key={name} className={`s${s}`}>
              <polyline points={points.map((p) => p.join()).join(" ")} />
              {value !== null && <circle cx={x(at)} cy={y(value)} r="5" />}
              <text x={WIDTH - RIGHT + 10} y={points.at(-1)![1] + 4}>{name}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function SavedRow({ home: l }: { home: Listing }) {
  const first = l.history[0];
  const change = first && l.price_min ? l.price_min - first.price : 0;
  return (
    <tr>
      <td><a href={l.url} target="_blank" rel="noopener noreferrer">{l.title}</a></td>
      <td>{day(l.first_seen)}</td>
      <td>{first ? dollars(first.price) : "–"}</td>
      <td>{l.price_min ? dollars(l.price_min) : "–"}</td>
      <td>{change ? `${change < 0 ? "−" : "+"}${dollars(Math.abs(change))}` : "Same"}</td>
      <td>{l.active ? "Listed" : `Gone since ${day(l.last_seen)}`}</td>
    </tr>
  );
}

export function Trends({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ trends: Trend[]; saved: Listing[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api.getTrends(), api.getListings({ ...EMPTY, view: "saved" }, null)])
      .then(([trends, saved]) => setData({ trends, saved }))
      .catch((e) => setError(e.message));
  }, []);

  return (
    <Dialog title="Trends" onClose={onClose}>
      {error && <p className="banner" role="alert">{error}</p>}
      {data && (
        <>
          <section>
            <h3>Typical asking rent in San Francisco</h3>
            {data.trends.length > 1 ? (
              <Chart trends={data.trends} />
            ) : (
              <p>Vibe records this once a day. The chart appears after the second day.</p>
            )}
            {data.trends.length > 0 && (
              <details open={data.trends.length === 1}>
                <summary>Numbers</summary>
                <div className="scroll">
                  <table>
                    <thead><tr><th>Day</th>{SIZES.map((s) => <th key={s}>{s}</th>)}<th>Homes</th></tr></thead>
                    <tbody>
                      {data.trends.toReversed().map((t) => (
                        <tr key={t.day}>
                          <td>{date(t)}</td>
                          {t.medians.map((m, i) => <td key={SIZES[i]}>{m === null ? "–" : dollars(m)}</td>)}
                          <td>{t.homes.toLocaleString("en-US")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </section>
          <section>
            <h3>Your saved listings</h3>
            {data.saved.length ? (
              <div className="scroll">
                <table>
                  <thead><tr><th>Listing</th><th>Found</th><th>Then</th><th>Now</th><th>Change</th><th>Status</th></tr></thead>
                  <tbody>{data.saved.map((l) => <SavedRow key={l.id} home={l} />)}</tbody>
                </table>
              </div>
            ) : (
              <p>Save a listing to follow its price here.</p>
            )}
          </section>
        </>
      )}
    </Dialog>
  );
}
