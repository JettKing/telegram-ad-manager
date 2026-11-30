import { describe, expect, it, vi } from "vitest";
import { registerTelegramBotCommands, TELEGRAM_BOT_COMMANDS } from "../apps/api/src/telegram-bot-menu";

describe("Telegram Bot command menu", () => {
  it("registers exactly the commands implemented by the webhook in all private chats", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: true }), { status: 200 }));
    await registerTelegramBotCommands("123456:secret", fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://api.telegram.org/bot123456:secret/setMyCommands");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ commands: TELEGRAM_BOT_COMMANDS, scope: { type: "all_private_chats" } });
    expect(TELEGRAM_BOT_COMMANDS.map((entry) => entry.command)).toEqual(["start", "app", "admin", "help", "channels", "orders", "media", "plan", "account"]);
  });

  it("fails closed for an empty token, HTTP error, and Telegram API rejection", async () => {
    await expect(registerTelegramBotCommands(" ")).rejects.toThrow("TELEGRAM_COMMAND_MENU_CONFIGURATION_INVALID");
    await expect(registerTelegramBotCommands("token", async () => new Response("{}", { status: 503 }))).rejects.toThrow("TELEGRAM_COMMAND_MENU_REGISTRATION_FAILED");
    await expect(registerTelegramBotCommands("token", async () => new Response(JSON.stringify({ ok: false }), { status: 200 }))).rejects.toThrow("TELEGRAM_COMMAND_MENU_REGISTRATION_FAILED");
  });
});
