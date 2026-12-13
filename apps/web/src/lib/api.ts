import type { ApiResponse, HealthPayload } from "@tg-ad-manager/contracts";
import { getTelegramInitData } from "../telegram";

const PRODUCTION_API_BASE_URL = "https://tg-ad-manager-api.huaaplus.workers.dev";
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? PRODUCTION_API_BASE_URL : "")).replace(/\/$/, "");
const SESSION_KEY = "tg_ad_manager_session";
const CONTEXT_KEY = "tg_ad_manager_context";
const PLATFORM_ADMIN_SESSION_KEY = "tg_ad_manager_platform_admin_session";

export type SessionUser = { id: string; telegramUserId: string; displayName: string };
export type AuthData = { authenticated: boolean; user: SessionUser; tenant: { id: string; name: string }; workspace: { id: string; name: string }; role: string; permissions?: string[]; session: { token: string; expiresAt: string } };
export type PlatformAdminAuth = { authenticated: boolean; admin: { telegramUserId: string; displayName: string }; session?: { token: string; expiresAt: string }; expiresAt?: string };
type AuthMeData = { authenticated?: boolean; userId?: string; tenantId?: string; workspaceId?: string; role?: string; permissions?: string[]; expiresAt?: string };
export type Channel = { id: string; telegram_chat_id: string; username?: string; title: string; status: string; can_post: number; can_pin: number; can_delete: number };
export type Customer = { id: string; name: string; contact?: string; telegram_user_id?: string; telegram_username?: string; source?: string; notes?: string; status: string; total_spend_minor: number; updated_at: string };
export type Package = { id: string; name: string; description?: string; ad_type: string; publish_count: number; display_duration_seconds?: number | null; pin_duration_seconds?: number | null; publish_interval_seconds?: number | null; auto_unpin?: number; attempt_auto_delete?: number; delete_failure_policy?: string; price_minor: number; currency: string; currency_scale: number; network?: string | null; discount_price_minor?: number | null; is_enabled: number; is_public: number };
export type Order = { id: string; order_no: string; customer_id: string; channel_id: string; package_id: string; receivable_minor: number; currency: string; currency_scale: number; network?: string | null; payment_status: string; status: string; content_json: string; created_at: string; updated_at: string };
export type PaymentProofUpload = { id: string; file_name: string; mime_type: string; file_size: number; created_at: string };
export type Schedule = { id: string; orderId: string; orderNo?: string; channelId: string; scheduleType: string; startAt: string; endAt: string; timezone: string; status: string; createdAt: string; updatedAt: string } & Record<string, unknown>;
export type PublishTask = { id: string; orderId: string; orderNo?: string; scheduleId: string; channelId: string; status: string; attempts: number; maxAttempts: number; availableAt: string; lockedAt?: string | null; completedAt?: string | null; lastErrorCode?: string | null; lastErrorMessage?: string | null; createdAt: string; updatedAt: string } & Record<string, unknown>;
export type Payment = { id: string; order_id: string; order_no?: string; method: string; amount_minor: number; currency?: string; amount_scale?: number; network?: string | null; transaction_ref?: string; proof_asset_id?: string; status: string; reviewed_by?: string; reviewed_at?: string; review_note?: string; created_at: string };
export type Refund = { id: string; order_id: string; order_no?: string; payment_submission_id?: string | null; amount_minor: number; currency?: string; amount_scale?: number; network?: string | null; actual_amount_minor?: number | null; reason: string; method?: string; transaction_ref?: string; status: string; requested_by?: string; reviewed_by?: string; reviewed_at?: string; review_note?: string; disbursed_by?: string; disbursed_at?: string; disbursement_method?: string; disbursement_transaction_ref?: string; disbursement_legacy_inferred?: number; created_at: string };
export type ReconciliationRow = { orderId: string; orderNo: string; dueMinor: number; currency: string; amountScale: number; network?: string | null; approvedPaymentMinor: number; disbursedRefundMinor: number; legacyRefundMinor: number; paymentStatus: string; status: string };
export type TimelineEvent = { createdAt: string; type: string; objectId?: string; paymentSubmissionId?: string; details?: string; status?: string; amountMinor?: number; currency?: string; amountScale?: number; network?: string | null; reason?: string; entryType?: string; direction?: string; transactionRef?: string; disbursedAt?: string; disbursedBy?: string; disbursementMethod?: string; disbursementTransactionRef?: string; disbursementLegacyInferred?: number };
export type ExpirationFailure = { id: string; orderId: string; orderNo?: string; taskId: string; channelId: string; telegramChatId: string; status: string; attempts: number; nextAttemptAt?: string; lastError?: string; firstFailedAt?: string; lastAttemptAt?: string; resolvedAt?: string; resolutionNote?: string };
export type MediaAsset = { id: string; media_type: string; file_id?: string; file_name?: string; mime_type?: string; file_size?: number; width?: number; height?: number; duration_seconds?: number; caption?: string; media_group_id?: string; review_status?: string; review_note?: string; reviewed_at?: string; created_at: string };
export type OperationsSummary = { taskCounts: Record<string, number>; staleProcessing: number; openAlerts: number; latestCron?: { status: string; checkedAt: string; details: Record<string, unknown> } };
export type TelegramAlertConfiguration = { configured: boolean; channelType: "telegram"; destinations: Array<{ maskedDestination: string; updatedAt: string }> };
export type WorkspaceMember = { userId: string; telegramUserId: string; username?: string; displayName: string; role: string; status: string; joinedAt: string; lastSeenAt?: string };
export type WorkspaceMemberInvitation = { id: string; telegramUserId: string; role: string; status: string; invitedByUserId: string; invitedByName?: string; expiresAt: string; createdAt: string };
export type IncomingWorkspaceInvitation = { id: string; tenantId: string; tenantName: string; workspaceId: string; workspaceName: string; role: string; invitedByUserId: string; invitedByName?: string; expiresAt: string; createdAt: string };
export type WorkspaceOption = { tenantId: string; tenantName: string; workspaceId: string; workspaceName: string; role: string };
export type AuditLog = { id: string; actorUserId?: string; actorDisplayName?: string; action: string; entityType: string; entityId: string; beforeSummary?: string; afterSummary?: string; source: string; result: string; createdAt: string };
export type PlatformAdminOverview = { totalUsers: number; activeUsers: number; totalTenants: number; totalWorkspaces: number; activeWorkspaces: number; activeSubscriptionsByPlan: Array<{ planCode: string; count: number }> };
export type PlatformUser = { id: string; telegramUserId: string; username: string | null; displayName: string; status: "active" | "suspended"; createdAt: string; lastSeenAt: string | null };
export type PlatformWorkspace = { workspaceId: string; workspaceName: string; workspaceStatus: string; tenantId: string; tenantName: string; tenantStatus: string; memberCount: number; planCode: string | null; subscriptionStatus: string | null; subscriptionPeriodEnd: string | null };
export type PlatformAuditEvent = { id: string; actorAdminId: string | null; actorUserId: string | null; action: string; entityType: string; entityId: string; tenantId: string | null; workspaceId: string | null; before: string | null; after: string | null; createdAt: string };
export type PlatformCheckoutRequest = { requestId: string; tenantId: string; tenantName: string | null; workspaceId: string; workspaceName: string | null; planCode: string; planName: string; billingPeriod: SubscriptionBillingPeriod; amountMinor: number; currency: string; status: string; requesterTelegramUserId: string | null; requesterDisplayName: string | null; paymentReference: string | null; hasProof: number; createdAt: string; reviewedAt: string | null; reviewNote: string | null };
export type PlatformSaasSubscription = { subscriptionId: string; tenantId: string; tenantName: string | null; workspaceId: string; workspaceName: string | null; planCode: string; planName: string; status: string; currentPeriodStart: string; currentPeriodEnd: string; cancelAtPeriodEnd: number; updatedAt: string };
export type PlatformSubscriptionAction = { action: "extend"; days: number } | { action: "change_plan"; planCode: string } | { action: "pause" | "resume" | "cancel" };
export type HealthReadiness = HealthPayload & { ready: boolean; blocking: string[] };
export type SubscriptionBillingPeriod = "monthly" | "yearly" | "lifetime";
export type SubscriptionPlan = { id: string; code: string; name: string; description: string; is_active: number; version: number; prices: Array<{ billing_period: SubscriptionBillingPeriod; amount_minor: number; currency: string }>; entitlements: Array<{ entitlement_key: string; limit_value: number | null; enabled: number }> };
export type WorkspaceSubscription = { id: string; tenant_id: string; workspace_id: string; plan_id: string; code: string; name: string; status: string; current_period_start: string; current_period_end: string; cancel_at_period_end: number; read_only_after_expiry: number };
export type SubscriptionEntitlement = { entitlement_key: string; limit_value: number | null; enabled: number; usedValue: number };
export type SubscriptionOverview = { subscription: WorkspaceSubscription; plans: SubscriptionPlan[]; periodKey: string; entitlements: SubscriptionEntitlement[] };
export type SubscriptionEvent = { id: string; event_type: string; before_json: string | null; after_json: string | null; actor_user_id: string | null; actor_admin_id: string | null; created_at: string };
export type SubscriptionCheckoutRequest = { requestId: string; planCode: string; billingPeriod: SubscriptionBillingPeriod; amountMinor: number; currency: string; status: string; paymentReference: string | null; hasProof: number; paymentAsset?: "USDT" | null; paymentNetwork?: "TRC20" | null; expectedPaymentAmount?: string | null; paymentStatus?: string; paymentAddress?: string | null; paymentTxHash?: string | null; paymentConfirmations?: number | null; createdAt: string; updatedAt: string };

