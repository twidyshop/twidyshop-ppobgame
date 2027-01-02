const axios = require('axios');

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const API = TOKEN ? 'https://api.telegram.org/bot' + TOKEN : '';
const SITE = 'https://twidyshop.my.id';
let offset = 0;
let polling = false;

const categories = [
  ['🎮 Game', 'game'],
  ['📱 Pulsa & Paket Data', 'pulsa'],
  ['💳 E-Wallet', 'emoney'],
  ['⚡ Token PLN', 'pln']
];
const categoryBrands = {
  game: ['mobile legends', 'roblox', 'free fire', 'pubg', 'magic chess', 'where winds meet', 'valorant', 'genshin', 'honkai', 'call of duty', 'ragnarok', 'arena of valor', 'honor of kings', 'lords mobile', 'point blank', 'blood strike', 'fc mobile', 'love and deepspace', 'steam', 'super sus', 'metal slug'],
  pulsa: ['telkomsel', 'indosat', 'axis', 'smartfren', 'tri', 'three', 'xl', 'by.u'],
  emoney: ['gopay', 'go pay', 'ovo', 'dana', 'shopee', 'linkaja', 'sakuku'],
  pln: ['pln']
};

async function call(method, payload = {}) {
  const response = await axios.post(API + '/' + method, payload, { timeout: 35000 });
  if (!response.data?.ok) throw new Error(response.data?.description || 'Telegram API error');
  return response.data.result;
}

function menuKeyboard() {
  return {
    inline_keyboard: [
      ...categories.map(([label, key]) => [{ text: label, callback_data: 'cat:' + key }]),
      [{ text: '🎬 NontonDrama gratis', url: SITE }, { text: '📚 BacaKomik gratis', url: SITE }],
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


async function showCatalog(chatId, category) {
  const labels = { game: '🎮 GAME', pulsa: '📱 PULSA & PAKET DATA', emoney: '💳 E-WALLET', pln: '⚡ TOKEN PLN' };
  if (!categoryBrands[category]) return;
  try {
    const response = await axios.get(SITE + '/api/products', { timeout: 20000 });
    const products = Array.isArray(response.data?.data) ? response.data.data : [];
    const keys = categoryBrands[category];
    const matches = products.filter(p => {
      const brand = String(p.brand || '').toLowerCase();
      const name = String(p.product_name || p.name || '').toLowerCase();
      if (category === 'pln') return /pln|token listrik/.test(brand + ' ' + name) && p.is_available !== false;
      return keys.some(k => brand.includes(k) || (category === 'game' && name.includes(k))) &&
        p.is_available !== false && p.buyer_product_status !== false && p.seller_product_status !== false;
    }).sort((a,b) => Number(a.price || 0) - Number(b.price || 0));

    const grouped = new Map();
    for (const p of matches) {
      const brand = String(p.brand || 'Produk').trim();
      if (!grouped.has(brand)) grouped.set(brand, []);
      if (grouped.get(brand).length < 3) grouped.get(brand).push(p);
    }

    const lines = [
      '✨ <b>TWIDYSHOP</b>',
      '<b>' + labels[category] + '</b>',
      '<i>Pilihan produk dan harga terbaru</i>',
      ''
    ];
    let shown = 0;
    for (const [brand, items] of grouped) {
      const section = ['<b>▰ ' + escapeHtml(brand.toUpperCase()) + '</b>'];
      items.forEach((p, index) => {
        const name = escapeHtml(String(p.product_name || p.name || 'Produk'));
        const price = formatRupiah(p.price);
        const branch = index === items.length - 1 ? '└' : '├';
        section.push(branch + ' ' + name);
        section.push('   <code>' + price + '</code>');
        shown++;
      });
      section.push('');
      if (lines.join('\n').length + section.join('\n').length > 3300) break;
      lines.push(...section);
    }

    if (!shown) {
      lines.push('Produk sedang belum tersedia.');
      lines.push('Silakan cek kembali katalog di website.');
    } else {
      lines.push('📦 <b>' + shown + ' pilihan ditampilkan</b>');
    }
    lines.push('');
    lines.push('<i>Harga dapat berubah mengikuti pricelist resmi.</i>');
    lines.push('Pilih tombol di bawah untuk melanjutkan pemesanan.');

    await call('sendMessage', {
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🛍️ LANJUT BELI DI TWIDYSHOP', url: SITE }],
          [{ text: '↩️ Kembali ke Menu', callback_data: 'menu' }]
        ]
      }
    });
  } catch (error) {
    console.error('[Telegram Bot] Gagal memuat katalog:', error.message);
    await call('sendMessage', {
      chat_id: chatId,
      text: '⚠️ <b>Katalog belum dapat dimuat.</b>\nSilakan coba lagi beberapa saat atau buka website TwidyShop.',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '🌐 Buka TwidyShop', url: SITE }], [{ text: '↩️ Menu Utama', callback_data: 'menu' }]] }
    });
  }
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
}
function formatRupiah(value) {
  const n = Number(value);
  return Number.isFinite(n) ? 'Rp' + Math.round(n).toLocaleString('id-ID') : 'Cek harga';
}

async function handle(update) {
  const message = update.message;
  const callback = update.callback_query;
  if (callback) {
    await call('answerCallbackQuery', { callback_query_id: callback.id });
    if (String(callback.data || '').startsWith('cat:')) await showCatalog(callback.message.chat.id, callback.data.slice(4));
    else if (callback.data === 'menu') await showMenu(callback.message.chat.id);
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
        await handle(update);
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
