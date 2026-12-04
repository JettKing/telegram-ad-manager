import type { ReactNode } from "react";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

type StatusMeta = { label: string; tone: StatusTone };

const statusMeta: Record<string, StatusMeta> = {
  active: { label: "正常", tone: "success" },
  approved: { label: "已通过", tone: "success" },
  completed: { label: "已完成", tone: "success" },
  published: { label: "已发布", tone: "success" },
  success: { label: "成功", tone: "success" },
  paid: { label: "已付款", tone: "success" },
  normal: { label: "正常", tone: "success" },
  pending: { label: "待处理", tone: "warning" },
  pending_payment: { label: "待付款", tone: "warning" },
  pending_review: { label: "待审核", tone: "warning" },
  retrying: { label: "重试中", tone: "warning" },
  scheduled: { label: "已排期", tone: "info" },
  publishing: { label: "发布中", tone: "info" },
  queued: { label: "排队中", tone: "info" },
  partially_refunded: { label: "部分退款", tone: "warning" },
  draft: { label: "草稿", tone: "neutral" },
  cancelled: { label: "已取消", tone: "neutral" },
  inactive: { label: "已停用", tone: "neutral" },
  unbound: { label: "已解绑", tone: "neutral" },
  failed: { label: "失败", tone: "danger" },
  rejected: { label: "已拒绝", tone: "danger" },
  succeeded: { label: "成功", tone: "success" },
  dead_letter: { label: "死信", tone: "danger" },
  uncertain: { label: "结果不确定", tone: "danger" },
  permission_error: { label: "权限异常", tone: "danger" },
};

export function statusLabel(status: string | null | undefined): string {
  if (!status) return "未知";
  return statusMeta[status]?.label ?? status;
}

export function statusTone(status: string | null | undefined): StatusTone {
  return statusMeta[status ?? ""]?.tone ?? "neutral";
}

type StatusChipProps = {
  status?: string | null;
  label?: string;
  tone?: StatusTone;
  icon?: ReactNode;
  showDot?: boolean;
  className?: string;
};

export function StatusChip({ status, label, tone, icon, showDot = true, className = "" }: StatusChipProps) {
  const resolvedTone = tone ?? statusTone(status);
  const resolvedLabel = label ?? statusLabel(status);
  const labelLength = Array.from(resolvedLabel).length;
  const compactLabelClass = labelLength > 4 ? " status-badge-very-compact-label" : labelLength > 3 ? " status-badge-compact-label" : "";
  return <span className={`status-badge status-badge-${resolvedTone}${compactLabelClass}${className ? ` ${className}` : ""}`} aria-label={resolvedLabel}>
    {icon ?? (showDot ? <span className="status-badge-dot" aria-hidden="true" /> : null)}
    <span>{resolvedLabel}</span>
  </span>;
}

export default StatusChip;
