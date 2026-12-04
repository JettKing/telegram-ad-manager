import {
  Bell,
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  FileImage,
  LayoutDashboard,
  Megaphone,
  PackageOpen,
  Radio,
  Send,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type WorkspacePage =
  | "overview"
  | "orders"
  | "schedules"
  | "publishes"
  | "customers"
  | "channels"
  | "packages"
  | "media"
  | "finance"
  | "members"
  | "subscription"
  | "settings"
  | "audit";

export type NavigationGroupId = "workbench" | "advertising" | "resources" | "finance" | "workspace";
export type NavigationItem = { id: WorkspacePage; label: string; icon: LucideIcon };
export type NavigationGroup = { id: NavigationGroupId; label: string; items: NavigationItem[] };

export const workspaceNavigation: NavigationGroup[] = [
  { id: "workbench", label: "工作台", items: [{ id: "overview", label: "概览", icon: LayoutDashboard }] },
  { id: "advertising", label: "广告经营", items: [
    { id: "orders", label: "订单", icon: Megaphone },
    { id: "schedules", label: "排期", icon: CalendarDays },
    { id: "publishes", label: "发布任务", icon: Send },
  ] },
  { id: "resources", label: "资源管理", items: [
    { id: "customers", label: "客户", icon: Users },
    { id: "channels", label: "频道", icon: Radio },
    { id: "packages", label: "广告套餐", icon: PackageOpen },
    { id: "media", label: "素材中心", icon: FileImage },
  ] },
  { id: "finance", label: "财务", items: [{ id: "finance", label: "财务", icon: CircleDollarSign }] },
  { id: "workspace", label: "工作空间管理", items: [
    { id: "members", label: "成员", icon: Users },
    { id: "subscription", label: "订阅权益", icon: CircleDollarSign },
    { id: "settings", label: "告警配置", icon: Bell },
    { id: "audit", label: "操作审计", icon: ClipboardList },
  ] },
];

export const primaryMobilePages: WorkspacePage[] = ["overview", "orders", "finance"];
export const moreNavigationGroups = workspaceNavigation
  .map((group) => ({ ...group, items: group.items.filter((item) => !primaryMobilePages.includes(item.id)) }))
  .filter((group) => group.items.length > 0);

export function navigationItemForPage(page: WorkspacePage): NavigationItem {
  for (const group of workspaceNavigation) {
    const item = group.items.find((candidate) => candidate.id === page);
    if (item) return item;
  }
  return workspaceNavigation[0].items[0];
}
