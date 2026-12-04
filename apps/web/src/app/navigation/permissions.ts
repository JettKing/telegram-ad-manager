import type { WorkspacePage } from "./index";
import { primaryMobilePages } from "./index";

const FINANCE_ROLES = new Set(["owner", "admin", "finance"]);
const WORKSPACE_ADMIN_ROLES = new Set(["owner", "admin"]);

export function canViewWorkspacePage(page: WorkspacePage, role: string): boolean {
  if (page === "finance") return FINANCE_ROLES.has(role);
  if (page === "settings" || page === "members" || page === "audit") return WORKSPACE_ADMIN_ROLES.has(role);
  return true;
}

export function visiblePrimaryMobilePages(role: string): WorkspacePage[] {
  return primaryMobilePages.filter((page) => canViewWorkspacePage(page, role));
}
