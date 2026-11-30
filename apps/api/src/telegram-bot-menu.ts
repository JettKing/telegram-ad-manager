export const TELEGRAM_BOT_COMMANDS = [
  { command: "start", description: "开始使用 TG Ad Manager" },
  { command: "app", description: "打开广告管理 Mini App" },
  { command: "help", description: "查看功能帮助" },
  { command: "channels", description: "查看工作空间频道" },
  { command: "orders", description: "查看最近广告订单" },
  { command: "media", description: "查看最近广告素材" },
  { command: "plan", description: "查看订阅方案与权益" },
  { command: "account", description: "查看账号与工作空间" },
] as const;

function normalizedWebAppOrigin(origin: string): string {
  const url = new URL(origin.trim());
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("invalid web app origin");
  return url.origin;
}

export async function registerTelegramBotCommands(
  token: string,
  fetcher: typeof fetch = fetch,
  apiBase = "https://api.telegram.org",
): Promise<void> {
  const normalizedToken = token.trim();
  let endpoint: URL;
  try {
    if (!normalizedToken) throw new Error("missing token");
    const base = new URL(apiBase);
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) throw new Error("invalid API base");
    endpoint = new URL(`/bot${normalizedToken}/setMyCommands`, base);
  } catch {
    throw new Error("TELEGRAM_COMMAND_MENU_CONFIGURATION_INVALID");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS, scope: { type: "all_private_chats" } }),
      signal: controller.signal,
    });
    let payload: { ok?: boolean };
    try { payload = await response.json() as { ok?: boolean }; }
    catch { throw new Error("TELEGRAM_COMMAND_MENU_RESPONSE_INVALID"); }
    if (!response.ok || payload.ok !== true) throw new Error("TELEGRAM_COMMAND_MENU_REGISTRATION_FAILED");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("TELEGRAM_COMMAND_MENU_")) throw error;
    throw new Error(error instanceof Error && error.name === "AbortError" ? "TELEGRAM_COMMAND_MENU_TIMEOUT" : "TELEGRAM_COMMAND_MENU_REQUEST_FAILED");
  } finally {
    clearTimeout(timeout);
  }
}

export async function registerTelegramBotMenuButton(
  token: string,
  webAppOrigin: string,
  fetcher: typeof fetch = fetch,
  apiBase = "https://api.telegram.org",
): Promise<void> {
  const normalizedToken = token.trim();
  let endpoint: URL;
  let origin: string;
  try {
    if (!normalizedToken) throw new Error("missing token");
    const base = new URL(apiBase);
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) throw new Error("invalid API base");
    origin = normalizedWebAppOrigin(webAppOrigin);
    endpoint = new URL(`/bot${normalizedToken}/setChatMenuButton`, base);
  } catch {
    throw new Error("TELEGRAM_MENU_BUTTON_CONFIGURATION_INVALID");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ menu_button: { type: "web_app", text: "Open", web_app: { url: origin } } }),
      signal: controller.signal,
    });
    let payload: { ok?: boolean };
    try { payload = await response.json() as { ok?: boolean }; }
    catch { throw new Error("TELEGRAM_MENU_BUTTON_RESPONSE_INVALID"); }
    if (!response.ok || payload.ok !== true) throw new Error("TELEGRAM_MENU_BUTTON_REGISTRATION_FAILED");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("TELEGRAM_MENU_BUTTON_")) throw error;
    throw new Error(error instanceof Error && error.name === "AbortError" ? "TELEGRAM_MENU_BUTTON_TIMEOUT" : "TELEGRAM_MENU_BUTTON_REQUEST_FAILED");
  } finally {
    clearTimeout(timeout);
  }
}
