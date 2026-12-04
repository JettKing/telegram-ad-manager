import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, MoreHorizontal, ShieldCheck, X } from "lucide-react";
import type { AuthData, WorkspaceOption } from "../../lib/api";
import { moreNavigationGroups, navigationItemForPage, workspaceNavigation } from "../navigation";
import type { WorkspacePage } from "../navigation";
import { canViewWorkspacePage, visiblePrimaryMobilePages } from "../navigation/permissions";
import Sheet from "../../shared/ui/Sheet";
import UserAvatar from "../../shared/ui/UserAvatar";
import "./layouts.css";

export type WorkspaceLayoutProps = {
  auth: AuthData;
  page: WorkspacePage;
  pageLabel: string;
  unknownRoute: boolean;
  connectionLabel: string;
  connectionReady: boolean;
  canAccessPlatformAdmin: boolean;
  workspaces: WorkspaceOption[];
  switchingWorkspace: boolean;
  workspaceSwitchError: string;
  onNavigate: (page: WorkspacePage) => void;
  onChangeWorkspace: (workspaceId: string) => void;
  children: ReactNode;
};

const primaryLabels: Record<WorkspacePage, string> = {
  overview: "概览", orders: "订单", schedules: "排期", publishes: "发布任务",
  customers: "客户", channels: "频道", packages: "广告套餐", media: "素材中心",
  finance: "财务", members: "成员", subscription: "订阅权益", settings: "告警配置", audit: "操作审计",
};

