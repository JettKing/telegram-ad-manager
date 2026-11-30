import { registerTelegramBotCommands } from "../apps/api/src/telegram-bot-menu.js";

async function main(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    console.error("TELEGRAM_BOT_TOKEN is not configured for Bot command registration.");
    process.exit(1);
  }

  try {
    await registerTelegramBotCommands(token);
    console.log("Telegram Bot private-chat command menu registered.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "TELEGRAM_COMMAND_MENU_REQUEST_FAILED");
    process.exit(1);
  }
}

void main();
