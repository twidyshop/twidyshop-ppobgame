const axios = require('axios');

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const API = TOKEN ? 'https://api.telegram.org/bot' + TOKEN : '';
const SITE = 'https://twidyshop.my.id';
let offset = 0;
let polling = false;

const categories = [
  ['🎮 Game', '/game'],
  ['📱 Pulsa & Paket Data', '/pulsa'],
  ['💳 E-Wallet', '/ewallet'],
  ['⚡ Token PLN', '/pln'],
  ['✈️ Hotel & Pesawat', '/hotel'],
  ['🎬 NontonDrama gratis', '/nontondrama'],
  ['📚 BacaKomik gratis', '/bacakomik']
];

async function call(method, payload = {}) {
  const response = await axios.post(API + '/' + method, payload, { timeout: 35000 });
  if (!response.data?.ok) throw new Error(response.data?.description || 'Telegram API error');
  return response.data.result;
}

function menuKeyboard() {
  return {
    inline_keyboard: [
      ...categories.map(([label, path]) => [{ text: label, url: SITE + path }]),
      [{ text: '🌐 Buka TwidyShop', url: SITE }]
    ]
  };
}

async function showMenu(chatId, editMessageId) {
  const payload = {
    chat_id: chatId,
    text: '✨ <b>Selamat datang di TwidyShop!</b>\n\nPilih layanan yang ingin dibuka. Harga dan proses transaksi mengikuti katalog resmi di website TwidyShop.\n\n🎬 Nonton drama pendek dan 📚 baca komik gratis tanpa iklan.',
    parse_mode: 'HTML',
    reply_markup: menuKeyboard()
  };
  if (editMessageId) payload.message_id = editMessageId;
  return call(editMessageId ? 'editMessageText' : 'sendMessage', payload);
}

async function handle(update) {
  const message = update.message;
  const callback = update.callback_query;
  if (callback) {
    await call('answerCallbackQuery', { callback_query_id: callback.id });
    return;
  }
  if (!message?.chat?.id) return;
  const text = String(message.text || '').trim().toLowerCase();
  if (text === '/start' || text === '/menu' || text === 'menu') {
    await showMenu(message.chat.id);
    return;
  }
  if (text === '/help' || text === 'bantuan') {
    await call('sendMessage', {
      chat_id: message.chat.id,
      text: 'Gunakan /start untuk menampilkan menu layanan TwidyShop. Untuk pembelian, pilih kategori lalu lanjutkan transaksi di website resmi. Jika butuh bantuan pesanan, hubungi admin melalui kontak yang tercantum di website.',
      reply_markup: { inline_keyboard: [[{ text: '🌐 Buka TwidyShop', url: SITE }]] }
    });
    return;
  }
  await call('sendMessage', {
    chat_id: message.chat.id,
    text: 'Ketik /start untuk membuka menu layanan TwidyShop.',
    reply_markup: { inline_keyboard: [[{ text: 'Buka Menu', callback_data: 'menu' }]] }
  });
}

async function poll() {
  if (polling || !TOKEN) return;
  polling = true;
  try {
    const updates = await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
    for (const update of updates) {
      offset = Math.max(offset, update.update_id + 1);
      try {
        if (update.callback_query?.data === 'menu') {
          await call('answerCallbackQuery', { callback_query_id: update.callback_query.id });
          await showMenu(update.callback_query.message.chat.id);
        } else {
          await handle(update);
        }
      } catch (error) {
        console.error('[Telegram Bot] Update gagal:', error.response?.data?.description || error.message);
      }
    }
  } catch (error) {
    console.error('[Telegram Bot] Polling gagal:', error.response?.data?.description || error.message);
    await new Promise(resolve => setTimeout(resolve, 5000));
  } finally {
    polling = false;
    if (TOKEN) setImmediate(poll);
  }
}

if (TOKEN) {
  console.log('[Telegram Bot] Token ditemukan; memulai long polling.');
  poll();
} else {
  console.log('[Telegram Bot] TELEGRAM_BOT_TOKEN belum diatur; bot tidak dijalankan.');
}

module.exports = { enabled: Boolean(TOKEN) };