export class ApiError extends Error { constructor(public readonly code: string, message: string, public readonly status: number) { super(message); } }
function sessionToken(): string | null { return localStorage.getItem(SESSION_KEY); }
function clearSession(): void { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(CONTEXT_KEY); }
function clearSessionIfUnauthorized(response: Response): void { if (response.status === 401) clearSession(); }
function platformAdminSessionToken(): string | null { return localStorage.getItem(PLATFORM_ADMIN_SESSION_KEY); }
function clearPlatformAdminSession(): void { localStorage.removeItem(PLATFORM_ADMIN_SESSION_KEY); }
export async function request<T>(path: string, init: RequestInit = {}, tokenOverride?: string | null): Promise<T> { const headers = new Headers(init.headers); headers.set("Accept", "application/json"); if (init.body && !headers.has("Content-Type") && !(typeof FormData !== "undefined" && init.body instanceof FormData)) headers.set("Content-Type", "application/json"); const token = tokenOverride === undefined ? sessionToken() : tokenOverride; if (token) headers.set("Authorization", `Bearer ${token}`); const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers }); if (response.status === 401 && tokenOverride === undefined) clearSession(); if (response.status === 401 && tokenOverride && path.startsWith("/api/v1/admin/")) clearPlatformAdminSession(); let payload: ApiResponse<T>; try { payload = await response.json() as ApiResponse<T>; } catch { throw new ApiError("INVALID_API_RESPONSE", `API 返回了无法解析的响应（HTTP ${response.status}）`, response.status); } if (!response.ok || !payload.ok) { const error = payload.ok ? { code: "HTTP_ERROR", message: `服务返回 ${response.status}` } : payload.error; throw new ApiError(error.code, error.message, response.status); } return payload.data; }
function platformAdminRequest<T>(path: string, init: RequestInit = {}): Promise<T> { const token = platformAdminSessionToken(); if (!token) throw new ApiError("PLATFORM_ADMIN_AUTH_REQUIRED", "请从 Telegram 重新打开平台管理", 401); return request<T>(path, init, token); }
export async function getHealth(signal?: AbortSignal): Promise<ApiResponse<HealthPayload>> { const response = await fetch(`${API_BASE_URL}/api/v1/health`, { signal, headers: { Accept: "application/json" } }); return await response.json() as ApiResponse<HealthPayload>; }
export async function getReadiness(signal?: AbortSignal): Promise<HealthReadiness> { const response = await fetch(`${API_BASE_URL}/health/ready`, { signal, headers: { Accept: "application/json" } }); return await response.json() as HealthReadiness; }
export async function authenticate(): Promise<AuthData> { const token = sessionToken(); if (token) { try { const current = await request<AuthMeData>("/api/v1/auth/me"); if (current.authenticated === false || typeof current.role !== "string" || !current.role) { clearSession(); throw new ApiError("INVALID_AUTH_CONTEXT", "服务端未返回有效的当前角色", 401); } const saved = localStorage.getItem(CONTEXT_KEY); if (saved) { try { const cached = JSON.parse(saved) as AuthData; const identityMatches = (!current.userId || cached.user?.id === current.userId) && (!current.tenantId || cached.tenant?.id === current.tenantId) && (!current.workspaceId || cached.workspace?.id === current.workspaceId); if (identityMatches && cached.user && cached.tenant && cached.workspace && cached.session) { const updated: AuthData = { ...cached, role: current.role, session: { ...cached.session, token, expiresAt: current.expiresAt ?? cached.session.expiresAt } }; if (Array.isArray(current.permissions)) updated.permissions = current.permissions; else delete updated.permissions; localStorage.setItem(CONTEXT_KEY, JSON.stringify(updated)); return updated; } } catch { localStorage.removeItem(CONTEXT_KEY); } } } catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error; } } const initData = getTelegramInitData(); if (!initData) throw new ApiError("INIT_DATA_REQUIRED", "请点击 Telegram 输入框旁的 Open 按钮打开 Mini App", 400); const data = await request<AuthData>("/api/v1/auth/telegram", { method: "POST", body: JSON.stringify({ initData }), headers: { "X-Telegram-Init-Data": initData } }); localStorage.setItem(SESSION_KEY, data.session.token); localStorage.setItem(CONTEXT_KEY, JSON.stringify(data)); return data; }
export async function logout(): Promise<void> { try { if (sessionToken()) await request<{ loggedOut: boolean }>("/api/v1/auth/logout", { method: "POST" }); } finally { clearSession(); } }
export const getPlatformAdminEntryAccess = () => request<{ authorized: boolean }>("/api/v1/admin/platform/entry");
export const getWorkspace = () => request<{ tenantId: string; workspaceId: string; role: string; permissions: string[] }>("/api/v1/workspace/context");
export const getWorkspaces = () => request<{ workspaces: WorkspaceOption[]; currentWorkspaceId: string }>("/api/v1/workspaces");
export async function selectWorkspace(workspaceId: string): Promise<AuthData> {
  const selected = await request<{ tenant: AuthData["tenant"]; workspace: AuthData["workspace"]; role: string; session: AuthData["session"] }>("/api/v1/workspaces/select", { method: "POST", body: JSON.stringify({ workspaceId }) });
  const raw = localStorage.getItem(CONTEXT_KEY);
  if (!raw) throw new ApiError("AUTH_CONTEXT_MISSING", "登录上下文已失效，请重新登录", 401);
  const current = JSON.parse(raw) as AuthData;
  const updated: AuthData = { ...current, tenant: selected.tenant, workspace: selected.workspace, role: selected.role, session: selected.session };
  localStorage.setItem(SESSION_KEY, selected.session.token);
  localStorage.setItem(CONTEXT_KEY, JSON.stringify(updated));
  return updated;
}
export const getWorkspaceMembers = () => request<{ members: WorkspaceMember[] }>("/api/v1/workspace/members");
export async function fetchMemberAvatar(userId: string): Promise<Blob | null> {
  const token = sessionToken();
  const response = await fetch(`${API_BASE_URL}/api/v1/workspace/members/${encodeURIComponent(userId)}/avatar`, { headers: { Accept: "image/*", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (response.status === 404) return null;
  clearSessionIfUnauthorized(response);
  if (!response.ok) throw new ApiError("MEMBER_AVATAR_FAILED", "成员头像加载失败", response.status);
  return response.blob();
}
export const updateWorkspaceMember = (userId: string, input: { role?: string; status?: string }) => request<{ updated: boolean }>(`/api/v1/workspace/members/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(input) });
export const removeWorkspaceMember = (userId: string) => request<{ removed: boolean }>(`/api/v1/workspace/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
export const getMemberInvitations = () => request<{ invitations: WorkspaceMemberInvitation[] }>("/api/v1/workspace/member-invitations");
export const createMemberInvitation = (telegramUserId: string, role: string) => request<{ invitationId: string; status: string; expiresAt: string }>("/api/v1/workspace/member-invitations", { method: "POST", body: JSON.stringify({ telegramUserId, role }) });
export const cancelMemberInvitation = (invitationId: string) => request<{ cancelled: boolean; invitationId: string }>(`/api/v1/workspace/member-invitations/${encodeURIComponent(invitationId)}/cancel`, { method: "POST" });
export const getIncomingInvitations = () => request<{ invitations: IncomingWorkspaceInvitation[] }>("/api/v1/member-invitations");
export const acceptMemberInvitation = (invitationId: string) => request<{ accepted: true; workspaceId: string; tenantId: string }>(`/api/v1/workspace/member-invitations/${encodeURIComponent(invitationId)}/accept`, { method: "POST" });
export const getAuditLogs = (limit = 100) => request<{ logs: AuditLog[] }>(`/api/v1/audit-logs?limit=${limit}`);
export const getSubscriptionPlans = () => request<{ plans: SubscriptionPlan[] }>("/api/v1/subscription/plans");
export const getSubscriptionOverview = () => request<SubscriptionOverview>("/api/v1/subscription");
export const getSubscriptionHistory = (limit = 50) => request<{ events: SubscriptionEvent[] }>(`/api/v1/subscription/history?limit=${Math.max(1, Math.min(100, Math.floor(limit)))}`);
export const getSubscriptionCheckoutRequests = (limit = 20) => request<{ requests: SubscriptionCheckoutRequest[] }>(`/api/v1/subscription/checkouts?limit=${Math.max(1, Math.min(100, Math.floor(limit)))}`);
export const requestSubscriptionCheckout = (planCode: string, billingPeriod: SubscriptionBillingPeriod, idempotencyKey = `checkout:${crypto.randomUUID()}`) => request<{ requestId: string; status: string; amountMinor: number; currency: string; paymentAsset?: "USDT"; paymentNetwork?: "TRC20"; paymentAddress?: string; expectedPaymentAmount?: string }>("/api/v1/subscription/checkout", { method: "POST", body: JSON.stringify({ planCode, billingPeriod, idempotencyKey }) });
export const uploadSubscriptionCheckoutProof = (requestId: string, file: File, paymentReference = "") => { const form = new FormData(); form.append("file", file); form.append("paymentReference", paymentReference); return request<{ requestId: string; fileName: string; mimeType: string; fileSize: number; hasProof: boolean }>(`/api/v1/subscription/checkouts/${encodeURIComponent(requestId)}/proof`, { method: "POST", body: form }); };
export const cancelSubscriptionCheckout = (requestId: string) => request<{ requestId: string; cancelled: boolean }>(`/api/v1/subscription/checkouts/${encodeURIComponent(requestId)}/cancel`, { method: "POST" });
export const cancelSubscriptionAtPeriodEnd = () => request<{ cancelled: boolean; currentPeriodEnd: string }>("/api/v1/subscription/cancel", { method: "POST" });
export async function authenticatePlatformAdmin(): Promise<PlatformAdminAuth> {
  const token = platformAdminSessionToken();
  if (token) {
    try {
      const current = await request<{ authenticated: boolean; admin: PlatformAdminAuth["admin"]; expiresAt: string }>("/api/v1/admin/auth/me", {}, token);
      return { authenticated: true, admin: current.admin, expiresAt: current.expiresAt };
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      clearPlatformAdminSession();
    }
  }
  const initData = getTelegramInitData();
  if (!initData) throw new ApiError("INIT_DATA_REQUIRED", "请从 Telegram 重新打开平台管理员入口", 400);
  const created = await request<{ authenticated: true; admin: PlatformAdminAuth["admin"]; session: { token: string; expiresAt: string } }>("/api/v1/admin/auth/telegram", { method: "POST", body: JSON.stringify({ initData }), headers: { "X-Telegram-Init-Data": initData } }, null);
  localStorage.setItem(PLATFORM_ADMIN_SESSION_KEY, created.session.token);
  return { authenticated: true, admin: created.admin, session: created.session };
}
export async function logoutPlatformAdmin(): Promise<void> { const token = platformAdminSessionToken(); try { if (token) await request<{ loggedOut: boolean }>("/api/v1/admin/auth/logout", { method: "POST" }, token); } finally { clearPlatformAdminSession(); } }
export const getPlatformAdminOverview = () => platformAdminRequest<PlatformAdminOverview>("/api/v1/admin/platform/overview");
export const getPlatformAdminUsers = (query = "", limit = 100) => platformAdminRequest<{ users: PlatformUser[] }>(`/api/v1/admin/platform/users?q=${encodeURIComponent(query)}&limit=${limit}`);
export const getPlatformAdminWorkspaces = (query = "", limit = 100) => platformAdminRequest<{ workspaces: PlatformWorkspace[] }>(`/api/v1/admin/platform/workspaces?q=${encodeURIComponent(query)}&limit=${limit}`);
export const getPlatformAdminAudit = (limit = 100) => platformAdminRequest<{ events: PlatformAuditEvent[] }>(`/api/v1/admin/platform/audit?limit=${limit}`);
export const setPlatformAdminUserStatus = (userId: string, status: "active" | "suspended") => platformAdminRequest<{ updated: boolean; before: string; after: string }>(`/api/v1/admin/platform/users/${encodeURIComponent(userId)}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
export const getPlatformAdminCheckoutRequests = (status: "pending" | "all" = "pending", limit = 50) => platformAdminRequest<{ requests: PlatformCheckoutRequest[] }>(`/api/v1/admin/subscriptions/checkouts?status=${status}&limit=${Math.max(1, Math.min(100, Math.floor(limit)))}`);
export const reviewPlatformAdminCheckout = (requestId: string, decision: "approved" | "rejected", note: string) => platformAdminRequest<{ requestId: string; status: "approved" | "rejected"; subscriptionId?: string }>(`/api/v1/admin/subscriptions/${encodeURIComponent(requestId)}/review`, { method: "POST", body: JSON.stringify({ decision, note }) });
export const getPlatformAdminSubscriptions = (status: "current" | "all" = "current", limit = 100) => platformAdminRequest<{ subscriptions: PlatformSaasSubscription[] }>(`/api/v1/admin/subscriptions?status=${status}&limit=${Math.max(1, Math.min(200, Math.floor(limit)))}`);
export const managePlatformAdminSubscription = (subscriptionId: string, action: PlatformSubscriptionAction, note: string) => platformAdminRequest<{ subscriptionId: string; action: string; status: string; planCode: string; currentPeriodEnd: string; duplicate: false }>(`/api/v1/admin/subscriptions/${encodeURIComponent(subscriptionId)}/lifecycle`, { method: "POST", body: JSON.stringify({ ...action, note }) });
export async function openPlatformAdminCheckoutProof(requestId: string): Promise<void> {
  const token = platformAdminSessionToken();
  if (!token) throw new ApiError("PLATFORM_ADMIN_AUTH_REQUIRED", "请从 Telegram 重新打开平台管理", 401);
  const preview = window.open("about:blank", "_blank");
  if (preview) preview.opener = null;
  const response = await fetch(`${API_BASE_URL}/api/v1/admin/subscriptions/checkouts/${encodeURIComponent(requestId)}/proof`, { headers: { Accept: "application/octet-stream", Authorization: `Bearer ${token}` } });
  if (response.status === 401) clearPlatformAdminSession();
  if (!response.ok) {
    preview?.close();
    let message = `凭证预览失败（HTTP ${response.status}）`;
    try { const payload = await response.json() as ApiResponse<unknown>; if (!payload.ok) message = payload.error.message; } catch {}
    throw new ApiError("CHECKOUT_PROOF_PREVIEW_FAILED", message, response.status);
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  if (preview) preview.location.replace(objectUrl);
  else { const anchor = document.createElement("a"); anchor.href = objectUrl; anchor.target = "_blank"; anchor.rel = "noopener"; anchor.click(); }
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
export const getChannels = () => request<{ channels: Channel[] }>("/api/v1/channels");
export const bindChannel = (chatId: string) => request<{ channelId: string; status: string; title: string; telegramChatId: string }>("/api/v1/channels/bind", { method: "POST", body: JSON.stringify({ chatId }) });
export const recheckChannel = (channelId: string) => request<{ channelId: string; status: string; permissions: Record<string, boolean> }>(`/api/v1/channels/${encodeURIComponent(channelId)}/recheck`, { method: "POST" });
export const unbindChannel = (channelId: string) => request<{ unbound: boolean; channelId: string }>(`/api/v1/channels/${encodeURIComponent(channelId)}/unbind`, { method: "POST" });
export const getCustomers = () => request<{ customers: Customer[] }>("/api/v1/customers");
export const createCustomer = (input: Record<string, unknown>) => request<{ customerId: string }>("/api/v1/customers", { method: "POST", body: JSON.stringify(input) });
export const updateCustomer = (customerId: string, input: Record<string, unknown>) => request<{ updated: boolean }>(`/api/v1/customers/${encodeURIComponent(customerId)}`, { method: "PATCH", body: JSON.stringify(input) });
export const setCustomerStatus = (customerId: string, status: "normal" | "inactive") => request<{ updated: boolean; status: string }>(`/api/v1/customers/${encodeURIComponent(customerId)}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
export const getPackages = () => request<{ packages: Package[] }>("/api/v1/packages");
export const createPackage = (input: Record<string, unknown>) => request<{ packageId: string }>("/api/v1/packages", { method: "POST", body: JSON.stringify(input) });
export const updatePackage = (packageId: string, input: Record<string, unknown>) => request<{ updated: boolean }>(`/api/v1/packages/${encodeURIComponent(packageId)}`, { method: "PATCH", body: JSON.stringify(input) });
export const setPackageEnabled = (packageId: string, enabled: boolean) => request<{ updated: boolean; enabled: boolean }>(`/api/v1/packages/${encodeURIComponent(packageId)}/status`, { method: "PATCH", body: JSON.stringify({ enabled }) });
export const getOrders = () => request<{ orders: Order[] }>("/api/v1/orders");
export const createOrder = (input: Record<string, unknown>) => request<{ orderId: string; orderNo: string; receivableMinor: number }>("/api/v1/orders", { method: "POST", body: JSON.stringify(input) });
export const submitOrder = (orderId: string) => request<{ updated: boolean; status: string }>(`/api/v1/orders/${orderId}/submit`, { method: "POST" });
export const createPayment = (orderId: string, input: Record<string, unknown>) => request<{ paymentId: string; status: string }>(`/api/v1/orders/${orderId}/payments`, { method: "POST", body: JSON.stringify(input) });
export const uploadPaymentProof = (file: File) => { const form = new FormData(); form.append("file", file); return request<{ proofAssetId: string; fileName: string; mimeType: string; fileSize: number; status: string }>("/api/v1/payments/proofs/upload", { method: "POST", body: form }); };
export const getPaymentProofUploads = () => request<{ proofs: PaymentProofUpload[] }>("/api/v1/payments/proofs");
export const getPendingPayments = () => request<{ payments: Payment[] }>("/api/v1/finance/payments/pending");
export async function downloadPaymentProof(proofId: string): Promise<void> { const token = sessionToken(); const response = await fetch(`${API_BASE_URL}/api/v1/payments/proofs/${encodeURIComponent(proofId)}`, { headers: { Accept: "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) } }); clearSessionIfUnauthorized(response); if (!response.ok) { let message = `凭证下载失败（HTTP ${response.status}）`; try { const payload = await response.json() as ApiResponse<unknown>; if (!payload.ok) message = payload.error.message; } catch {} throw new ApiError("PAYMENT_PROOF_DOWNLOAD_FAILED", message, response.status); } const blob = await response.blob(); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.target = "_blank"; anchor.rel = "noopener"; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); }

export const reviewPayment = (paymentId: string, input: Record<string, unknown>) => request<{ orderId: string; orderPaymentStatus: string; orderStatus: string }>(`/api/v1/finance/payments/${paymentId}/review`, { method: "POST", body: JSON.stringify(input) });
export const getPendingRefunds = () => request<{ refunds: Refund[] }>("/api/v1/finance/refunds/pending");
export const reviewRefund = (refundId: string, input: Record<string, unknown>) => request<{ orderId: string; status: string }>(`/api/v1/finance/refunds/${refundId}/review`, { method: "POST", body: JSON.stringify(input) });
export const disburseRefund = (refundId: string, input: { method?: string; transactionRef?: string; actualAmountMinor: number }) => request<{ orderId: string; status: string }>(`/api/v1/finance/refunds/${refundId}/disburse`, { method: "POST", body: JSON.stringify(input) });
export const getReconciliation = () => request<{ orders: ReconciliationRow[] }>("/api/v1/finance/reconciliation");
export const getOrderTimeline = (orderId: string) => request<{ events: TimelineEvent[] }>(`/api/v1/orders/${orderId}/timeline`);
export const createRefund = (orderId: string, input: Record<string, unknown>) => request<{ refundId: string; status: string }>(`/api/v1/orders/${orderId}/refunds`, { method: "POST", body: JSON.stringify(input) });
export const transitionOrder = (orderId: string, to: string, reason?: string) => request<{ updated: boolean; status: string }>(`/api/v1/orders/${orderId}/transition`, { method: "POST", body: JSON.stringify({ to, reason }) });
export const createSchedule = (orderId: string, input: Record<string, unknown>) => { const idempotencyKey = typeof input.idempotencyKey === "string" ? input.idempotencyKey : undefined; return request<{ scheduleId: string; taskId: string; idempotencyKey: string }>(`/api/v1/orders/${orderId}/schedules`, { method: "POST", headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined, body: JSON.stringify(input) }); };
export async function getSchedules(): Promise<{ schedules: Schedule[] }> { const response = await request<{ schedules: Array<Record<string, unknown>> }>("/api/v1/schedules"); return { schedules: response.schedules.map((schedule) => ({ ...schedule, orderId: schedule.orderId ?? schedule.order_id, orderNo: schedule.orderNo ?? schedule.order_no, channelId: schedule.channelId ?? schedule.channel_id, scheduleType: schedule.scheduleType ?? schedule.schedule_type, startAt: schedule.startAt ?? schedule.start_at ?? schedule.scheduled_at, endAt: schedule.endAt ?? schedule.end_at, createdAt: schedule.createdAt ?? schedule.created_at, updatedAt: schedule.updatedAt ?? schedule.updated_at } as Schedule)) }; }
export async function getPublishTasks(): Promise<{ tasks: PublishTask[] }> { const response = await request<{ tasks: Array<Record<string, unknown>> }>("/api/v1/publish-tasks"); return { tasks: response.tasks.map((task) => ({ ...task, orderId: task.orderId ?? task.order_id, orderNo: task.orderNo ?? task.order_no, scheduleId: task.scheduleId ?? task.schedule_id, channelId: task.channelId ?? task.channel_id, attempts: task.attempts ?? task.attempt_count, maxAttempts: task.maxAttempts ?? task.max_attempts, availableAt: task.availableAt ?? task.scheduled_at, lastErrorCode: task.lastErrorCode ?? task.last_error_code, lastErrorMessage: task.lastErrorMessage ?? task.last_error } as PublishTask)) }; }
export const getOperationsSummary = () => request<OperationsSummary>("/api/v1/operations/summary");
export const getExpirationFailures = () => request<{ failures: ExpirationFailure[] }>("/api/v1/expiration-failures");
export const retryExpirationFailure = (failureId: string) => request<{ retried: boolean; status: string }>(`/api/v1/expiration-failures/${failureId}/retry`, { method: "POST" });
export const acknowledgeExpirationFailure = (failureId: string, note?: string) => request<{ acknowledged: boolean; status: string }>(`/api/v1/expiration-failures/${failureId}/acknowledge`, { method: "POST", body: JSON.stringify({ note }) });
export const getTelegramAlertConfiguration = () => request<TelegramAlertConfiguration>("/api/v1/operations/notification-channels/telegram");
export const configureTelegramAlerts = (chatId: string) => request<{ configured: boolean; channelType: string }>("/api/v1/operations/notification-channels/telegram", { method: "POST", body: JSON.stringify({ chatId }) });
export const retryPublishTask = (taskId: string, confirmUncertain = false) => request<{ retried: boolean; status: string }>(`/api/v1/publish-tasks/${taskId}/retry`, { method: "POST", body: JSON.stringify({ confirmUncertain }) });
export const cancelPublishTask = (taskId: string) => request<{ cancelled: boolean; status: string }>(`/api/v1/publish-tasks/${taskId}/cancel`, { method: "POST" });
export const getMedia = () => request<{ assets: MediaAsset[] }>("/api/v1/media-assets");

export const reviewMediaAsset = (assetId: string, status: "approved" | "rejected", note?: string) => request<{ updated: boolean; status: string }>(`/api/v1/media-assets/${encodeURIComponent(assetId)}/review`, { method: "POST", body: JSON.stringify({ status, note }) });
export const replaceMediaAsset = (assetId: string, replacementAssetId: string) => request<{ updated: boolean; status: string }>(`/api/v1/media-assets/${encodeURIComponent(assetId)}/replace`, { method: "POST", body: JSON.stringify({ replacementAssetId }) });
export async function fetchMediaPreview(assetId: string): Promise<Blob> { const token = sessionToken(); const response = await fetch(`${API_BASE_URL}/api/v1/media-assets/${encodeURIComponent(assetId)}/preview`, { headers: { Accept: "*/*", ...(token ? { Authorization: `Bearer ${token}` } : {}) } }); clearSessionIfUnauthorized(response); if (!response.ok) throw new ApiError("MEDIA_PREVIEW_FAILED", "素材预览失败", response.status); return response.blob(); }
export async function openMediaPreview(assetId: string): Promise<void> { const blob = await fetchMediaPreview(assetId); const url = URL.createObjectURL(blob); window.open(url, "_blank", "noopener,noreferrer"); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
