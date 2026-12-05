import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: string;
  eyebrow?: string;
  action?: ReactNode;
  titleId?: string;
  className?: string;
};

export default function PageHeader({ title, description, eyebrow, action, titleId, className = "" }: PageHeaderProps) {
  return <header className={`app-page-header${className ? ` ${className}` : ""}`}>
    <div className="app-page-header-copy">
      {eyebrow && <div className="app-page-header-eyebrow">{eyebrow}</div>}
      <h1 id={titleId}>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {action && <div className="app-page-header-action">{action}</div>}
  </header>;
}
