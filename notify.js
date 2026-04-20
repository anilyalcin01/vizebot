import TelegramBot from 'node-telegram-bot-api';
import 'dotenv/config';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;

// Polling YOK — UçUç zaten polling modunda aynı token'la çalışıyor, çakışır.
// Sadece sendMessage için kullanıyoruz.
let bot = null;
if (TOKEN) {
  bot = new TelegramBot(TOKEN, { polling: false });
}

export const telegramReady = !!bot;

export async function sendToTelegram(chatId, text, opts = {}) {
  if (!bot) {
    console.warn('[notify] TELEGRAM_BOT_TOKEN yok — mesaj gönderilemedi:', { chatId, text });
    return { success: false, error: 'no_token' };
  }
  try {
    const msg = await bot.sendMessage(chatId, text, {
      parse_mode: opts.parse_mode || undefined,
      disable_web_page_preview: opts.disable_web_page_preview ?? false,
      ...opts,
    });
    return { success: true, message_id: msg.message_id };
  } catch (err) {
    console.error('[notify] send failed:', chatId, err.message);
    return { success: false, error: err.message };
  }
}
