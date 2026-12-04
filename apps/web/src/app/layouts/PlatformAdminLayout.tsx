import type { ReactNode } from "react";
import "./layouts.css";

/** Independent shell boundary: PlatformAdmin keeps its own authentication and data lifecycle. */
export default function PlatformAdminLayout({ children }: { children: ReactNode }) {
  return <div className="platform-admin-layout" data-app-surface="platform-admin">{children}</div>;
}
