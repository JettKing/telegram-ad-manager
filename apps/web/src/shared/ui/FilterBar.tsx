import type { ReactNode } from "react";

export type FilterOption<Value extends string = string> = { value: Value; label: string; count?: ReactNode };

type FilterBarProps<Value extends string> = {
  label: string;
  options: FilterOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
};

export default function FilterBar<Value extends string>({ label, options, value, onChange, className = "" }: FilterBarProps<Value>) {
  return <div className={`app-filter-bar${className ? ` ${className}` : ""}`} role="tablist" aria-label={label}>
    {options.map((option) => <button key={option.value} type="button" role="tab" aria-selected={value === option.value} className={`app-filter-option${value === option.value ? " is-active" : ""}`} onClick={() => onChange(option.value)}>
      <span>{option.label}</span>{option.count !== undefined && <span className="app-filter-count">{option.count}</span>}
    </button>)}
  </div>;
}
