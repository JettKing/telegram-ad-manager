import type { ReactNode } from "react";

type PanelTitleProps = { title: string; kicker: string; action?: ReactNode; className?: string };

export default function PanelTitle({ title, kicker, action, className }: PanelTitleProps) {
  return <div className={`panel-heading ${className ?? ""}`}><div><div className="panel-kicker">{kicker}</div><h2>{title}</h2></div>{action}</div>;
}
