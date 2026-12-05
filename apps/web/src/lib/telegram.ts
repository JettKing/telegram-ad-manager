export type TelegramWebApp = {
  initData?: string;
  initDataUnsafe?: { user?: { id: number; first_name?: string; last_name?: string; username?: string } };
  viewportHeight?: number;
  viewportStableHeight?: number;
  safeAreaInset?: { top?: number; right?: number; bottom?: number; left?: number };
  contentSafeAreaInset?: { top?: number; right?: number; bottom?: number; left?: number };
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  onEvent?: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
  HapticFeedback?: { impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void };
};

declare global {
  interface Window { Telegram?: { WebApp?: TelegramWebApp } }
}

export function getTelegramWebApp(): TelegramWebApp | undefined {
  return typeof window === "undefined" ? undefined : window.Telegram?.WebApp;
}

export function getTelegramInitData(): string {
  return window.Telegram?.WebApp?.initData?.trim() ?? "";
}

export function triggerTelegramTap() {
  window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
}

export function initializeTelegramWebApp(): { available: boolean; initData: string } {
  const webApp = window.Telegram?.WebApp;
  webApp?.ready?.();
  webApp?.expand?.();
  if (webApp && typeof document !== "undefined") {
    const syncViewport = () => {
      const root = document.documentElement;
      const height = webApp.viewportStableHeight || webApp.viewportHeight;
      if (height) root.style.setProperty("--tg-viewport-height", `${height}px`);
      const insets = webApp.contentSafeAreaInset ?? webApp.safeAreaInset;
      if (insets) {
        for (const side of ["top", "right", "bottom", "left"] as const) root.style.setProperty(`--tg-safe-${side}`, `${insets[side] ?? 0}px`);
      }
    };
    syncViewport();
    webApp.onEvent?.("viewportChanged", syncViewport);
    webApp.onEvent?.("safeAreaChanged", syncViewport);
    webApp.onEvent?.("contentSafeAreaChanged", syncViewport);
  }
  return { available: Boolean(webApp), initData: webApp?.initData ?? "" };
}
