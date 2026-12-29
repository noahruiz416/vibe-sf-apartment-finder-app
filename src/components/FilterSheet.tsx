import { type ReactNode, useState } from "react";
import { Dialog } from "./Dialog";
import { AGES, BART, BATHS, BEDS, FEATURES, KINDS, SIZES, type ChoiceKey, type ListKey, type Options } from "../client/filterOptions";
import { type Filters, type Meta, reversedRent } from "../engine/model";

export function RentWarning({ filters, onChange }: Pick<Props, "filters" | "onChange">) {
  return (
    <div className="banner rent-warning">
      <span role="alert">Minimum rent exceeds maximum rent.</span>
      <button className="link" onClick={() => onChange({ price_min: filters.price_max, price_max: filters.price_min })}>Swap limits</button>
    </div>
  );
}

interface Props {
  filters: Filters;
  meta: Meta | null;
  /** What the button at the bottom says, such as "Show 12 homes". */
  done: string;
  onChange: (patch: Partial<Filters>) => void;
  /** Null when there is nothing to clear. */
  onClear: (() => void) | null;
  onClose: () => void;
}

export function FilterSheet({ filters, meta, done, onChange, onClear, onClose }: Props) {
  const [initial] = useState(filters); // what is unfolded at first. Following later changes would fold a list that is in use.
  const toggle = (key: ListKey, value: string) =>
    onChange({
      [key]: filters[key].includes(value) ? filters[key].filter((v) => v !== value) : [...filters[key], value],
    });
  const buttons = (label: string, key: ListKey, options: Options, className = "chips") => (
    <div className={className} role="group" aria-label={label}>
      {options.map(([value, text]) => (
        <button key={value} aria-pressed={filters[key].includes(value)} onClick={() => toggle(key, value)}>{text}</button>
      ))}
    </div>
  );
  const flag = (key: "pets" | "hide_fake", text: string) => (
    <label>
      {text}
      <input type="checkbox" className="switch" checked={filters[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
    </label>
  );
  const choice = (label: string, key: ChoiceKey, options: Options) => (
    <label>
      {label}
      <select value={filters[key]} onChange={(e) => onChange({ [key]: e.target.value })}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
  const rent = (label: string, key: "price_min" | "price_max") => (
    <label className="money">
      <span>$</span>
      <input type="number" inputMode="numeric" min="0" step="any" aria-invalid={reversedRent(filters)} placeholder={label} aria-label={`${label} rent`}
        value={filters[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
    </label>
  );
  const folded = (title: string, key: ListKey, content: ReactNode) => (
    <details className="fold" open={initial[key].length > 0 || undefined}>
      <summary>{title} <span>{filters[key].length || "All"}</span></summary>
      {content}
    </details>
  );

  return (
    <Dialog title="Filters" onClose={onClose}
      action={onClear && <button className="link" onClick={onClear}>Reset</button>}
      footer={<button className="primary" onClick={onClose}>{done}</button>}>
      <section>
        <h3>Bedrooms</h3>
        {buttons("Bedrooms", "beds", BEDS, "segments many")}
      </section>
      <section>
        <h3>Monthly rent</h3>
        <div className="pair">{rent("No min", "price_min")}{rent("No max", "price_max")}</div>
        {reversedRent(filters) && <RentWarning filters={filters} onChange={onChange} />}
      </section>
      <section>
        <h3>Type</h3>
        {buttons("Type", "kind", KINDS)}
      </section>
      <section>
        <h3>Must have</h3>
        {buttons("Must have", "feature", FEATURES)}
      </section>
      <section>
        <div className="rows">
          {flag("pets", "Pets allowed")}
          {flag("hide_fake", "Hide likely scams")}
          {choice("Posted", "max_age_days", AGES)}
          {choice("Size", "sqft_min", SIZES)}
          {choice("Baths", "baths_min", BATHS)}
          {choice("BART", "bart_max_m", BART)}
        </div>
      </section>
      <section>
        <div className="rows">
          {folded("Neighborhoods", "neighborhood", buttons("Neighborhoods", "neighborhood", (meta?.neighborhoods ?? []).map((n) => [n, n])))}
          {folded("Sites", "source", buttons("Sites", "source", (meta?.sources ?? []).map((s) => [s.name, `${s.label} ${s.count.toLocaleString("en-US")}`])))}
        </div>
      </section>
    </Dialog>
  );
}
