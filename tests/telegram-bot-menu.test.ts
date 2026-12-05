import { describe, expect, it, vi } from "vitest";
import { registerTelegramBotCommands, registerTelegramBotMenuButton, TELEGRAM_BOT_COMMANDS } from "../apps/api/src/telegram-bot-menu";

describe("Telegram Bot command menu", () => {
  it("registers exactly the commands implemented by the webhook in all private chats", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: true }), { status: 200 }));
    await registerTelegramBotCommands("123456:secret", fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://api.telegram.org/bot123456:secret/setMyCommands");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ commands: TELEGRAM_BOT_COMMANDS, scope: { type: "all_private_chats" } });
    expect(TELEGRAM_BOT_COMMANDS.map((entry) => entry.command)).toEqual(["start", "help", "channels", "orders", "media", "plan", "account"]);
    expect(TELEGRAM_BOT_COMMANDS.map((entry) => entry.description)).toEqual(["开始使用", "查看功能帮助", "查看工作空间频道", "查看最近广告订单", "查看最近广告素材", "查看订阅方案与权益", "查看账号与工作空间"]);
  });

  it("fails closed for an empty token, HTTP error, and Telegram API rejection", async () => {
    await expect(registerTelegramBotCommands(" ")).rejects.toThrow("TELEGRAM_COMMAND_MENU_CONFIGURATION_INVALID");
    await expect(registerTelegramBotCommands("token", async () => new Response("{}", { status: 503 }))).rejects.toThrow("TELEGRAM_COMMAND_MENU_REGISTRATION_FAILED");
    await expect(registerTelegramBotCommands("token", async () => new Response(JSON.stringify({ ok: false }), { status: 200 }))).rejects.toThrow("TELEGRAM_COMMAND_MENU_REGISTRATION_FAILED");
  });

  it("sets the default private-chat menu button to Open", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: true }), { status: 200 }));
    await registerTelegramBotMenuButton("123456:secret", "https://mini.example.test", fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://api.telegram.org/bot123456:secret/setChatMenuButton");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ menu_button: { type: "web_app", text: "Open", web_app: { url: "https://mini.example.test" } } });
  });
});
