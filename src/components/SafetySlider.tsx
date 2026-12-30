import type { Filters } from "../engine/model";
import { LEVELS } from "../engine/safety";

interface Props {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
}

/** The colors of the map as a slider: every neighborhood to the left of the handle is left out. */
export function SafetySlider({ filters, onChange }: Props) {
  const level = Number(filters.safety_min || 1);
  const text = level === 1 ? "Any" : level === LEVELS.length ? LEVELS[level - 1] : `${LEVELS[level - 1]} or better`;
  return (
    <label className="safety">
      <span>Safety score <b>{text}</b></span>
      <input type="range" min="1" max={LEVELS.length} step="1" value={level} aria-label="Lowest safety score" aria-valuetext={text}
        onChange={(e) => onChange({ safety_min: e.target.value === "1" ? "" : e.target.value })} />
      <span className="ends"><small>Below average</small><small>Above</small></span>
    </label>
  );
}
