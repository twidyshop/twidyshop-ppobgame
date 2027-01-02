const axios = require('axios');

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const API = TOKEN ? 'https://api.telegram.org/bot' + TOKEN : '';
const SITE = 'https://twidyshop.my.id';
let offset = 0;
let polling = false;
const pendingSearch = new Map();
const pendingPurchase = new Map();
const productSelections = new Map();
const digitalCategorySelections = new Map();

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
      [{ text: '📚 Ebook, Ecourse, Template & Aplikasi', callback_data: 'digital' }],
      [{ text: '🎬 NontonDrama gratis', url: SITE }, { text: '📚 BacaKomik gratis', url: SITE }],
      [{ text: '🌐 Buka TwidyShop', url: SITE }]
    ]
  };
}

async function showMenu(chatId, editMessageId) {
  const payload = {
    chat_id: chatId,
    text: '✨ <b>Selamat datang di TwidyShop!</b>\n\nPilih layanan, cari produk, lalu lakukan top-up dan pembayaran QRIS langsung melalui Telegram.\n\n🎬 Nonton drama pendek dan 📚 baca komik gratis tanpa iklan.',
    parse_mode: 'HTML',
    reply_markup: menuKeyboard()
  };
  if (editMessageId) payload.message_id = editMessageId;
  return call(editMessageId ? 'editMessageText' : 'sendMessage', payload);
}



