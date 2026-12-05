import { getTelegramInitData } from "./telegram";

export type ApiResponse<T> = { ok: true; data: T; requestId?: string } | { ok: false; error: { code: string; message: string; details?: unknown; requestId?: string }; requestId?: string };
export type HealthPayload = { ok: boolean; service: string; version: string; uptimeSeconds: number; timestamp: string; dependencies: { database: string; telegram: string; r2: string } };
export type HealthReadiness = HealthPayload & { ready: boolean; blocking: string[] };
export type AuthData = { authenticated: boolean; user: { id: string; telegramUserId: string; displayName: string }; tenant: { id: string; name: string }; workspace: { id: string; name: string }; role: string; session: { token: string; expiresAt: string } };
export type Channel = { id: string; telegram_chat_id: string; username?: string; title: string; status: string; can_post: number; can_pin: number; can_delete: number };
export type Customer = { id: string; name: string; status: string; total_spend_minor: number; updated_at: string };
export type Order = { id: string; order_no: string; customer_id: string; channel_id: string; receivable_minor: number; currency: string; currency_scale: number; payment_status: string; status: string; content_json: string; created_at: string; updated_at: string };

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "/tg-api" : "https://tg-ad-manager-api.huaaplus.workers.dev")).replace(/\/$/, "");
const SESSION_KEY = "tg_ad_manager_session";
const CONTEXT_KEY = "tg_ad_manager_context";

export const apiConfig = { baseUrl: API_BASE_URL };

export class ApiError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

function sessionToken() { return localStorage.getItem(SESSION_KEY); }
function clearSession() { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(CONTEXT_KEY); }

export async function request<T>(path: string, init: RequestInit = {}, tokenOverride?: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type") && !(typeof FormData !== "undefined" && init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const token = tokenOverride === undefined ? sessionToken() : tokenOverride;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch (error) {
    throw new ApiError("NETWORK_ERROR", error instanceof Error ? error.message : "无法连接 API", 0);
  }
  if (response.status === 401 && tokenOverride === undefined) clearSession();
  let payload: ApiResponse<T>;
  try { payload = await response.json() as ApiResponse<T>; }
  catch { throw new ApiError("INVALID_API_RESPONSE", `API 返回了无法解析的响应（HTTP ${response.status}）`, response.status); }
  if (!response.ok || !payload.ok) {
    const error = payload.ok ? { code: "HTTP_ERROR", message: `服务返回 ${response.status}` } : payload.error;
    throw new ApiError(error.code, error.message, response.status);
  }
  return payload.data;
}

export async function getHealth(signal?: AbortSignal) { return fetch(`${API_BASE_URL}/api/v1/health`, { signal, headers: { Accept: "application/json" } }).then((response) => response.json() as Promise<ApiResponse<HealthPayload>>); }
export async function getReadiness(signal?: AbortSignal) { return fetch(`${API_BASE_URL}/health/ready`, { signal, headers: { Accept: "application/json" } }).then((response) => response.json() as Promise<HealthReadiness>); }

export async function authenticate(): Promise<AuthData> {
  const token = sessionToken();
  if (token) {
    try {
      const current = await request<{ authenticated?: boolean; userId?: string; tenantId?: string; workspaceId?: string; role?: string; expiresAt?: string }>("/api/v1/auth/me");
      const cached = localStorage.getItem(CONTEXT_KEY);
      if (cached) {
        const context = JSON.parse(cached) as AuthData;
        if (context.user && context.tenant && context.workspace && context.session) return { ...context, role: current.role ?? context.role, session: { ...context.session, token, expiresAt: current.expiresAt ?? context.session.expiresAt } };
      }
    } catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error; }
  }
  const initData = getTelegramInitData();
  if (!initData) throw new ApiError("INIT_DATA_REQUIRED", "请在 Telegram Mini App 中打开此工作台以登录", 400);
  const data = await request<AuthData>("/api/v1/auth/telegram", { method: "POST", body: JSON.stringify({ initData }), headers: { "X-Telegram-Init-Data": initData } }, null);
  localStorage.setItem(SESSION_KEY, data.session.token);
  localStorage.setItem(CONTEXT_KEY, JSON.stringify(data));
  return data;
}

export function logout() { clearSession(); }
export const getChannels = () => request<{ channels: Channel[] }>("/api/v1/channels");
export const getCustomers = () => request<{ customers: Customer[] }>("/api/v1/customers");
export const getOrders = () => request<{ orders: Order[] }>("/api/v1/orders");
