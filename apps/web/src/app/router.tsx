import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { WorkspacePage } from "./navigation";

export type AppSurface = "workspace" | "platform-admin";
export type AppRoute =
  | { surface: "workspace"; page: WorkspacePage; known: boolean }
  | { surface: "platform-admin"; known: true };
export type AppLocation = { pathname: string; search: string; hash: string };
export type NavigateOptions = { replace?: boolean };

const CANONICAL_PATHS: Record<WorkspacePage, string> = {
  overview: "/",
  orders: "/advertising/orders",
  schedules: "/advertising/schedules",
  publishes: "/advertising/publishing",
  customers: "/resources/customers",
  channels: "/resources/channels",
  packages: "/resources/packages",
  media: "/resources/media",
  finance: "/finance",
  members: "/workspace/members",
  subscription: "/workspace/subscription",
  settings: "/workspace/alerts",
  audit: "/workspace/audit",
};

const PATH_TO_PAGE = new Map<string, WorkspacePage>([
  ["/", "overview"], ["/overview", "overview"],
  ["/orders", "orders"], ["/advertising/orders", "orders"],
  ["/schedules", "schedules"], ["/advertising/schedules", "schedules"],
  ["/publishes", "publishes"], ["/publishing", "publishes"], ["/advertising/publishing", "publishes"],
  ["/customers", "customers"], ["/resources/customers", "customers"],
  ["/channels", "channels"], ["/resources/channels", "channels"],
  ["/packages", "packages"], ["/resources/packages", "packages"],
  ["/media", "media"], ["/resources/media", "media"],
  ["/finance", "finance"],
  ["/members", "members"], ["/workspace/members", "members"],
  ["/subscription", "subscription"], ["/workspace/subscription", "subscription"],
  ["/settings", "settings"], ["/workspace/alerts", "settings"],
  ["/audit", "audit"], ["/workspace/audit", "audit"],
]);

const EXACT_FOCI = new Set([
  "finance-pending", "media-pending", "orders-list", "schedules-calendar",
  "publishes-tasks", "publishes-expiration",
]);
const DYNAMIC_FOCUS_PREFIXES = ["order:", "schedule-row:", "schedule-create:", "publish-task:"] as const;

function normalizePath(pathname: string): string {
  const withLeadingSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const withoutTrailingSlashes = withLeadingSlash.replace(/\/+$/, "");
  return withoutTrailingSlashes || "/";
}

export function resolveAppRoute(pathname: string): AppRoute {
  const normalized = normalizePath(pathname);
  if (normalized === "/platform-admin" || normalized.startsWith("/platform-admin/")) {
    return { surface: "platform-admin", known: true };
  }
  const page = PATH_TO_PAGE.get(normalized);
  return page ? { surface: "workspace", page, known: true } : { surface: "workspace", page: "overview", known: false };
}

export function pathForPage(page: WorkspacePage): string {
  return CANONICAL_PATHS[page];
}

export function buildWorkspaceHref(page: WorkspacePage, focus?: string | null): string {
  const path = pathForPage(page);
  return focus ? `${path}?focus=${encodeURIComponent(focus)}` : path;
}

export function readWorkspaceFocus(search: string): string | null {
  const focus = new URLSearchParams(search).get("focus");
  if (!focus || focus.length > 160) return null;
  if (EXACT_FOCI.has(focus)) return focus;
  if (DYNAMIC_FOCUS_PREFIXES.some((prefix) => focus.startsWith(prefix) && focus.length > prefix.length)) return focus;
  return null;
}

function readLocation(): AppLocation {
  return { pathname: window.location.pathname, search: window.location.search, hash: window.location.hash };
}

type RouterContextValue = { location: AppLocation; navigate: (to: string, options?: NavigateOptions) => void };
const RouterContext = createContext<RouterContextValue | null>(null);

export function AppRouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<AppLocation>(() => readLocation());

  useEffect(() => {
    const syncLocation = () => setLocation(readLocation());
    window.addEventListener("popstate", syncLocation);
    return () => window.removeEventListener("popstate", syncLocation);
  }, []);

  const navigate = useCallback((to: string, options: NavigateOptions = {}) => {
    const state = window.history.state ?? {};
    if (options.replace) window.history.replaceState(state, "", to);
    else window.history.pushState(state, "", to);
    setLocation(readLocation());
  }, []);

  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useAppRouter(): RouterContextValue {
  const router = useContext(RouterContext);
  if (!router) throw new Error("useAppRouter must be used inside AppRouterProvider");
  return router;
}