export default function WorkspaceLayout({
  auth,
  page,
  pageLabel,
  unknownRoute,
  connectionLabel,
  connectionReady,
  canAccessPlatformAdmin,
  workspaces,
  switchingWorkspace,
  workspaceSwitchError,
  onNavigate,
  onChangeWorkspace,
  children,
}: WorkspaceLayoutProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusOnCloseRef = useRef(true);
  const visiblePrimaryPages = visiblePrimaryMobilePages(auth.role);
  const primaryActive = !unknownRoute && visiblePrimaryPages.includes(page);

  useEffect(() => {
    setMoreOpen(false);
  }, [page, unknownRoute]);

  const selectWorkspace = (workspaceId: string) => {
    if (workspaceId && workspaceId !== auth.workspace.id && !switchingWorkspace) onChangeWorkspace(workspaceId);
  };
  const navigateFromMore = (target: WorkspacePage) => {
    returnFocusOnCloseRef.current = false;
    setMoreOpen(false);
    onNavigate(target);
  };
  const closeMore = () => {
    returnFocusOnCloseRef.current = true;
    setMoreOpen(false);
  };
  const workspaceSelect = (id: string) => workspaces.length > 1 ? (
    <select
      id={id}
      className="workspace-layout-select"
      aria-label="切换工作空间"
      value={auth.workspace.id}
      disabled={switchingWorkspace}
      onChange={(event) => selectWorkspace(event.target.value)}
    >
      {workspaces.map((workspace) => <option key={workspace.workspaceId} value={workspace.workspaceId}>{workspace.workspaceName}</option>)}
    </select>
  ) : null;
  const workspaceIdentity = (
    <div className="workspace-layout-identity">
      <span className="workspace-layout-avatar" aria-hidden="true">{auth.workspace.name.slice(0, 1)}</span>
      <span className="workspace-layout-copy"><strong>{auth.workspace.name}</strong><small>{auth.role === "owner" ? "工作空间所有者" : auth.role}</small></span>
      {workspaceSelect("workspace-select-desktop")}
    </div>
  );

  return <div className="workspace-layout">
    <aside className="workspace-layout-sidebar" aria-label="工作空间侧栏">
      <div className="workspace-layout-brand"><span className="workspace-layout-brand-mark" aria-hidden="true">T</span><span><strong>TG Ad Manager</strong><small>WORKSPACE</small></span></div>
      {workspaceIdentity}
      <nav className="workspace-layout-nav" aria-label="工作空间页面">
        {workspaceNavigation.map((group) => {
          const visibleItems = group.items.filter((item) => canViewWorkspacePage(item.id, auth.role));
          return visibleItems.length ? <section className="workspace-layout-nav-group" key={group.id} aria-label={group.label}>
            <h2>{group.label}</h2>
            {visibleItems.map(({ id, label, icon: Icon }) => <button
              type="button"
              key={id}
              className={`workspace-layout-link${!unknownRoute && page === id ? " is-active" : ""}`}
              aria-current={!unknownRoute && page === id ? "page" : undefined}
              onClick={() => onNavigate(id)}
            ><Icon size={17} aria-hidden="true" /><span>{label}</span></button>)}
          </section> : null;
        })}
      </nav>
      <div className="workspace-layout-footer">
        {canAccessPlatformAdmin && <button type="button" className="workspace-layout-platform-link" onClick={() => window.location.assign("/platform-admin")}><ShieldCheck size={16} aria-hidden="true" /><span>平台管理</span><span className="workspace-layout-external">↗</span></button>}
        <div className="workspace-layout-user"><UserAvatar className="workspace-layout-user-avatar" displayName={auth.user.displayName} telegramUserId={auth.user.telegramUserId} /><span><strong>{auth.user.displayName}</strong><small>当前工作空间成员</small></span></div>
      </div>
    </aside>

    <div className="workspace-layout-main">
      <header className="workspace-layout-topbar">
        <UserAvatar className="workspace-layout-user-avatar workspace-layout-mobile-avatar" displayName={auth.user.displayName} telegramUserId={auth.user.telegramUserId} />
        <div className="workspace-layout-breadcrumb"><span>{unknownRoute ? "工作空间" : workspaceNavigation.find((group) => group.items.some((item) => item.id === page))?.label}</span><ChevronRight size={14} aria-hidden="true" /><strong>{unknownRoute ? "页面未找到" : pageLabel}</strong></div>
        <div className="workspace-layout-topbar-actions">
          <div className="workspace-layout-connection" aria-label={connectionLabel} title={connectionLabel}><span className={`workspace-layout-connection-dot${connectionReady ? " is-ready" : ""}`} aria-hidden="true" />{connectionLabel}</div>
          <UserAvatar className="workspace-layout-user-avatar workspace-layout-top-avatar" displayName={auth.user.displayName} telegramUserId={auth.user.telegramUserId} />
        </div>
      </header>
      <div className="workspace-layout-mobile-context">
        <span className="workspace-layout-mobile-workspace">{auth.workspace.name}</span>
        {workspaceSelect("workspace-select-mobile")}
        {workspaces.length <= 1 && <ChevronDown size={14} aria-hidden="true" />}
      </div>
      <main className="workspace-layout-content" aria-label={pageLabel}>
        {workspaceSwitchError && <div className="error-banner workspace-switch-error workspace-switch-error-inline" role="alert" aria-live="assertive">{workspaceSwitchError}</div>}
        {children}
      </main>
      <nav className="workspace-layout-bottom-nav" aria-label="主要导航" style={{ gridTemplateColumns: `repeat(${visiblePrimaryPages.length + 1}, minmax(0, 1fr))` }}>
        {visiblePrimaryPages.map((id) => {
          const item = navigationItemForPage(id);
          const Icon = item.icon;
          return <button type="button" key={id} className={`workspace-layout-bottom-link${!unknownRoute && page === id ? " is-active" : ""}`} aria-current={!unknownRoute && page === id ? "page" : undefined} onClick={() => onNavigate(id)}><Icon size={18} aria-hidden="true" /><span>{primaryLabels[id]}</span></button>;
        })}
        <button ref={moreTriggerRef} type="button" className={`workspace-layout-bottom-link${!primaryActive ? " is-active" : ""}`} aria-expanded={moreOpen} aria-controls="workspace-more-navigation" onClick={() => { returnFocusOnCloseRef.current = true; setMoreOpen(true); }}><MoreHorizontal size={18} aria-hidden="true" /><span>更多</span></button>
      </nav>
      <Sheet open={moreOpen} id="workspace-more-navigation" labelledBy="workspace-more-title" onClose={closeMore} overlayClassName="workspace-layout-overlay" panelClassName="workspace-layout-sheet" closeLabel="关闭更多菜单" initialFocusRef={closeButtonRef} returnFocusRef={moreTriggerRef} returnFocusOnCloseRef={returnFocusOnCloseRef} lockClassName="workspace-more-open">
          <div className="workspace-layout-sheet-handle" aria-hidden="true" />
          <header className="workspace-layout-sheet-heading"><div><span className="workspace-layout-kicker">WORKSPACE MENU</span><h2 id="workspace-more-title">更多页面</h2></div><button ref={closeButtonRef} type="button" className="workspace-layout-close" aria-label="关闭更多菜单" onClick={closeMore}><X size={18} /></button></header>
          <div className="workspace-layout-sheet-workspace"><span className="workspace-layout-avatar" aria-hidden="true">{auth.workspace.name.slice(0, 1)}</span><span><strong>{auth.workspace.name}</strong><small>{auth.role === "owner" ? "工作空间所有者" : auth.role}</small></span>{workspaceSelect("workspace-select-sheet")}</div>
          {workspaceSwitchError && <div className="error-banner workspace-switch-error" role="alert">{workspaceSwitchError}</div>}
          <nav className="workspace-layout-sheet-nav" aria-label="更多工作空间页面">
            {moreNavigationGroups.map((group) => {
              const visibleItems = group.items.filter((item) => canViewWorkspacePage(item.id, auth.role));
              return visibleItems.length ? <section className="workspace-layout-sheet-group" key={group.id}>
                <h3>{group.label}</h3>
                <div>{visibleItems.map(({ id, label, icon: Icon }) => <button type="button" key={id} className="workspace-layout-sheet-link" onClick={() => navigateFromMore(id)}><Icon size={16} aria-hidden="true" /><span>{label}</span></button>)}</div>
              </section> : null;
            })}
          </nav>
          {canAccessPlatformAdmin && <button type="button" className="workspace-layout-platform-link workspace-layout-sheet-platform" onClick={() => window.location.assign("/platform-admin")}><ShieldCheck size={16} aria-hidden="true" /><span>平台管理 · 独立入口</span><span className="workspace-layout-external">↗</span></button>}
      </Sheet>
    </div>
  </div>;
}
