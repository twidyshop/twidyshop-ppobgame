const axios = require('axios');

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const API = TOKEN ? 'https://api.telegram.org/bot' + TOKEN : '';
const SITE = 'https://twidyshop.my.id';
let offset = 0;
let polling = false;
const pendingSearch = new Map();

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


async function loadCategoryProducts(category) {
  const response = await axios.get(SITE + '/api/products', { timeout: 20000 });
  const products = Array.isArray(response.data?.data) ? response.data.data : [];
  const keys = categoryBrands[category];
  return products.filter(p => {
    const brand = String(p.brand || '').toLowerCase();
    const name = String(p.product_name || p.name || '').toLowerCase();
    if (category === 'pln') return /pln|token listrik/.test(brand + ' ' + name) && p.is_available !== false;
    return keys.some(k => brand.includes(k) || (category === 'game' && name.includes(k))) &&
      p.is_available !== false && p.buyer_product_status !== false && p.seller_product_status !== false;
  }).sort((a,b) => String(a.brand || '').localeCompare(String(b.brand || ''), 'id') || Number(a.price || 0) - Number(b.price || 0));
}

function getBrandList(products) {
  return [...new Set(products.map(p => String(p.brand || 'Produk').trim()).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b, 'id'));
}

async function showBrandMenu(chatId, category, editMessageId = null) {
  const labels = { game: '🎮 GAME', pulsa: '📱 PULSA & PAKET DATA', emoney: '💳 E-WALLET', pln: '⚡ TOKEN PLN' };
  try {
    const matches = await loadCategoryProducts(category);
    const brands = getBrandList(matches);
    const keyboard = [];
    for (let i = 0; i < brands.length; i += 2) {
      keyboard.push(brands.slice(i, i + 2).map(brand => ({
        text: brand,
        callback_data: 'brand:' + category + ':' + (i + (brand === brands[i] ? 0 : 1))
      })));
    }
    keyboard.push([{ text: '🔎 Cari produk', callback_data: 'search:' + category }]);
    keyboard.push([{ text: '↩️ Kembali ke Menu', callback_data: 'menu' }]);
    const payload = {
      chat_id: chatId,
      text: '✨ <b>TWIDYSHOP</b>\n<b>' + labels[category] + '</b>\n\nPilih provider atau game yang ingin dilihat:\n\n🏷️ <b>' + brands.length + ' subkategori</b> · 📦 <b>' + matches.length + ' produk tersedia</b>',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboard }
    };
    if (editMessageId) payload.message_id = editMessageId;
    await call(editMessageId ? 'editMessageText' : 'sendMessage', payload);
  } catch (error) {
    console.error('[Telegram Bot] Gagal memuat subkategori:', error.message);
    await call('sendMessage', { chat_id: chatId, text: 'Katalog sedang tidak dapat dimuat. Silakan coba lagi.', reply_markup: { inline_keyboard: [[{ text: '↩️ Menu Utama', callback_data: 'menu' }]] } });
  }
}

