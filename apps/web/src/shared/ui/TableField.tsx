import type { ReactNode } from "react";

type TableFieldProps = { label: string; children: ReactNode; className?: string; header?: boolean };

export default function TableField({ label, children, className = "", header = false }: TableFieldProps) {
  return <div role={header || className.includes("table-row-title") ? "rowheader" : "cell"} className={`table-field${className ? ` ${className}` : ""}`} data-label={label}><span className="table-field-label">{label}</span>{children}</div>;
}
