import type { ReactNode } from "react";

export type FeedbackKind = "loading" | "error" | "empty";

type FeedbackStateProps = {
  kind: FeedbackKind;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

const roles: Record<FeedbackKind, "status" | "alert"> = { loading: "status", error: "alert", empty: "status" };

export default function FeedbackState({ kind, title, description, action, className = "" }: FeedbackStateProps) {
  return <section className={`app-feedback-state app-feedback-${kind}${className ? ` ${className}` : ""}`} role={roles[kind]} aria-live={kind === "error" ? "assertive" : "polite"}>
    {kind === "loading" && <span className="app-feedback-spinner" aria-hidden="true" />}
    <div className="app-feedback-copy"><strong>{title}</strong>{description && <p>{description}</p>}</div>
    {action && <div className="app-feedback-action">{action}</div>}
  </section>;
}
