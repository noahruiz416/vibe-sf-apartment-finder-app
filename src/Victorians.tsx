/** Three painted ladies for a home without a photo. The same home always gets the same three. */
const PAINT = ["#d97b66", "#e3a857", "#6f9f8f", "#7c93bd", "#b57f9e", "#8aa65f", "#c9896a", "#5f9ab0"];

export function Victorians({ id }: { id: string }) {
  let seed = 7;
  for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) >>> 0;
  const step = 1 + (seed % 3) * 2; // odd, so the three colors always differ
  const lit = seed % 5;
  return (
    <svg className="victorians" viewBox="0 8 150 92" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      {[-2, -1, 0, 1, 2].map((i) => {
        const paint = PAINT[(seed + (i + 2) * step) % PAINT.length];
        return (
          <g key={i} transform={`translate(${60 + i * 31} ${-i * 2})`}>
            <path fill={paint} d="M0 110V42h30v68z" />
            <path fill={paint} d="M-1.5 43L15 22l16.5 21z" />
            <path className="gable" d="M15 26L3 41.500h24z" />
            <path className="cream" d="M-1 42h32v2.500H-1zM2 66h15v2H2zM15 20.500l17.5 22h-3L15 24.500l-14.5 18h-3z" />
            {/* the bay window, the attic and the door */}
            <path className="bay" d="M3 48h13v17H3zM3 70h13v16H3z" />
            <path className={lit === i + 2 ? "pane lit" : "pane"} d="M4.5 50h3v13h-3zM8.5 50h3v13h-3zM12.5 50h2.500v13h-2.500zM12.5 36a2.5 2.5 0 0 1 5 0v4h-5z" />
            <path className={lit === (i + 4) % 5 ? "pane lit" : "pane"} d="M4.5 72h3v12h-3zM8.5 72h3v12h-3zM12.5 72h2.500v12h-2.500zM20 50h6v13h-6z" />
            <path className="cream" d="M18.5 68h9v2h-9z" />
            <path className="door" d="M20 71h6v29h-6z" />
          </g>
        );
      })}
    </svg>
  );
}
