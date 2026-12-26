/** The city behind the title. The cable car climbs as sites are checked, so it doubles as the progress bar. */
import { type ReactNode, useEffect, useState } from "react";
import { sky } from "./sky";

/** The two strokes of a cable car's bell. */
function ring() {
  const audio = new AudioContext();
  for (const at of [0, 0.22]) {
    for (const [pitch, loud] of [[1760, 0.12], [2640, 0.06], [4390, 0.03]]) {
      const [tone, volume] = [audio.createOscillator(), audio.createGain()];
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(loud, audio.currentTime + at);
      volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.7);
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + at);
      tone.stop(audio.currentTime + at + 0.7);
    }
  }
  setTimeout(() => audio.close(), 1200);
}

/** `progress` runs from 0 to 1 during a refresh, and is null the rest of the time. */
export function Scene({ progress, children }: { progress: number | null; children: ReactNode }) {
  const [now, setNow] = useState(() => sky(new Date()));
  const [rung, setRung] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(sky(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={progress === null ? "scene" : "scene moving"} data-sky={now}>
      <i className="sun" />
      <svg className="city" viewBox="0 0 330 74" aria-hidden="true">
        {/* Sutro Tower on its hill */}
        <path className="far" d="M0 74q40-26 84-26t96 26z" />
        <path className="far line" d="M78 50l3-34M90 50l-3-34M84 50V14M79 34h10M80 25h8M81 16V8M84 14V5M87 16V8" />
        {/* Downtown, with the Transamerica Pyramid and Salesforce Tower */}
        <path className="near" d="M150 74V48h12v-8h11v12h8V34h13v14h7V28q0-9 8-9t8 9v20h7V38h9v10h5l9-44 9 44h6V36h12v16h9v-9h12v11h10V74z" />
        <path className="lights" d="M155 54h2M166 46h2M166 54h2M186 40h2M186 48h2M206 32h2M212 38h2M206 46h2M226 44h2M270 42h2M276 50h2M291 50h2" />
        {/* Coit Tower */}
        <path className="near" d="M296 74q8-16 17-16t17 16zM309 60l1-22h6l1 22z" />
      </svg>
      <i className="fog" /><i className="fog low" />
      <i className="hill" />
      <button key={rung} className={rung ? "cablecar rung" : "cablecar"} aria-label="Ring the cable car's bell" title="Ding ding"
        style={{ "--at": progress ?? 1 } as React.CSSProperties} onClick={() => { ring(); setRung(rung + 1); }}>
        <svg viewBox="0 0 46 30" aria-hidden="true">
          <path className="roof" d="M4 6q0-3 4-3h5q0-3 3-3h14q3 0 3 3h5q4 0 4 3v1H4z" />
          <path className="body" d="M6 7h34v16H6z" />
          <path className="glass" d="M9 9h6v7H9zM17 9h5v7h-5zM24 9h5v7h-5zM31 9h6v7h-6z" />
          <path className="trim" d="M3 19h40v2H3zM6 23h34v2H6z" />
          <circle cx="13" cy="26" r="3" /><circle cx="33" cy="26" r="3" />
        </svg>
      </button>
      {children}
    </div>
  );
}