async function showCatalog(chatId, category, page = 0, editMessageId = null, brandIndex = -1) {
  const labels = { game: '🎮 GAME', pulsa: '📱 PULSA & PAKET DATA', emoney: '💳 E-WALLET', pln: '⚡ TOKEN PLN' };
  if (!categoryBrands[category]) return;
  try {
    const allMatches = await loadCategoryProducts(category);
    const brands = getBrandList(allMatches);
    const selectedBrand = brandIndex >= 0 ? brands[brandIndex] : '';
    const matches = selectedBrand ? allMatches.filter(p => String(p.brand || 'Produk').trim() === selectedBrand) : allMatches;
    const pageSize = 12;
    const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
    const currentPage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
    const pageItems = matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
    const heading = selectedBrand ? escapeHtml(selectedBrand.toUpperCase()) : labels[category];
    const lines = ['✨ <b>TWIDYSHOP</b>', '<b>' + heading + '</b>', '<i>Katalog produk dan harga terbaru</i>', ''];
    for (const p of pageItems) {
      const name = escapeHtml(String(p.product_name || p.name || 'Produk'));
      lines.push('• ' + name + '  <b>' + formatRupiah(p.price) + '</b>');
    }
    if (!matches.length) lines.push('Produk sedang belum tersedia.\nSilakan cek kembali di website.');
    lines.push('');
    lines.push('📦 <b>' + matches.length + ' produk tersedia</b>');
    if (totalPages > 1) lines.push('Halaman <b>' + (currentPage + 1) + '/' + totalPages + '</b>');
    lines.push('');
    lines.push('<i>Harga dapat berubah mengikuti pricelist resmi.</i>');
    lines.push('Pilih tombol di bawah untuk melanjutkan pemesanan.');

    const keyboard = [];
    if (totalPages > 1) {
      const nav = [];
      if (currentPage > 0) nav.push({ text: '⬅️ Sebelumnya', callback_data: 'page:' + category + ':' + brandIndex + ':' + (currentPage - 1) });
      if (currentPage < totalPages - 1) nav.push({ text: 'Berikutnya ➡️', callback_data: 'page:' + category + ':' + brandIndex + ':' + (currentPage + 1) });
      keyboard.push(nav);
    }
    keyboard.push([{ text: '🔎 Cari produk', callback_data: 'search:' + category }]);
    keyboard.push([{ text: '↩️ Pilih ' + (category === 'game' ? 'Game' : category === 'pulsa' ? 'Operator' : category === 'emoney' ? 'E-Wallet' : 'Kategori') + ' Lain', callback_data: 'brands:' + category }]);
    keyboard.push([{ text: '🛍️ LANJUT BELI DI TWIDYSHOP', url: SITE }]);
    keyboard.push([{ text: '↩️ Kembali ke Menu', callback_data: 'menu' }]);

    const payload = { chat_id: chatId, text: lines.join('\n'), parse_mode: 'HTML', reply_markup: { inline_keyboard: keyboard } };
    if (editMessageId) payload.message_id = editMessageId;
    await call(editMessageId ? 'editMessageText' : 'sendMessage', payload);
  } catch (error) {
    console.error('[Telegram Bot] Gagal memuat katalog:', error.message);
    await call('sendMessage', { chat_id: chatId, text: '⚠️ <b>Katalog belum dapat dimuat.</b>\nSilakan coba lagi atau buka website TwidyShop.', parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🌐 Buka TwidyShop', url: SITE }], [{ text: '↩️ Menu Utama', callback_data: 'menu' }]] } });
  }
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
}
function formatRupiah(value) {
  const n = Number(value);
  return Number.isFinite(n) ? 'Rp' + Math.round(n).toLocaleString('id-ID') : 'Cek harga';
}

async function searchProducts(chatId, category, query, editMessageId = null) {
  try {
    const products = await loadCategoryProducts(category);
    const q = String(query || '').trim().toLowerCase();
    const results = products.filter(p => [
      p.product_name, p.name, p.brand, p.buyer_sku_code, p.product_code
    ].some(value => String(value || '').toLowerCase().includes(q))).slice(0, 12);
    const lines = ['🔎 <b>HASIL PENCARIAN TWIDYSHOP</b>', 'Kata kunci: <b>' + escapeHtml(query) + '</b>', ''];
    if (!results.length) lines.push('Produk tidak ditemukan. Coba kata kunci lain.');
    for (const p of results) {
      lines.push('• ' + escapeHtml(String(p.product_name || p.name || 'Produk')) + ' — <b>' + formatRupiah(p.price) + '</b>');
    }
    lines.push('');
    lines.push('<i>' + results.length + (results.length === 12 ? ' hasil pertama ditampilkan.' : ' produk ditemukan.') + '</i>');
    const payload = {
      chat_id: chatId,
      text: lines.join('\\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [
        [{ text: '🔎 Cari lagi', callback_data: 'search:' + category }],
        [{ text: '🛍️ LANJUT BELI DI TWIDYSHOP', url: SITE }],
        [{ text: '↩️ Kembali ke subkategori', callback_data: 'brands:' + category }],
        [{ text: '↩️ Menu Utama', callback_data: 'menu' }]
      ] }
    };
    if (editMessageId) payload.message_id = editMessageId;
    await call(editMessageId ? 'editMessageText' : 'sendMessage', payload);
  } catch (error) {
    console.error('[Telegram Bot] Pencarian gagal:', error.message);
    await call('sendMessage', { chat_id: chatId, text: 'Pencarian sedang tidak tersedia. Silakan coba lagi.' });
  }
}

async function handle(update) {
  const message = update.message;
  const callback = update.callback_query;
  if (callback) {
    await call('answerCallbackQuery', { callback_query_id: callback.id });
    const data = String(callback.data || '');
    if (data.startsWith('cat:')) await showBrandMenu(callback.message.chat.id, data.slice(4), callback.message.message_id);
    else if (data.startsWith('brands:')) await showBrandMenu(callback.message.chat.id, data.slice(7), callback.message.message_id);
    else if (data.startsWith('search:')) {
      const category = data.slice(7);
      if (categoryBrands[category]) {
        pendingSearch.set(callback.message.chat.id, category);
        await call('sendMessage', { chat_id: callback.message.chat.id, text: '🔎 Ketik nama produk, game, provider, atau nominal yang ingin dicari. Contoh: Mobile Legends 86, Telkomsel 10.000, atau DANA 50.000.' });
      }
    } else if (data.startsWith('brand:')) {
      const [, category, index] = data.split(':');
      await showCatalog(callback.message.chat.id, category, 0, callback.message.message_id, Number(index));
    } else if (data.startsWith('page:')) {
      const [, category, brandIndex, page] = data.split(':');
      await showCatalog(callback.message.chat.id, category, Number(page), callback.message.message_id, Number(brandIndex));
    } else if (data === 'menu') await showMenu(callback.message.chat.id, callback.message.message_id);
    return;
  }
  if (!message?.chat?.id) return;
  const rawText = String(message.text || '').trim();
  const pendingCategory = pendingSearch.get(message.chat.id);
  if (pendingCategory && rawText && !rawText.startsWith('/')) {
    pendingSearch.delete(message.chat.id);
    await searchProducts(message.chat.id, pendingCategory, rawText);
    return;
  }
  const text = rawText.toLowerCase();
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
