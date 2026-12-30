import type { Filters } from "../engine/model";

interface Props {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
}

/** The colors of the map as a slider: everything redder than the handle is left out. */
export function CrimeSlider({ filters, onChange }: Props) {
  const value = Number(filters.crime_max || 100);
  const text = value < 100 ? `Lowest ${value}% of the city` : "Any";
  return (
    <label className="crime">
      <span>Show homes in <b>{value < 100 ? `the lowest ${value}% of the city` : "any area"}</b></span>
      <input type="range" min="10" max="100" step="10" value={value} aria-label="Most reported crime" aria-valuetext={text}
        onChange={(e) => onChange({ crime_max: e.target.value === "100" ? "" : e.target.value })} />
      <span className="ends"><small>Fewer reports</small><small>More</small></span>
    </label>
  );
}
