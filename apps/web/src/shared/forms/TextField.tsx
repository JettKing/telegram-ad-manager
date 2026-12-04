import type { InputHTMLAttributes } from "react";

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  hint?: string;
  error?: string;
};

export default function TextField({ id, label, hint, error, required, className = "", "aria-describedby": describedBy, ...inputProps }: TextFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedByValue = [describedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;
  return <div className={`app-field${error ? " is-invalid" : ""}`}>
    <label htmlFor={id}>{label}{required && <span className="app-field-required" aria-hidden="true"> *</span>}</label>
    <input id={id} className={`app-field-control${className ? ` ${className}` : ""}`} required={required} aria-invalid={Boolean(error)} aria-describedby={describedByValue} {...inputProps} />
    {hint && <small id={hintId} className="app-field-hint">{hint}</small>}
    {error && <small id={errorId} className="app-field-error" role="alert">{error}</small>}
  </div>;
}
