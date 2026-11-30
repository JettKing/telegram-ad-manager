import { registerTelegramBotCommands, registerTelegramBotMenuButton } from "../apps/api/src/telegram-bot-menu.js";

async function main(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const webAppOrigin = process.env.WEB_APP_ORIGIN?.trim();
  if (!token) {
    console.error("TELEGRAM_BOT_TOKEN is not configured for Bot command registration.");
    process.exit(1);
  }
  if (!webAppOrigin) {
    console.error("WEB_APP_ORIGIN is not configured for Bot menu button registration.");
    process.exit(1);
  }

  try {
    await registerTelegramBotCommands(token);
    await registerTelegramBotMenuButton(token, webAppOrigin);
    console.log("Telegram Bot private-chat command menu and Open menu button registered.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "TELEGRAM_COMMAND_MENU_REQUEST_FAILED");
    process.exit(1);
  }
}

void main();
