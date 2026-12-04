import { describe, expect, it } from "vitest";
import { buildWorkspaceHref, readWorkspaceFocus, resolveAppRoute } from "../apps/web/src/app/router";
import { canViewWorkspacePage, visiblePrimaryMobilePages } from "../apps/web/src/app/navigation/permissions";

describe("workspace router", () => {
  it("maps existing direct URLs and new nested URLs to the same existing page IDs", () => {
    expect(resolveAppRoute("/orders")).toEqual({ surface: "workspace", page: "orders", known: true });
    expect(resolveAppRoute("/advertising/orders")).toEqual({ surface: "workspace", page: "orders", known: true });
    expect(resolveAppRoute("/customers/")).toEqual({ surface: "workspace", page: "customers", known: true });
    expect(resolveAppRoute("/resources/customers")).toEqual({ surface: "workspace", page: "customers", known: true });
    expect(resolveAppRoute("/publishes")).toEqual({ surface: "workspace", page: "publishes", known: true });
    expect(resolveAppRoute("/advertising/publishing")).toEqual({ surface: "workspace", page: "publishes", known: true });
    expect(resolveAppRoute("/workspace/alerts")).toEqual({ surface: "workspace", page: "settings", known: true });
  });

  it("keeps unknown workspace URLs in the workspace surface and isolates the platform-admin prefix", () => {
    expect(resolveAppRoute("/not-a-page")).toEqual({ surface: "workspace", page: "overview", known: false });
    expect(resolveAppRoute("/platform-admin")).toEqual({ surface: "platform-admin", known: true });
    expect(resolveAppRoute("/platform-admin/audit")).toEqual({ surface: "platform-admin", known: true });
  });

  it("builds target-context URLs and rejects unsupported focus values", () => {
    expect(buildWorkspaceHref("orders", "orders-list")).toBe("/advertising/orders?focus=orders-list");
    expect(buildWorkspaceHref("orders", "order:order-123")).toBe("/advertising/orders?focus=order%3Aorder-123");
    expect(readWorkspaceFocus("?focus=publishes-expiration")).toBe("publishes-expiration");
    expect(readWorkspaceFocus("?focus=unknown-target")).toBeNull();
    expect(readWorkspaceFocus(`?focus=${"x".repeat(161)}`)).toBeNull();
  });
});

describe("workspace route visibility", () => {
  it("preserves the prior finance and workspace-administration role boundaries", () => {
    expect(canViewWorkspacePage("finance", "owner")).toBe(true);
    expect(canViewWorkspacePage("finance", "admin")).toBe(true);
    expect(canViewWorkspacePage("finance", "finance")).toBe(true);
    expect(canViewWorkspacePage("finance", "manager")).toBe(false);
    expect(canViewWorkspacePage("settings", "admin")).toBe(true);
    expect(canViewWorkspacePage("members", "finance")).toBe(false);
    expect(canViewWorkspacePage("audit", "viewer")).toBe(false);
    expect(canViewWorkspacePage("orders", "viewer")).toBe(true);
  });

  it("does not expose restricted finance navigation to roles without finance access", () => {
    expect(visiblePrimaryMobilePages("viewer")).toEqual(["overview", "orders"]);
    expect(visiblePrimaryMobilePages("manager")).toEqual(["overview", "orders"]);
    expect(visiblePrimaryMobilePages("finance")).toEqual(["overview", "orders", "finance"]);
  });
});