async function loadDigitalProducts() {
  const response = await axios.get(SITE + '/api/digital-products', { timeout: 20000 });
  return Array.isArray(response.data?.data) ? response.data.data.filter(p =>
    p && p.id && String(p.name || '').trim() && Number.isFinite(Number(p.price)) && Number(p.price) > 0
  ) : [];
}
function makeDigitalCategoryKey(category) {
  const key = 'd' + Math.random().toString(36).slice(2, 9);
  digitalCategorySelections.set(key, category);
  return key;
}
async function showDigitalCategoryMenu(chatId, editMessageId = null) {
  try {
    const products = await loadDigitalProducts();
    const categories = [...new Set(products.map(p => String(p.category || 'Lainnya').trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'id'));
    const keyboard = [];
    for (let i=0; i<categories.length; i+=2) keyboard.push(categories.slice(i,i+2).map(category => ({text:category.toUpperCase(),callback_data:'dcat:'+makeDigitalCategoryKey(category)})));
    keyboard.push([{text:'🔎 Cari produk digital',callback_data:'dsearch:all'}],[{text:'↩️ Kembali ke Menu',callback_data:'menu'}]);
    const payload={chat_id:chatId,text:'📚 <b>PRODUK DIGITAL TWIDYSHOP</b>\n\nPilih kategori ebook, ecourse, atau produk digital lainnya.\n\n📦 <b>'+products.length+' produk tersedia</b>',parse_mode:'HTML',reply_markup:{inline_keyboard:keyboard}};
    if(editMessageId)payload.message_id=editMessageId;
    await call(editMessageId?'editMessageText':'sendMessage',payload);
  } catch(error) {
    console.error('[Telegram Bot] Gagal memuat produk digital:',error.message);
    await call('sendMessage',{chat_id:chatId,text:'Katalog produk digital belum dapat dimuat. Silakan coba lagi.'});
  }
}
async function showDigitalCatalog(chatId,category,page=0,editMessageId=null,categoryKey='') {
  try {
    const all=await loadDigitalProducts();
    const matches=all.filter(p=>String(p.category||'Lainnya').trim()===category);
    const size=10,total=Math.max(1,Math.ceil(matches.length/size)),current=Math.max(0,Math.min(Number(page)||0,total-1));
    const items=matches.slice(current*size,(current+1)*size);
    const lines=['📚 <b>TWIDYSHOP · '+escapeHtml(category.toUpperCase())+'</b>','<i>Produk digital dan harga terbaru</i>',''];
    const buttons=[];
    for(const p of items){
      lines.push('• <b>'+escapeHtml(p.name)+'</b> — '+formatRupiah(p.price));
      if(p.description)lines.push('  '+escapeHtml(String(p.description).slice(0,130)));
      const key='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      productSelections.set(key,{product:p,category:'digital',isDigital:true});
      buttons.push([{text:'🛒 '+String(p.name).slice(0,32)+' • '+formatRupiah(p.price),callback_data:'buy:'+key}]);
    }
    if(!matches.length)lines.push('Belum ada produk pada kategori ini.');
    lines.push('','📦 <b>'+matches.length+' produk tersedia</b>');
    if(total>1)lines.push('Halaman <b>'+(current+1)+'/'+total+'</b>');
    const key=categoryKey||makeDigitalCategoryKey(category),keyboard=[];
    if(total>1){const nav=[];if(current>0)nav.push({text:'⬅️ Sebelumnya',callback_data:'dpage:'+key+':'+(current-1)});if(current<total-1)nav.push({text:'Berikutnya ➡️',callback_data:'dpage:'+key+':'+(current+1)});keyboard.push(nav);}
    keyboard.push(...buttons,[{text:'🔎 Cari dalam kategori ini',callback_data:'dsearch:'+key}],[{text:'↩️ Kategori Digital',callback_data:'digital'}],[{text:'🌐 Buka TwidyShop',url:SITE}]);
    const payload={chat_id:chatId,text:lines.join('\n'),parse_mode:'HTML',reply_markup:{inline_keyboard:keyboard}};
    if(editMessageId)payload.message_id=editMessageId;
    await call(editMessageId?'editMessageText':'sendMessage',payload);
  }catch(error){console.error('[Telegram Bot] Gagal memuat katalog digital:',error.message);await call('sendMessage',{chat_id:chatId,text:'Katalog digital belum dapat dimuat. Silakan coba lagi.'});}
}
async function searchDigitalProducts(chatId,query,category='') {
  try{
    const products=await loadDigitalProducts(),q=String(query||'').trim().toLowerCase();
    const results=products.filter(p=>(!category||String(p.category||'Lainnya').trim()===category)&&[p.name,p.category,p.description].some(v=>String(v||'').toLowerCase().includes(q))).slice(0,12);
    const lines=['🔎 <b>HASIL PENCARIAN PRODUK DIGITAL</b>','Kata kunci: <b>'+escapeHtml(query)+'</b>',''],buttons=[];
    for(const p of results){lines.push('• <b>'+escapeHtml(p.name)+'</b> — '+formatRupiah(p.price));const key='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);productSelections.set(key,{product:p,category:'digital',isDigital:true});buttons.push([{text:'🛒 '+String(p.name).slice(0,32)+' • '+formatRupiah(p.price),callback_data:'buy:'+key}]);}
    if(!results.length)lines.push('Produk tidak ditemukan. Coba kata kunci lain.');
    const again=category?'dsearch:'+makeDigitalCategoryKey(category):'dsearch:all';
    await call('sendMessage',{chat_id:chatId,text:lines.join('\n'),parse_mode:'HTML',reply_markup:{inline_keyboard:[...buttons,[{text:'🔎 Cari lagi',callback_data:again}],[{text:'↩️ Kategori Digital',callback_data:'digital'}]]}});
  }catch(error){console.error('[Telegram Bot] Pencarian digital gagal:',error.message);await call('sendMessage',{chat_id:chatId,text:'Pencarian produk digital belum tersedia. Coba lagi.'});}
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
    const productButtons = [];
    for (const p of pageItems) {
      const name = escapeHtml(String(p.product_name || p.name || 'Produk'));
      lines.push('• ' + name + '  <b>' + formatRupiah(p.price) + '</b>');
      const key = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      productSelections.set(key, { product: p, category });
      productButtons.push([{ text: '🛒 ' + String(p.product_name || p.name || 'Produk').slice(0, 34) + ' • ' + formatRupiah(p.price), callback_data: 'buy:' + key }]);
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
    keyboard.push(...productButtons);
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
    const productButtons = [];
    for (const p of results) {
      lines.push('• ' + escapeHtml(String(p.product_name || p.name || 'Produk')) + ' — <b>' + formatRupiah(p.price) + '</b>');
      const key = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      productSelections.set(key, { product: p, category });
      productButtons.push([{ text: '🛒 ' + String(p.product_name || p.name || 'Produk').slice(0, 34) + ' • ' + formatRupiah(p.price), callback_data: 'buy:' + key }]);
    }
    lines.push('');
    lines.push('<i>' + results.length + (results.length === 12 ? ' hasil pertama ditampilkan.' : ' produk ditemukan.') + '</i>');
    const payload = {
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [
        ...productButtons,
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
    if (data === 'digital') await showDigitalCategoryMenu(callback.message.chat.id, callback.message.message_id);
    else if (data.startsWith('dcat:')) { const key=data.slice(5),category=digitalCategorySelections.get(key); if(category)await showDigitalCatalog(callback.message.chat.id,category,0,callback.message.message_id,key);else await showDigitalCategoryMenu(callback.message.chat.id,callback.message.message_id); }
    else if (data.startsWith('dpage:')) { const [,key,page]=data.split(':'),category=digitalCategorySelections.get(key); if(category)await showDigitalCatalog(callback.message.chat.id,category,Number(page),callback.message.message_id,key);else await showDigitalCategoryMenu(callback.message.chat.id,callback.message.message_id); }
    else if (data.startsWith('dsearch:')) { const key=data.slice(8),category=key==='all'?'':digitalCategorySelections.get(key)||'';pendingSearch.set(callback.message.chat.id,'digital|'+category);await call('sendMessage',{chat_id:callback.message.chat.id,text:'🔎 Ketik nama ebook, ecourse, atau produk digital yang ingin dicari.'}); }
    else if (data.startsWith('cat:')) await showBrandMenu(callback.message.chat.id, data.slice(4), callback.message.message_id);
    else if (data.startsWith('brands:')) await showBrandMenu(callback.message.chat.id, data.slice(7), callback.message.message_id);
    else if (data.startsWith('search:')) {
      const category = data.slice(7);
      if (categoryBrands[category]) {
        pendingSearch.set(callback.message.chat.id, category);
        await call('sendMessage', { chat_id: callback.message.chat.id, text: '🔎 Ketik nama produk, game, provider, atau nominal yang ingin dicari. Contoh: Mobile Legends 86, Telkomsel 10.000, atau DANA 50.000.' });
      }
    } else if (data.startsWith('buy:')) {
      const selection = productSelections.get(data.slice(4));
      if (!selection) {
        await call('sendMessage', { chat_id: callback.message.chat.id, text: 'Pilihan produk sudah kedaluwarsa. Silakan buka katalog lagi.' });
      } else {
        if (selection.isDigital) {
          pendingPurchase.set(callback.message.chat.id,{stage:'digital_email',product:selection.product,category:'digital',isDigital:true});
          await call('sendMessage',{chat_id:callback.message.chat.id,text:'🛒 <b>'+escapeHtml(selection.product.name)+'</b>\nHarga: <b>'+formatRupiah(selection.product.price)+'</b>\n\nKirim alamat email aktif untuk menerima link produk setelah pembayaran terkonfirmasi.',parse_mode:'HTML'});
        } else {
          pendingPurchase.set(callback.message.chat.id, { stage: 'target', product: selection.product, category: selection.category });
          await call('sendMessage', { chat_id: callback.message.chat.id, text: '🛒 <b>' + escapeHtml(selection.product.product_name || selection.product.name || 'Produk') + '</b>\nHarga saat ini: <b>' + formatRupiah(selection.product.price) + '</b>\n\nKirim nomor tujuan atau User ID game. Untuk game dengan Server ID, kirim ID dan Server ID sekaligus dipisahkan tanda titik (contoh: 12345678.1234).', parse_mode: 'HTML' });
        }
      }
    } else if (data.startsWith('status:')) {
      const orderId = data.slice(7);
      try {
        const response = await axios.get(SITE + '/api/transactions', { params: { orderId }, timeout: 20000 });
        const trx = Array.isArray(response.data) ? response.data[0] : null;
        if (!trx) throw new Error('Transaksi tidak ditemukan');
        const status = String(trx.status || 'DIPROSES').toUpperCase();
        const payment = String(trx.payment_status || 'pending').toUpperCase();
        const detail = status === 'SUKSES' ? (trx.is_digital ? '\n\n<b>Link produk digital:</b>\n' + escapeHtml(trx.sn || 'Link belum tersedia.') : '\n\n<b>Nomor SN:</b> ' + escapeHtml(trx.sn || '-')) : '';
        await call('sendMessage', { chat_id: callback.message.chat.id, text: '📋 <b>STATUS TRANSAKSI</b>\nOrder: <code>' + escapeHtml(orderId) + '</code>\nPembayaran: <b>' + escapeHtml(payment) + '</b>\nPesanan: <b>' + escapeHtml(status) + '</b>' + detail, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: trx.is_digital && status === 'SUKSES' ? '📥 Lihat Link Produk' : '🔄 Perbarui Status', callback_data: 'status:' + orderId }], [{ text: '↩️ Menu Utama', callback_data: 'menu' }]] } });
      } catch (_) {
        await call('sendMessage', { chat_id: callback.message.chat.id, text: 'Status transaksi belum dapat diambil. Coba lagi sebentar.' });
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
  const purchase = pendingPurchase.get(message.chat.id);
  if (purchase && rawText && !rawText.startsWith('/')) {
    if (purchase.stage === 'digital_email') {
      const email=rawText.trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>160){await call('sendMessage',{chat_id:message.chat.id,text:'Format email belum valid. Kirim alamat email yang benar.'});return;}
      try{
        await call('sendMessage',{chat_id:message.chat.id,text:'⏳ Membuat pembayaran produk digital...'});
        const auth=require('crypto').createHmac('sha256',TOKEN).update('twidyshop-telegram-checkout-v1').digest('hex');
        const response=await axios.post(SITE+'/api/checkout',{targetId:email,email,isDigital:true,cartItems:[{id:purchase.product.id}],telegramChatId:String(message.chat.id)},{headers:{'x-twidy-telegram-auth':auth},timeout:35000});
        pendingPurchase.delete(message.chat.id);
        const data=response.data||{};
        if(data.qrCodeUrl&&data.orderId){
          await axios.post(API+'/sendPhoto',{chat_id:message.chat.id,photo:data.qrCodeUrl,caption:'📚 <b>PEMBAYARAN PRODUK DIGITAL</b>\nProduk: '+escapeHtml(purchase.product.name)+'\nTotal: <b>'+formatRupiah(data.amount)+'</b>\nOrder ID: <code>'+escapeHtml(data.orderId)+'</code>\n\nScan QRIS. Link produk dikirim setelah pembayaran terkonfirmasi.',parse_mode:'HTML',reply_markup:{inline_keyboard:[[{text:'🔄 Cek Pembayaran & Link Produk',callback_data:'status:'+data.orderId}],[{text:'🌐 TwidyShop',url:SITE}]]}},{timeout:25000});
        }else await call('sendMessage',{chat_id:message.chat.id,text:'Pembayaran dibuat, tetapi QRIS langsung tidak tersedia. Selesaikan pembayaran melalui website: '+SITE});
      }catch(error){pendingPurchase.delete(message.chat.id);const detail=error.response?.data?.message||error.response?.data?.error||'Checkout produk digital gagal. Silakan coba lagi.';await call('sendMessage',{chat_id:message.chat.id,text:'⚠️ '+String(detail).slice(0,700)});}
      return;
    }
    if (purchase.stage === 'target') {
      const target = rawText.trim();
      if (target.length < 4 || target.length > 100) {
        await call('sendMessage', { chat_id: message.chat.id, text: 'Nomor tujuan atau User ID tidak valid. Kirim ulang ya.' });
        return;
      }
      const normalizedTarget = target.replace(/\s+/g, '');
      if (purchase.category === 'game' && normalizedTarget.includes('.')) {
        const parts = normalizedTarget.split('.');
        if (parts.length !== 2 || !parts[0] || !parts[1]) {
          await call('sendMessage', { chat_id: message.chat.id, text: 'Format ID game belum benar. Gunakan ID.SERVER (contoh: 12345678.1234).' });
          return;
        }
        purchase.targetId = parts[0];
        purchase.serverId = parts[1];
      } else {
        purchase.targetId = normalizedTarget;
      }
      purchase.stage = 'email';
      await call('sendMessage', { chat_id: message.chat.id, text: 'Sekarang kirim alamat email aktif untuk bukti transaksi.' });
      return;
    }
    if (purchase.stage === 'email') {
      const email = rawText.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        await call('sendMessage', { chat_id: message.chat.id, text: 'Format email belum valid. Kirim alamat email yang benar.' });
        return;
      }
      const p = purchase.product;
      const productCode = String(p.buyer_sku_code || p.product_code || '');
      const supplier = String(p.supplier || 'digiflazz');
      if (!productCode || !['digiflazz', 'haybi'].includes(supplier)) {
        pendingPurchase.delete(message.chat.id);
        await call('sendMessage', { chat_id: message.chat.id, text: 'Produk ini belum mendukung checkout Telegram. Silakan hubungi admin.' });
        return;
      }
      try {
        await call('sendMessage', { chat_id: message.chat.id, text: '⏳ Memproses pesanan dan membuat QRIS...' });
        const auth = require('crypto').createHmac('sha256', TOKEN).update('twidyshop-telegram-checkout-v1').digest('hex');
        const response = await axios.post(SITE + '/api/checkout', {
          targetId: purchase.targetId, serverId: purchase.serverId || '', email, productCode, supplier, telegramChatId: String(message.chat.id)
        }, { headers: { 'x-twidy-telegram-auth': auth }, timeout: 35000 });
        pendingPurchase.delete(message.chat.id);
        const data = response.data || {};
        if (data.qrCodeUrl) {
          await axios.post(API + '/sendPhoto', {
            chat_id: message.chat.id, photo: data.qrCodeUrl,
            caption: '💳 <b>QRIS TWIDYSHOP</b>\\nProduk: ' + escapeHtml(p.product_name || p.name || 'Produk') +
              '\\nTotal: <b>' + formatRupiah(data.amount) + '</b>\\nOrder ID: <code>' + escapeHtml(data.orderId) +
              '</code>\\n\\nScan QRIS untuk membayar. Setelah pembayaran berhasil, top-up diproses otomatis.',
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '🔄 Cek Pembayaran & Top-up', callback_data: 'status:' + data.orderId }], [{ text: '🌐 TwidyShop', url: SITE }]] }
          }, { timeout: 25000 });
        } else {
          await call('sendMessage', { chat_id: message.chat.id, text: 'Pembayaran berhasil dibuat, tetapi QRIS langsung tidak tersedia. Buka website untuk menyelesaikan pembayaran: ' + SITE });
        }
      } catch (error) {
        pendingPurchase.delete(message.chat.id);
        const detail = error.response?.data?.message || error.response?.data?.error || 'Checkout gagal. Silakan coba lagi.';
        await call('sendMessage', { chat_id: message.chat.id, text: '⚠️ ' + String(detail).slice(0, 700) });
      }
      return;
    }
  }
  const pendingCategory = pendingSearch.get(message.chat.id);
  if (pendingCategory && rawText && !rawText.startsWith('/')) {
    pendingSearch.delete(message.chat.id);
    if (String(pendingCategory).startsWith('digital|')) await searchDigitalProducts(message.chat.id, rawText, String(pendingCategory).slice(8));
    else await searchProducts(message.chat.id, pendingCategory, rawText);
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
      text: 'Gunakan /start untuk membuka menu. Pilih layanan atau produk digital. Untuk top-up isi nomor tujuan dan email; untuk produk digital cukup isi email. Scan QRIS, lalu tekan tombol cek status. Link ebook/ecourse dikirim setelah pembayaran terkonfirmasi.',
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
