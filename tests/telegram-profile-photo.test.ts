import { afterEach, describe, expect, it } from "vitest";
import { getTelegramProfilePhotoUrl } from "../apps/web/src/telegram";

function setTelegramUser(user: { id: number; photo_url?: string } | undefined) {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: user ? { Telegram: { WebApp: { initData: "", initDataUnsafe: { user } } } } : {},
  });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
});

describe("Telegram profile photo", () => {
  it("returns the photo only when Telegram's user ID matches the authenticated user", () => {
    setTelegramUser({ id: 12345, photo_url: "https://t.me/i/userpic/12345.jpg" });
    expect(getTelegramProfilePhotoUrl("12345")).toBe("https://t.me/i/userpic/12345.jpg");
    expect(getTelegramProfilePhotoUrl("67890")).toBeUndefined();
  });

  it("ignores absent or non-HTTPS profile photo URLs", () => {
    setTelegramUser({ id: 12345 });
    expect(getTelegramProfilePhotoUrl("12345")).toBeUndefined();
    setTelegramUser({ id: 12345, photo_url: "http://example.com/avatar.jpg" });
    expect(getTelegramProfilePhotoUrl("12345")).toBeUndefined();
    setTelegramUser({ id: 12345, photo_url: "not a URL" });
    expect(getTelegramProfilePhotoUrl("12345")).toBeUndefined();
  });
});
