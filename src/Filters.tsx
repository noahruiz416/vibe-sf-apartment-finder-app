import type { ReactNode } from "react";
import type { Filters, Meta } from "./engine/model";

type Options = readonly (readonly [value: string, label: string])[];
type ListKey = "beds" | "kind" | "neighborhood" | "source" | "feature";
type ChoiceKey = "max_age_days" | "sqft_min" | "baths_min" | "bart_max_m";

const BEDS: Options = [["0", "Studio"], ["1", "1 bed"], ["2", "2"], ["3", "3"], ["4", "4+"]];
const KINDS: Options = [["apartment", "Apartments"], ["room", "Rooms"], ["sublet", "Sublets"], ["affordable", "Income-restricted"]];
const FEATURES: Options = [["laundry", "In-unit laundry"], ["parking", "Parking"], ["dishwasher", "Dishwasher"], ["outdoor", "Outdoor space"], ["furnished", "Furnished"]];
const AGES: Options = [["", "Any date"], ["1", "Last 24 hours"], ["3", "Last 3 days"], ["7", "Last week"], ["30", "Last month"]];
const SIZES: Options = [["", "Any"], ["500", "500+ sq ft"], ["750", "750+ sq ft"], ["1000", "1,000+ sq ft"], ["1500", "1,500+ sq ft"]];
const BATHS: Options = [["", "Any"], ["1.5", "1.5+"], ["2", "2+"]];
const BART: Options = [["", "Any distance"], ["400", "Within ¼ mile"], ["805", "Within ½ mile"], ["1610", "Within 1 mile"]];

interface Props {
  filters: Filters;
  meta: Meta | null;
  onChange: (patch: Partial<Filters>) => void;
  /** Null when there is nothing to clear. */
  onClear: (() => void) | null;
  children: ReactNode;
}

export function FilterBar({ filters, meta, onChange, onClear, children }: Props) {
  const toggle = (key: ListKey, value: string) =>
    onChange({
      [key]: filters[key].includes(value) ? filters[key].filter((v) => v !== value) : [...filters[key], value],
    });
  const buttons = (label: string, key: ListKey, options: Options) => (
    <div className="group" role="group" aria-label={label}>
      {options.map(([value, text]) => (
        <button key={value} aria-pressed={filters[key].includes(value)} onClick={() => toggle(key, value)}>{text}</button>
      ))}
    </div>
  );
  const checks = (key: ListKey, options: Options) =>
    options.map(([value, text]) => (
      <label key={value}>
        <input type="checkbox" checked={filters[key].includes(value)} onChange={() => toggle(key, value)} />
        {text}
      </label>
    ));
  const flag = (key: "pets" | "hide_low", text: string) => (
    <label>
      <input type="checkbox" checked={filters[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
      {text}
    </label>
  );
  const choice = (label: string, key: ChoiceKey, options: Options) => (
    <select aria-label={label} value={filters[key]} onChange={(e) => onChange({ [key]: e.target.value })}>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
  const rent = (label: string, key: "price_min" | "price_max") => (
    <input type="number" inputMode="numeric" min="0" step="100" placeholder={label} aria-label={`${label} rent`}
      value={filters[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
  );

  return (
    <section className="filters" aria-label="Filters">
      {buttons("Bedrooms", "beds", BEDS)}
      <div className="money">$ {rent("Min", "price_min")} to {rent("Max", "price_max")}</div>
      {buttons("Type", "kind", KINDS)}
      {choice("Date posted", "max_age_days", AGES)}
      {children}
      <details>
        <summary>More filters</summary>
        <div className="more">
          <fieldset>
            <legend>Must have</legend>
            {checks("feature", FEATURES)}
            {flag("pets", "Pets allowed")}
            {flag("hide_low", "Hide suspiciously cheap")}
            <label>Size {choice("Size", "sqft_min", SIZES)}</label>
            <label>Baths {choice("Baths", "baths_min", BATHS)}</label>
            <label>BART {choice("BART", "bart_max_m", BART)}</label>
          </fieldset>
          <fieldset>
            <legend>Sources</legend>
            {checks("source", (meta?.sources ?? []).map((s) => [s.name, `${s.label} (${s.count.toLocaleString("en-US")})`]))}
          </fieldset>
          <fieldset>
            <legend>Neighborhoods</legend>
            <div className="columns">{checks("neighborhood", (meta?.neighborhoods ?? []).map((n) => [n, n]))}</div>
          </fieldset>
        </div>
      </details>
      {onClear && <button className="plain" onClick={onClear}>Clear filters</button>}
    </section>
  );
}
