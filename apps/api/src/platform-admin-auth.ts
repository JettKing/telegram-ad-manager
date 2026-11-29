import type { D1Like } from "@tg-ad-manager/telegram";

export interface PlatformAdminIdentity {
  sessionId: string;
  telegramUserId: string;
  displayName: string;
  expiresAt: string;
}

export interface PlatformAdminSession extends PlatformAdminIdentity {
  token: string;
}

interface SessionRow {
  id: string;
  telegram_user_id: string;
  display_name: string;
  expires_at: string;
}

function digestHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function tokenHash(token: string): Promise<string> {
  return digestHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token) as unknown as BufferSource));
}

function makeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function normalizedAllowlist(configuredIds: string): Set<string> {
  return new Set(configuredIds.split(",").map((id) => id.trim()).filter((id) => /^\d+$/.test(id)));
}

export async function issuePlatformAdminSession(
  db: D1Like,
  telegramUserId: string,
  displayName: string,
  ttlSeconds = 1_800,
  now = new Date(),
): Promise<PlatformAdminSession> {
  if (!/^\d+$/.test(telegramUserId)) throw new Error("INVALID_PLATFORM_ADMIN_TELEGRAM_ID");
  const safeTtl = Number.isSafeInteger(ttlSeconds) && ttlSeconds > 0 ? Math.min(ttlSeconds, 3_600) : 1_800;
  const id = crypto.randomUUID();
  const token = makeToken();
  const expiresAt = new Date(now.getTime() + safeTtl * 1_000).toISOString();
  await db.prepare(`INSERT INTO platform_admin_sessions (id, telegram_user_id, display_name, token_hash, expires_at, revoked_at, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`).bind(id, telegramUserId, displayName.slice(0, 160), await tokenHash(token), expiresAt, now.toISOString(), now.toISOString()).run();
  return { sessionId: id, telegramUserId, displayName: displayName.slice(0, 160), expiresAt, token };
}

export async function readPlatformAdminSession(
  db: D1Like,
  token: string | undefined,
  configuredIds: string,
  now = new Date(),
): Promise<PlatformAdminIdentity | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const allowed = normalizedAllowlist(configuredIds);
  if (allowed.size === 0) return null;
  const row = await db.prepare(`SELECT id, telegram_user_id, display_name, expires_at FROM platform_admin_sessions
    WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? LIMIT 1`).bind(await tokenHash(token), now.toISOString()).first<SessionRow>();
  if (!row || !allowed.has(row.telegram_user_id)) return null;
  await db.prepare("UPDATE platform_admin_sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL").bind(now.toISOString(), row.id).run();
  return { sessionId: row.id, telegramUserId: row.telegram_user_id, displayName: row.display_name, expiresAt: row.expires_at };
}

export async function revokePlatformAdminSession(db: D1Like, sessionId: string, now = new Date()): Promise<void> {
  await db.prepare("UPDATE platform_admin_sessions SET revoked_at = ?, last_seen_at = ? WHERE id = ? AND revoked_at IS NULL").bind(now.toISOString(), now.toISOString(), sessionId).run();
}

export function isPlatformAdminTelegramId(telegramUserId: string, configuredIds: string): boolean {
  return normalizedAllowlist(configuredIds).has(telegramUserId);
}
