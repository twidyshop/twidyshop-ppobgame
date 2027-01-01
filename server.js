require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const midtransClient = require('midtrans-client');
const fs = require('fs');
const path = require('path');

const app = express();
// TwidyShop berada di belakang Nginx lokal (127.0.0.1); percayai proxy loopback saja.
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static('public', {
    setHeaders(res, filePath) {
        if (path.basename(filePath) === 'index.html' || path.basename(filePath) === 'sw.js') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
}));

const dbFile = path.join(__dirname, 'transactions.json');
const digitalDbFile = path.join(__dirname, 'digital_products.json');
const popularProductsFile = path.join(__dirname, 'popular_products.json');
const hotelOrdersFile = path.join(__dirname, 'hotel_orders.json');
const checkoutAbuseFile = path.join(__dirname, 'checkout_abuse.json');


const readDB = () => {
    try {
        if (!fs.existsSync(dbFile)) return [];
        return JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    } catch (e) {
        return [];
    }
};

const saveDB = (data) => {
    fs.writeFileSync(dbFile, JSON.stringify(data.slice(-10000), null, 2));
};

const readDigitalDB = () => {
    try {
        if (!fs.existsSync(digitalDbFile)) return [];
        return JSON.parse(fs.readFileSync(digitalDbFile, 'utf8'));
    } catch (e) { return []; }
};

const saveDigitalDB = (data) => {
    fs.writeFileSync(digitalDbFile, JSON.stringify(data, null, 2));
};

// Data hotel disimpan terpisah agar tidak menyentuh database transaksi PPOB.
const readHotelOrders = () => {
    try {
        if (!fs.existsSync(hotelOrdersFile)) return [];
        const data = JSON.parse(fs.readFileSync(hotelOrdersFile, 'utf8'));
        return Array.isArray(data) ? data : [];
    } catch (_) { return []; }
};
const saveHotelOrders = data => fs.writeFileSync(hotelOrdersFile, JSON.stringify(data.slice(-3000), null, 2));
const NUITEE_SEARCH_BASE = 'https://api.liteapi.travel/v3.0';
const NUITEE_BOOK_BASE = 'https://book.liteapi.travel/v3.0';
const nuiteeOfferPolicyCache = new Map();
function getNuiteeConfig() {
    const apiKey = String(process.env.NUITEE_API_KEY || '').trim();
    const environment = String(process.env.NUITEE_ENV || 'sandbox').trim().toLowerCase();
    if (!apiKey || !['sandbox', 'production'].includes(environment)) return null;
    // Hindari salah memasangkan API key sandbox dan production.
    if (environment === 'sandbox' && !apiKey.startsWith('sand_')) return null;
    if (environment === 'production' && !apiKey.startsWith('prod_')) return null;
    return { apiKey, environment, publicKey: environment === 'production' ? 'live' : 'sandbox' };
}
function nuiteeRequestConfig(apiKey, timeout = 20000) {
    return { headers: { 'X-API-Key': apiKey, Accept: 'application/json', 'Content-Type': 'application/json' }, timeout };
}

let nuiteeFacilityNamesCache = null;
let nuiteeFacilityNamesCacheAt = 0;
async function getNuiteeFacilityNames(config) {
    if (nuiteeFacilityNamesCache && Date.now() - nuiteeFacilityNamesCacheAt < 6 * 60 * 60 * 1000) return nuiteeFacilityNamesCache;
    try {
        const response = await axios.get(NUITEE_SEARCH_BASE + '/data/facilities', { ...config, params: { language: 'en', timeout: 8 } });
        const rows = Array.isArray(response.data?.data) ? response.data.data : [];
        if (rows.length) {
            nuiteeFacilityNamesCache = new Map(rows.map(item => [String(item.facility_id), String(item.facility || '')]).filter(entry => entry[1]));
            nuiteeFacilityNamesCacheAt = Date.now();
        }
    } catch (error) {
        console.warn('[Nuitee Facility Catalog]', error.response?.status || '', error.message);
    }
    return nuiteeFacilityNamesCache || new Map();
}
function normalizeHotelPhone(value) {
    const raw = String(value || '').trim();
    if (!raw || !/^[+0-9\s().-]+$/.test(raw)) return '';
    let digits = raw.replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    if (!digits.startsWith('62') || !/^628[0-9]{8,11}$/.test(digits)) return '';
    return '+' + digits;
}
function hotelPdfEscape(value) {
    return String(value ?? '-').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function hotelPublicOrderId(order) {
    const existing = String(order?.orderId || '').trim().toUpperCase();
    if (/^HT-[A-F0-9]{10}$/.test(existing)) return existing;
    const token = String(order?.token || '');
    return token ? 'HT-' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 10).toUpperCase() : 'HT-UNKNOWN';
}
function createHotelInvoicePdf(order) {
    const W = 595, H = 842;
    const nights = Math.max(1, Math.round((new Date(order.stay?.checkout) - new Date(order.stay?.checkin)) / 86400000) || 1);
    const invoiceNo = 'TSH-' + String(order.token || '').slice(0, 12).toUpperCase();
    const booking = order.booking || {};
    const money = Number(order.amount || 0).toLocaleString('en-US');
    const ops = [];
    const color = (r,g,b) => [r/255,g/255,b/255].map(v=>v.toFixed(3)).join(' ');
    const rect = (x,top,w,h,fill) => ops.push(fill+' rg '+x+' '+(H-top-h)+' '+w+' '+h+' re f');
    const line = (x1,top1,x2,top2,stroke,width=1) => ops.push(stroke+' RG '+width+' w '+x1+' '+(H-top1)+' m '+x2+' '+(H-top2)+' l S');
    const circle = (cx,top,r,stroke,width=1) => { const cy=H-top,k=r*0.5522847498; ops.push(stroke+' RG '+width+' w '+(cx+r)+' '+cy+' m '+(cx+r)+' '+(cy+k)+' '+(cx+k)+' '+(cy+r)+' '+cx+' '+(cy+r)+' c '+(cx-k)+' '+(cy+r)+' '+(cx-r)+' '+(cy+k)+' '+(cx-r)+' '+cy+' c '+(cx-r)+' '+(cy-k)+' '+(cx-k)+' '+(cy-r)+' '+cx+' '+(cy-r)+' c '+(cx+k)+' '+(cy-r)+' '+(cx+r)+' '+(cy-k)+' '+(cx+r)+' '+cy+' c S'); };
    const txt = (x,top,size,value,bold=false,fill='0.12 0.16 0.23') => {
        ops.push(fill+' rg BT /'+(bold?'F2':'F1')+' '+size+' Tf 1 0 0 1 '+x+' '+(H-top-size)+' Tm ('+hotelPdfEscape(value)+') Tj ET');
    };
    const wrap = (value,max=62) => {
        const words=String(value||'-').split(/\s+/); const rows=[]; let row='';
        for(const word of words){if((row+' '+word).trim().length>max&&row){rows.push(row);row=word;}else row=(row+' '+word).trim();}
        if(row)rows.push(row); return rows;
    };
    rect(0,0,W,H,color(248,250,252));
    rect(0,0,W,174,color(17,34,61));
    rect(0,166,W,8,color(44,116,210));
    txt(42,38,25,'TWIDY SHOP',true,'1 1 1');
    txt(43,72,9,'HOTEL RESERVATION',false,'0.76 0.83 0.92');
    txt(42,112,20,'INVOICE',true,'1 1 1');
    txt(42,140,9,'PAID  |  BOOKING CONFIRMED',true,'0.52 0.91 0.72');
    txt(375,48,9,'INVOICE NUMBER',true,'0.70 0.78 0.88');
    txt(375,66,12,invoiceNo,true,'1 1 1');
    txt(375,96,9,'TWIDYSHOP ORDER ID',true,'0.70 0.78 0.88');
    txt(375,114,11,hotelPublicOrderId(order),true,'1 1 1');
    txt(375,140,9,'INVOICE DATE',true,'0.70 0.78 0.88');
    txt(375,158,11,new Date(order.createdAt||Date.now()).toLocaleDateString('en-GB',{timeZone:'Asia/Jakarta'}),true,'1 1 1');
    // Hotel identity panel
    rect(36,198,523,104,color(255,255,255));
    txt(54,215,8,'HOTEL',true,'0.36 0.43 0.52');
    let y=236;
    const hotelLines=wrap(order.hotel?.name||'Hotel',52);
    for(const row of hotelLines.slice(0,2)){txt(54,y,15,row,true);y+=19;}
    const addressLines=wrap(order.hotel?.address||'-',75);
    txt(54,278,8,addressLines[0]||'-',false,'0.39 0.45 0.54');
    // Guest and stay details
    txt(40,328,10,'RESERVATION DETAILS',true,'0.12 0.24 0.40');
    rect(36,350,523,190,color(255,255,255));
    const guest=[order.holder?.firstName,order.holder?.lastName].filter(Boolean).join(' ')||'-';
    const room=order.room?.name||'-';
    const details=[
      [54,370,'GUEST NAME',guest],[315,370,'EMAIL',order.holder?.email||'-'],
      [54,412,'PHONE NUMBER',order.holder?.phone||'-'],[315,412,'CHECK-IN',order.stay?.checkin||'-'],
      [54,454,'CHECK-OUT',order.stay?.checkout||'-'],[315,454,'DURATION / ROOMS',nights+' night(s) / '+(order.stay?.rooms||1)+' room(s)'],
      [54,496,'ROOM TYPE',room]
    ];
    for(const [x,top,label,value] of details){txt(x,top,7,label,true,'0.43 0.49 0.57');for(const [j,row] of wrap(value,31).slice(0,2).entries())txt(x,top+13+j*12,9,row,true);}
    rect(36,552,523,78,color(239,244,250));
    txt(54,565,8,'BOOKING REFERENCE',true,'0.25 0.37 0.52');
    txt(54,585,7,'BOOKING ID',true,'0.43 0.49 0.57');
    txt(54,599,9,booking.bookingId||'-',true);
    txt(315,585,7,'CONFIRMATION CODE',true,'0.43 0.49 0.57');
    txt(315,599,9,booking.hotelConfirmationCode||'-',true);
    rect(36,644,523,82,color(255,255,255));
    txt(54,655,8,'PAYMENT SUMMARY',true,'0.36 0.43 0.52');
    txt(54,676,10,'Hotel reservation',false);
    txt(430,674,10,(order.currency||'IDR')+' '+money,true);
    line(54,694,541,694,color(0.85,0.88,0.92),0.7);
    txt(54,703,11,'TOTAL PAID',true,'0.12 0.24 0.40');
    txt(405,701,15,(order.currency||'IDR')+' '+money,true,color(0.10,0.43,0.30));
    // Centered double-ring PAID stamp.
    circle(297.5,758,31,color(0.08,0.42,0.27),2.2);
    circle(297.5,758,26,color(0.08,0.42,0.27),0.8);
    txt(276,735,8,'TWIDY SHOP',true,color(0.08,0.42,0.27));
    txt(272,748,20,'PAID',true,color(0.08,0.42,0.27));
    txt(267,773,7,'RECEIPT - LUNAS',true,color(0.08,0.42,0.27));
    txt(218,800,8,'If you have any questions, please contact us',false,'0.36 0.43 0.52');
    txt(183,814,8,'Email: twidy@outlook.jp   Phone: 628970108026',false,'0.36 0.43 0.52');
    txt(265,828,8,'twidyshop.my.id',true,'0.12 0.16 0.23');
    const stream=ops.join('\n');
    const objects=[
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      '<< /Length '+Buffer.byteLength(stream,'ascii')+' >>\nstream\n'+stream+'\nendstream'
    ];
    let pdf='%PDF-1.4\n'; const offsets=[0];
    for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf,'ascii'));pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
    const xref=Buffer.byteLength(pdf,'ascii');
    pdf+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
    for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
    pdf+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
    return Buffer.from(pdf,'ascii');
}
const hotelInvoiceInFlight = new Set();
const hotelCancellationInFlight = new Set();
const hotelCancellationEmailInFlight = new Set();
const hotelCancellationQuotes = new Map();
async function sendHotelInvoiceEmail(order) {
    const resendKey = process.env.RESEND_API_KEY;
    const email = String(order?.holder?.email || '').trim().toLowerCase();
    const token = String(order?.token || '');
    if (!resendKey || !token || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    if (String(order.status || '').toUpperCase() !== 'CONFIRMED' || order.invoiceEmailSentAt || hotelInvoiceInFlight.has(token)) return false;
    hotelInvoiceInFlight.add(token);
    try {
        const invoiceNo = 'TSH-' + token.slice(0, 12).toUpperCase();
        const hotelName = receiptEscape(order.hotel?.name || 'Hotel');
        const bookingId = receiptEscape(order.booking?.bookingId || '-');
        const confirmation = receiptEscape(order.booking?.hotelConfirmationCode || '-');
        const publicOrderId = hotelPublicOrderId(order);
        const pdf = createHotelInvoicePdf(order);
        const html = '<div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;padding:24px;color:#1f2937;background:#f8fafc;border:1px solid #e5e7eb;border-radius:14px"><div style="text-align:center;padding:8px 0 18px"><div style="font-size:25px;font-weight:800;letter-spacing:2px;color:#2563eb">TWIDY SHOP</div><div style="font-size:12px;color:#64748b">Hotel reservation invoice</div></div><div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:20px"><div style="text-align:center;color:#15803d;font-weight:900;letter-spacing:2px">PAID · BOOKING CONFIRMED</div><h2 style="text-align:center">INVOICE ' + invoiceNo + '</h2><p>Terima kasih telah memesan hotel melalui TwidyShop. Invoice PDF terlampir pada email ini.</p><p><strong>Hotel:</strong> ' + hotelName + '<br><strong>Guest:</strong> ' + receiptEscape([order.holder?.firstName, order.holder?.lastName].filter(Boolean).join(' ') || '-') + '<br><strong>Phone:</strong> ' + receiptEscape(order.holder?.phone || '-') + '<br><strong>TwidyShop Order ID:</strong> ' + publicOrderId + '<br><strong>Booking ID Nuitee:</strong> ' + bookingId + '<br><strong>Confirmation code:</strong> ' + confirmation + '<br><strong>Check-in:</strong> ' + receiptEscape(order.stay?.checkin || '-') + '<br><strong>Check-out:</strong> ' + receiptEscape(order.stay?.checkout || '-') + '<br><strong>Total:</strong> ' + receiptEscape(order.currency || 'IDR') + ' ' + Number(order.amount || 0).toLocaleString('id-ID') + '</p><p style="font-size:12px;color:#64748b">Simpan invoice PDF terlampir sebagai bukti pembayaran dan reservasi.</p></div><p style="font-size:12px;line-height:1.6;color:#64748b;text-align:center;margin-top:18px">If you have any questions, please contact us<br>Email: twidy@outlook.jp · Phone: 628970108026</p></div>';
        await axios.post('https://api.resend.com/emails', {
            from: 'Twidy Shop <noreply@twidyshop.my.id>',
            to: email,
            subject: 'Invoice Hotel TwidyShop - ' + invoiceNo,
            html,
            attachments: [{ filename: 'Invoice-TwidyShop-' + invoiceNo + '.pdf', content: pdf.toString('base64') }]
        }, { headers: { Authorization: 'Bearer ' + resendKey, 'Content-Type': 'application/json', 'Idempotency-Key': 'twidyshop-hotel-invoice-' + token }, timeout: 20000 });
        const latest = readHotelOrders();
        const saved = latest.find(item => item.token === token);
        if (saved && !saved.invoiceEmailSentAt) {
            saved.invoiceEmailSentAt = new Date().toISOString();
            saveHotelOrders(latest);
            order.invoiceEmailSentAt = saved.invoiceEmailSentAt;
        }
        return true;
    } catch (error) {
        console.error('[Nuitee Hotel Invoice] Gagal mengirim invoice:', token, error.response?.data || error.message);
        return false;
    } finally {
        hotelInvoiceInFlight.delete(token);
    }
}



async function sendHotelCancellationEmail(order) {
 const key=process.env.RESEND_API_KEY,email=String(order?.holder?.email||'').trim().toLowerCase(),token=String(order?.token||'');
 if(!key||!token||!order?.cancellation||order.cancellationEmailSentAt||hotelCancellationEmailInFlight.has(token)||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return false;
 hotelCancellationEmailInFlight.add(token);
 const esc=v=>String(v??'-').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const c=order.cancellation,currency=c.currency||order.currency||'IDR',invoiceNo='TSH-'+token.slice(0,12).toUpperCase();
 try{
  await axios.post('https://api.resend.com/emails',{
   from:'Twidy Shop <noreply@twidyshop.my.id>',to:email,subject:'Pembatalan Hotel TwidyShop - '+invoiceNo,
   html:'<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:24px;color:#1f2937;background:#f8fafc;border:1px solid #e5e7eb;border-radius:14px"><div style="text-align:center;font-size:24px;font-weight:900;color:#2563eb">TWIDY SHOP</div><h2 style="text-align:center">PEMBATALAN RESERVASI</h2><p>Reservasi hotel Anda telah dibatalkan dan dikonfirmasi oleh Nuitee.</p><div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:18px"><p><b>Hotel:</b> '+esc(order.hotel?.name)+'<br><b>Booking ID:</b> '+esc(order.booking?.bookingId)+'<br><b>Check-in:</b> '+esc(order.stay?.checkin)+'<br><b>Check-out:</b> '+esc(order.stay?.checkout)+'<br><b>Status:</b> '+esc(c.status)+'</p><hr><p><b>Biaya pembatalan:</b> '+esc(c.cancellationFee==null?'Belum tersedia':currency+' '+Number(c.cancellationFee).toLocaleString('id-ID'))+'<br><b>Refund menurut Nuitee:</b> '+esc(c.refundAmount==null?'Belum tersedia':currency+' '+Number(c.refundAmount).toLocaleString('id-ID'))+'<br><b>Status refund:</b> '+esc(order.refundStatus||'Menunggu sinkronisasi')+'</p></div><p style="font-size:12px;color:#64748b;line-height:1.6">Jika ada pengembalian dana, Nuitee memprosesnya melalui metode pembayaran awal. Waktu dana terlihat kembali bergantung pada Stripe dan bank/penerbit metode pembayaran.</p><p style="font-size:12px;color:#64748b;text-align:center">Bantuan: twidy@outlook.jp · 628970108026</p></div>'
  },{headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'twidyshop-hotel-cancellation-'+token},timeout:20000});
  const latest=readHotelOrders(),saved=latest.find(x=>x.token===token);
  if(saved&&!saved.cancellationEmailSentAt){saved.cancellationEmailSentAt=new Date().toISOString();saveHotelOrders(latest);order.cancellationEmailSentAt=saved.cancellationEmailSentAt;}
  return true;
 }catch(error){console.error('[Nuitee Hotel Cancellation Email]',token,error.response?.data||error.message);return false;}
 finally{hotelCancellationEmailInFlight.delete(token);}
}

function parseHotelPolicyTime(policy) {
 const raw=String(policy?.cancelTime||policy?.cancel_time||'').trim();if(!raw)return NaN;
 if(/Z$|[+-]\d{2}:?\d{2}$/.test(raw))return Date.parse(raw);
 const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);if(!m)return Date.parse(raw);
 const [y,mo,d,h,mi,se=0]=m.slice(1).map(Number),zone=String(policy?.timezone||'GMT').trim(),wall=Date.UTC(y,mo-1,d,h,mi,se);
 if(/^(GMT|UTC|Z)$/i.test(zone))return wall;
 const off=zone.match(/^(?:UTC|GMT)?([+-])(\d{2}):?(\d{2})$/i);if(off)return wall-(off[1]==='+'?1:-1)*(Number(off[2])*60+Number(off[3]))*60000;
 try{const f=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});let g=wall;for(let i=0;i<3;i++){const p=Object.fromEntries(f.formatToParts(new Date(g)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));g+=wall-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);}return g;}catch(_){return NaN;}
}
function parseHotelPolicyObject(v){if(!v)return null;if(typeof v==='string'){try{v=JSON.parse(v);}catch(_){return null;}}return v&&typeof v==='object'?v:null;}
function hotelCancellationPolicyGroups(order,booking){
 const p=parseHotelPolicyObject(booking?.cancellationPolicies||booking?.cancelPolicies||booking?.cancel_policies);
 if(Array.isArray(p?.cancelPolicyInfos)&&p.cancelPolicyInfos.length)return [{infos:p.cancelPolicyInfos,totalAmount:Number(order.amount||0)}];
 const rooms=Array.isArray(order.room?.rooms)?order.room.rooms:[];
 const groups=rooms.map(r=>{const x=parseHotelPolicyObject(r.cancellationPolicies);return {infos:Array.isArray(x?.cancelPolicyInfos)?x.cancelPolicyInfos:[],totalAmount:Number(r.amount||0)};}).filter(x=>x.infos.length);
 if(groups.length)return groups;const fallback=parseHotelPolicyObject(order.room?.cancellationPolicies);
 return Array.isArray(fallback?.cancelPolicyInfos)&&fallback.cancelPolicyInfos.length?[{infos:fallback.cancelPolicyInfos,totalAmount:Number(order.amount||0)}]:[];
}
function buildHotelCancellationPreview(order,booking){
 const total=Number(order.amount||0),currency=String(order.currency||booking?.currency||'IDR').toUpperCase(),groups=hotelCancellationPolicyGroups(order,booking);
 const tag=String(booking?.tag||booking?.cancellationPolicies?.refundableTag||order.room?.refundableTag||'').toUpperCase();
 let fee=0,estimateAvailable=groups.length>0,policies=[];
 for(const group of groups){const rows=group.infos.map(x=>({...x,_time:parseHotelPolicyTime(x)}));if(rows.some(x=>!Number.isFinite(x._time)))estimateAvailable=false;
  const applicable=rows.filter(x=>Number.isFinite(x._time)&&x._time<=Date.now()).sort((a,b)=>b._time-a._time)[0];
  if(applicable){const amount=Math.max(0,Number(applicable.amount)||0),type=String(applicable.type||'amount').toLowerCase();
   if(String(applicable.currency||currency).toUpperCase()!==currency)estimateAvailable=false;else if(['percentage','percent'].includes(type))fee+=(Number(group.totalAmount)>0?Number(group.totalAmount):total/Math.max(1,groups.length))*amount/100;else fee+=amount;}
  policies.push(...rows.map(x=>({cancelTime:x.cancelTime||x.cancel_time||'',timezone:x.timezone||'GMT',amount:Number(x.amount||0),type:x.type||'amount',currency:x.currency||currency})));
 }
 if(!groups.length){const deadline=Date.parse(booking?.lastFreeCancellationDate||booking?.last_free_cancellation_date||'');if(Number.isFinite(deadline)&&Date.now()<deadline){estimateAvailable=true;fee=0;}}
 fee=Math.min(total,Math.max(0,fee));const refund=estimateAvailable?Math.max(0,total-fee):null;
 const bookingStatus=String(booking?.status||order.status||'').toUpperCase().replace('CANCELED','CANCELLED');
 const roomTags=(Array.isArray(order.room?.rooms)?order.room.rooms:[]).map(r=>String(r.refundableTag||r.cancellationPolicies?.refundableTag||'').toUpperCase()).filter(Boolean);
 const policyTags=[...roomTags,String(order.room?.refundableTag||'').toUpperCase(),tag].filter(Boolean);
 const hasNonRefundable=policyTags.includes('NRFN');
 const hasExplicitRefundable=policyTags.length>0&&policyTags.every(x=>x==='RFN');
 const hasCancellationWindow=Number.isFinite(Date.parse(booking?.lastFreeCancellationDate||booking?.last_free_cancellation_date||''));
 const canCancel=bookingStatus==='CONFIRMED'&&!hasNonRefundable&&(hasExplicitRefundable||groups.length>0||hasCancellationWindow);
 const cancellationReason=hasNonRefundable?'Kebijakan rate hotel ini Non-refundable. Pembatalan melalui TwidyShop tidak tersedia.':!canCancel?'Kebijakan pembatalan tidak tersedia atau belum dapat dipastikan dari Nuitee.':'';
 return {canCancel,cancellationReason,bookingStatus,refundableTag:tag||null,totalAmount:total,currency,estimateAvailable,
  estimatedCancellationFee:estimateAvailable?Math.round(fee*100)/100:null,estimatedRefundAmount:refund===null?null:Math.round(refund*100)/100,policies,
  lastFreeCancellationDate:booking?.lastFreeCancellationDate||booking?.last_free_cancellation_date||null,
  notice:estimateAvailable?'Estimasi berdasarkan kebijakan Nuitee saat ini. Biaya dan refund final mengikuti hasil pembatalan Nuitee.':'Nuitee belum memberikan rincian biaya yang cukup untuk menghitung estimasi refund. Nominal final hanya dapat dipastikan setelah Nuitee memproses pembatalan.'};
}
function hotelCancellationFingerprint(p){return crypto.createHash('sha256').update(JSON.stringify({bookingStatus:p.bookingStatus,currency:p.currency,totalAmount:p.totalAmount,estimateAvailable:p.estimateAvailable,estimatedCancellationFee:p.estimatedCancellationFee,estimatedRefundAmount:p.estimatedRefundAmount,policies:p.policies})).digest('hex');}

function hotelOrderPublicView(order) {
    return {
        orderId: hotelPublicOrderId(order), token: order.token, status: order.status, paymentStatus: order.paymentStatus || 'PENDING',
        invoiceEmailSentAt: order.invoiceEmailSentAt || null, hotel: order.hotel, stay: order.stay,
        room: order.room, rooms: order.room?.rooms || [], amount: order.amount, currency: order.currency,
        holder: order.holder ? { firstName: order.holder.firstName, lastName: order.holder.lastName, email: order.holder.email, phone: order.holder.phone || '' } : null,
        guests: Array.isArray(order.guests) ? order.guests.map(g => ({ firstName: g.firstName, lastName: g.lastName, occupancyNumber: g.occupancyNumber })) : [],
        booking: order.booking ? {
            bookingId: order.booking.bookingId, hotelConfirmationCode: order.booking.hotelConfirmationCode,
            status: order.booking.status, tag: order.booking.tag || order.booking.cancellationPolicies?.refundableTag || null, start: order.booking.start, end: order.booking.end,
            cancellationPolicies: order.booking.cancellationPolicies || order.booking.cancelPolicies || null,
            lastFreeCancellationDate: order.booking.lastFreeCancellationDate || order.booking.last_free_cancellation_date || null,
            cancelledAt: order.booking.cancelledAt || order.booking.cancelled_at || null,
            refundedAt: order.booking.refundedAt || order.booking.refunded_at || null,
            amountRefunded: Number(order.booking.amountRefunded ?? order.booking.amount_refunded ?? order.cancellation?.refundAmount ?? 0),
            refundType: order.booking.refundType || order.booking.refund_type || order.cancellation?.refundType || null
        } : null,
        cancellation: order.cancellation ? {
            status: order.cancellation.status || null, cancellationFee: order.cancellation.cancellationFee == null ? null : Number(order.cancellation.cancellationFee),
            refundAmount: order.cancellation.refundAmount == null ? null : Number(order.cancellation.refundAmount), currency: order.cancellation.currency || order.currency || 'IDR',
            refundStatus: order.refundStatus || 'PENDING', requestedAt: order.cancellation.requestedAt || null,
            cancelledAt: order.cancellation.cancelledAt || null, refundedAt: order.cancellation.refundedAt || null,
            refundType: order.cancellation.refundType || null
        } : null,
        errorMessage: order.publicError || null, createdAt: order.createdAt
    };
}


let snap = new midtransClient.Snap({
  isProduction: true,
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY
});

let cachedProducts = null;
let cacheTimestamp = 0;
let cachedHaybiProducts = null;
let haybiCacheTimestamp = 0;
const CACHE_DURATION = 5 * 60 * 1000;
const adminSessions = new Map();
const pascaQuotes = new Map();
const plnInquiryRefs = new Map();
const plnQuotes = new Map();

function isAdmin(req) {
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const expiresAt = adminSessions.get(token);
    if (!token || !expiresAt || expiresAt < Date.now()) {
        if (token) adminSessions.delete(token);
        return false;
    }
    return true;
}
function requireAdmin(req, res, next) {
    if (!isAdmin(req)) return res.status(401).json({ success: false, message: 'Sesi admin tidak valid. Silakan login ulang.' });
    next();
}

// --- PERLINDUNGAN PENYALAHGUNAAN CHECKOUT ---
// IP di-hash agar file penyimpanan tidak berisi alamat IP mentah.
function readCheckoutAbuse() {
    try {
        if (!fs.existsSync(checkoutAbuseFile)) return {};
        const data = JSON.parse(fs.readFileSync(checkoutAbuseFile, 'utf8'));
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (_) { return {}; }
}
function saveCheckoutAbuse(data) {
    const tempFile = checkoutAbuseFile + '.tmp';
    fs.writeFileSync(tempFile, JSON.stringify(data));
    fs.renameSync(tempFile, checkoutAbuseFile);
}
function checkoutAbuseKey(ip) {
    const secret = process.env.CHECKOUT_ABUSE_HASH_SECRET || process.env.MIDTRANS_SERVER_KEY || process.env.ADMIN_PASS || 'twidyshop-checkout-abuse-v1';
    return crypto.createHmac('sha256', secret).update(String(ip)).digest('hex');
}
function checkoutAbuseGuard(req, res, next) {
    const ip = String(req.ip || req.socket?.remoteAddress || '').trim();
    if (!ip) return res.status(503).json({ message: 'Checkout tidak dapat memverifikasi koneksi. Silakan coba lagi.' });

    const key = checkoutAbuseKey(ip);
    const now = Date.now();
    const rateWindowMs = 10 * 60 * 1000;
    const activeWindowMs = 15 * 60 * 1000;

    // Hanya hitung order yang benar-benar berhasil dibuat Midtrans dan masih pending.
    // Menutup halaman QRIS tidak membatalkan transaksi; slot tetap terpakai sampai dibayar/kedaluwarsa.
    const pendingOrders = readDB().filter(trx => {
        if (trx.checkout_ip_hash !== key) return false;
        if (String(trx.status || '').toUpperCase() !== 'UNPAID') return false;
        const paymentStatus = String(trx.payment_status || 'pending').toLowerCase();
        if (paymentStatus !== 'pending') return false;
        const createdAt = new Date(trx.created_at || 0).getTime();
        return Number.isFinite(createdAt) && createdAt <= now && createdAt > now - activeWindowMs;
    });

    const recentPending = pendingOrders.filter(trx => {
        const createdAt = new Date(trx.created_at || 0).getTime();
        return createdAt > now - rateWindowMs;
    }).length;

    if (recentPending >= 3 || pendingOrders.length >= 3) {
        console.warn('[Checkout Abuse] Checkout ditolak: batas 3 order pending per 10 menit / 3 order aktif tercapai.');
        return res.status(429).json({
            message: 'Kamu masih memiliki beberapa transaksi QRIS yang belum dibayar. Selesaikan pembayaran yang sudah dibuat atau tunggu hingga kedaluwarsa sebelum membuat transaksi baru.'
        });
    }

    next();
}

function constantTimeEqual(a, b) {
    const left = Buffer.from(String(a || ''), 'utf8');
    const right = Buffer.from(String(b || ''), 'utf8');
    return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function isMissingSupplierSn(value) {
    const sn = String(value || '').trim().toLowerCase();
    return !sn || ['-', 'diproses (menunggu pembaruan)', 'transaksi berhasil', 'menunggu pembaruan'].includes(sn);
}
function getSupplierSn(data) {
    const sn = typeof data?.sn === 'string' ? data.sn.trim() : '';
    if (sn && !isMissingSupplierSn(sn)) return sn;
    const message = typeof data?.message === 'string' ? data.message.trim() : '';
    if (message && !isMissingSupplierSn(message)) return message;
    return '';
}

function verifyMidtransNotification(notif) {
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    if (!serverKey || !notif || !notif.order_id || !notif.status_code || !notif.gross_amount || !notif.signature_key) return false;
    const expected = crypto.createHash('sha512').update(String(notif.order_id) + String(notif.status_code) + String(notif.gross_amount) + serverKey).digest('hex');
    return constantTimeEqual(expected.toLowerCase(), String(notif.signature_key).toLowerCase());
}

// --- FUNGSI HELPER MARGIN (1%, Min Rp 200, Max Rp 500) ---
function calculateMargin(basePrice) {
    let bp = parseInt(basePrice);
    if (isNaN(bp) || bp <= 0) return 0; 
    let margin = Math.round(bp * 0.01);
    if (margin < 200) margin = 200;
    if (margin > 500) margin = 500;
    return bp + margin;
}

app.get('/api/config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    clientKey: process.env.MIDTRANS_CLIENT_KEY,
    directQrisEnabled: String(process.env.MIDTRANS_DIRECT_QRIS || '').toLowerCase() === 'true'
  });
});

// --- FUNGSI HELPER: KIRIM EMAIL VIA RESEND ---
const receiptEmailInFlight = new Set();
function receiptEscape(value) {
    return String(value ?? '-').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
async function sendFinalTransactionEmail(trx) {
    const resendKey = process.env.RESEND_API_KEY;
    const email = String(trx?.customer_email || (trx?.is_digital ? trx?.target_id : '') || '').trim().toLowerCase();
    if (!resendKey || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    if (!['SUKSES', 'GAGAL'].includes(String(trx.status || '').toUpperCase())) return false;
    if (String(trx.status).toUpperCase() === 'SUKSES' && !trx.is_digital && isMissingSupplierSn(trx.sn)) return false;
    if (trx.receipt_email_sent_at || receiptEmailInFlight.has(String(trx.order_id))) return false;
    const orderId = String(trx.order_id || '');
    if (!orderId) return false;
    receiptEmailInFlight.add(orderId);
    try {
        const isSuccess = String(trx.status).toUpperCase() === 'SUKSES';
        const statusLabel = isSuccess ? 'BERHASIL' : 'GAGAL';
        const productName = receiptEscape(trx.product_name || 'Transaksi TwidyShop');
        const target = receiptEscape(trx.target_id || '-');
        const amount = Number(trx.amount || 0).toLocaleString('id-ID');
        const date = new Date(trx.created_at || Date.now()).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
        const paymentState = String(trx.payment_status || '').toLowerCase();
        const paymentLabel = ['settlement', 'capture'].includes(paymentState) ? 'Lunas / terkonfirmasi'
            : paymentState === 'expire' ? 'Kedaluwarsa'
            : paymentState === 'cancel' ? 'Dibatalkan'
            : paymentState === 'deny' ? 'Ditolak'
            : receiptEscape(paymentState || 'Tidak diketahui');
        const items = Array.isArray(trx.cart_items) ? trx.cart_items : [];
        const itemHtml = items.length ? '<ul style="padding-left:20px;">' + items.map(item => {
            const name = receiptEscape(item.name || 'Produk Digital');
            const url = String(item.downloadUrl || '');
            const safeUrl = /^https:\/\//i.test(url) ? url.replace(/&/g, '&amp;').replace(/"/g, '&quot;') : '';
            return '<li style="margin:8px 0;">' + name + (isSuccess && safeUrl ? ' — <a href="' + safeUrl + '">Unduh produk</a>' : '') + '</li>';
        }).join('') + '</ul>' : '<p><strong>Produk:</strong> ' + productName + '</p>';
        const resultText = isSuccess
            ? (trx.sn ? receiptEscape(trx.sn).replace(/\n/g, '<br>') : 'Transaksi berhasil diproses.')
            : (trx.sn ? receiptEscape(trx.sn).replace(/\n/g, '<br>') : 'Transaksi tidak berhasil diproses. Silakan hubungi CS TwidyShop.');
        const emailHtml = `
          <div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;padding:24px;color:#1f2937;background:#f8fafc;border:1px solid #e5e7eb;border-radius:14px;">
            <div style="text-align:center;padding:8px 0 18px;"><div style="font-size:25px;font-weight:800;letter-spacing:2px;color:#2563eb;">TWIDY SHOP</div><div style="font-size:12px;color:#64748b;">twidyshop.my.id</div></div>
            <div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:20px;">
              <div style="text-align:center;font-size:12px;font-weight:800;letter-spacing:1px;color:${isSuccess ? '#15803d' : '#b91c1c'};">TRANSAKSI ${statusLabel}</div>
              <h2 style="text-align:center;margin:8px 0 18px;">Bukti Transaksi / Invoice</h2>
              <p>Terima kasih telah bertransaksi di TwidyShop. Berikut ringkasan pesanan Anda.</p>
              <table style="width:100%;border-collapse:collapse;font-size:14px;">
                <tr><td style="padding:7px 0;color:#64748b;">Order ID</td><td style="padding:7px 0;text-align:right;font-family:monospace;">${receiptEscape(orderId)}</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Tanggal</td><td style="padding:7px 0;text-align:right;">${receiptEscape(date)} WIB</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Produk</td><td style="padding:7px 0;text-align:right;">${productName}</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Tujuan</td><td style="padding:7px 0;text-align:right;">${target}</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Total</td><td style="padding:7px 0;text-align:right;font-weight:800;">Rp ${amount}</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Status pembayaran</td><td style="padding:7px 0;text-align:right;">${paymentLabel}</td></tr>
                <tr><td style="padding:7px 0;color:#64748b;">Status pesanan</td><td style="padding:7px 0;text-align:right;font-weight:800;color:${isSuccess ? '#15803d' : '#b91c1c'};">${statusLabel}</td></tr>
              </table>
              <div style="margin-top:18px;padding:14px;background:#f8fafc;border-radius:8px;">
                <strong>Detail produk / hasil transaksi</strong>
                ${itemHtml}
                <div style="margin-top:10px;line-height:1.6;word-break:break-word;">${resultText}</div>
              </div>
            </div>
            <p style="font-size:12px;line-height:1.6;color:#64748b;text-align:center;margin-top:18px;">Simpan email ini sebagai bukti transaksi. Jika membutuhkan bantuan, hubungi CS TwidyShop melalui WhatsApp 628970108026 atau email twidy@outlook.jp.</p>
            <p style="font-size:11px;color:#94a3b8;text-align:center;">© ${new Date().getFullYear()} Twidy Shop</p>
          </div>`;
        await axios.post('https://api.resend.com/emails', {
            from: 'Twidy Shop <noreply@twidyshop.my.id>', to: email,
            subject: (isSuccess ? 'Bukti Transaksi Berhasil' : 'Informasi Transaksi Gagal') + ' - ' + orderId,
            html: emailHtml
        }, { headers: { 'Authorization': 'Bearer ' + resendKey, 'Content-Type': 'application/json', 'Idempotency-Key': 'twidyshop-receipt-' + orderId }, timeout: 15000 });
        const latestDb = readDB();
        const latestTrx = latestDb.find(item => item.order_id === orderId);
        if (latestTrx && !latestTrx.receipt_email_sent_at) {
            latestTrx.receipt_email_sent_at = new Date().toISOString();
            saveDB(latestDb);
        }
        return true;
    } catch (error) {
        console.error('[Resend Receipt] Gagal mengirim email invoice:', orderId, error.response?.data || error.message);
        return false;
    } finally {
        receiptEmailInFlight.delete(orderId);
    }
}

// --- FITUR PRODUK DIGITAL & ADMIN ---
app.get('/api/digital-products', (req, res) => {
    const safeProducts = readDigitalDB().map(({ downloadUrl, ...product }) => product);
    let popularProductIds = [];
    try {
        const saved = JSON.parse(fs.readFileSync(popularProductsFile, 'utf8'));
        popularProductIds = Array.isArray(saved.productIds) ? saved.productIds.map(String) : [];
    } catch (_) {}
    res.json({ data: safeProducts, popularProductIds });
});
app.get('/api/admin/popular-products', requireAdmin, (req, res) => {
    try {
        const saved = JSON.parse(fs.readFileSync(popularProductsFile, 'utf8'));
        return res.json({ success: true, productIds: Array.isArray(saved.productIds) ? saved.productIds.map(String) : [] });
    } catch (_) {
        return res.json({ success: true, productIds: [] });
    }
});
app.put('/api/admin/popular-products', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.productIds) ? req.body.productIds.map(String) : [];
    if (ids.length > 24 || ids.some(id => id.length > 120)) {
        return res.status(400).json({ success: false, message: 'Pilihan maksimal 24 produk.' });
    }
    const existing = new Set(readDigitalDB().map(p => String(p.id)));
    const unique = [...new Set(ids)].filter(id => existing.has(id));
    fs.writeFileSync(popularProductsFile, JSON.stringify({ productIds: unique }, null, 2));
    return res.json({ success: true, productIds: unique, message: 'Produk populer berhasil disimpan.' });
});
app.get('/api/admin/products', requireAdmin, (req, res) => {
    res.json({ data: readDigitalDB() });
});

app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body || {};
    const adminUser = process.env.ADMIN_USER;
    const adminPass = process.env.ADMIN_PASS;
    if (!adminUser || !adminPass) return res.status(503).json({ success: false, message: 'ADMIN_USER dan ADMIN_PASS wajib disetel di environment server.' });
    if (constantTimeEqual(username, adminUser) && constantTimeEqual(password, adminPass)) {
        const token = crypto.randomBytes(32).toString('hex');
        adminSessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
        return res.json({ success: true, token });
    }
    return res.status(401).json({ success: false, message: 'Username atau Password salah!' });
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
    const { category, name, price, description, downloadUrl, image } = req.body;
    if (!category || !name || !price || !downloadUrl) {
        return res.status(400).json({ success: false, message: 'Data produk kurang lengkap!' });
    }
    const digitalProducts = readDigitalDB();
    const newProduct = {
        id: `DIGI-${Date.now()}-${Math.floor(Math.random()*1000)}`,
        category: category.toLowerCase(),
        name,
        price: parseInt(price),
        costPrice: req.body.costPrice !== null && req.body.costPrice !== undefined && req.body.costPrice !== '' && Number.isSafeInteger(Number(req.body.costPrice)) && Number(req.body.costPrice) >= 0 ? Number(req.body.costPrice) : null,
        description: description || 'Produk digital siap download',
        downloadUrl,
        image: image && image.trim() !== '' ? image : 'https://via.placeholder.com/150?text=TwidyShop',
        created_at: new Date().toISOString()
    };
    digitalProducts.push(newProduct);
    saveDigitalDB(digitalProducts);
    res.json({ success: true, message: 'Produk digital berhasil ditambahkan!' });
});

app.post('/api/admin/products/bulk', requireAdmin, (req, res) => {
    const { products } = req.body;
    if (!Array.isArray(products) || products.length === 0) {
        return res.status(400).json({ success: false, message: 'Format data masal tidak valid!' });
    }
    let digitalProducts = readDigitalDB();
    products.forEach(p => {
        digitalProducts.push({
            id: `DIGI-${Date.now()}-${Math.floor(Math.random()*1000)}`,
            category: (p.category || 'ebook').toLowerCase(),
            name: p.name || 'Produk Tanpa Nama',
            price: parseInt(p.price || 0),
            costPrice: p.costPrice !== null && p.costPrice !== undefined && p.costPrice !== '' && Number.isSafeInteger(Number(p.costPrice)) && Number(p.costPrice) >= 0 ? Number(p.costPrice) : null,
            description: p.description || '',
            downloadUrl: p.downloadUrl || '#',
            image: p.image || 'https://via.placeholder.com/150?text=TwidyShop',
            created_at: new Date().toISOString()
        });
    });
    saveDigitalDB(digitalProducts);
    res.json({ success: true, message: `Berhasil mengimpor ${products.length} produk secara masal!` });
});

app.post('/api/admin/products/bulk-delete', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!ids.length || ids.length > 1000) return res.status(400).json({ success:false, message:'Daftar produk tidak valid.' });
    const idSet = new Set(ids);
    const products = readDigitalDB();
    const remaining = products.filter(p => !idSet.has(String(p.id)));
    const deleted = products.length - remaining.length;
    saveDigitalDB(remaining);
    res.json({ success:true, message:`Berhasil menghapus ${deleted} produk.` });
});

app.post('/api/admin/products/bulk-update', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const updates = req.body?.updates || {};
    if (!ids.length || ids.length > 1000) return res.status(400).json({ success:false, message:'Daftar produk tidak valid.' });
    if (updates.category !== undefined && !['ebook','ecourse','template','aplikasi','film'].includes(String(updates.category).toLowerCase())) return res.status(400).json({ success:false, message:'Kategori tidak valid.' });
    if (updates.description !== undefined && typeof updates.description !== 'string') return res.status(400).json({ success:false, message:'Deskripsi tidak valid.' });
    if (updates.pricePercent !== undefined && (!Number.isFinite(Number(updates.pricePercent)) || Number(updates.pricePercent) <= -100 || Number(updates.pricePercent) > 1000)) return res.status(400).json({ success:false, message:'Persentase harga tidak valid.' });
    const idSet = new Set(ids);
    const products = readDigitalDB();
    let updated = 0;
    products.forEach(p => {
        if (!idSet.has(String(p.id))) return;
        if (updates.category !== undefined) p.category = String(updates.category).toLowerCase();
        if (updates.description !== undefined) p.description = updates.description;
        if (updates.pricePercent !== undefined) {
            const nextPrice = Math.round(Number(p.price) * (1 + Number(updates.pricePercent) / 100));
            if (!Number.isSafeInteger(nextPrice) || nextPrice <= 0) return;
            p.price = nextPrice;
        }
        updated++;
    });
    saveDigitalDB(products);
    res.json({ success:true, message:`Berhasil memperbarui ${updated} produk.` });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
    const { id } = req.params;
    const { category, name, price, description, downloadUrl, image } = req.body;
    let digitalProducts = readDigitalDB();
    const index = digitalProducts.findIndex(p => p.id === id);
    if (index > -1) {
        digitalProducts[index] = {
            ...digitalProducts[index],
            category: category.toLowerCase(),
            name,
            price: parseInt(price),
            costPrice: Number.isSafeInteger(Number(req.body.costPrice)) && Number(req.body.costPrice) >= 0 ? Number(req.body.costPrice) : null,
            description: description || '',
            downloadUrl,
            image: image && image.trim() !== '' ? image : 'https://via.placeholder.com/150?text=TwidyShop'
        };
        saveDigitalDB(digitalProducts);
        res.json({ success: true, message: 'Produk berhasil diperbarui!' });
    } else {
        res.status(404).json({ success: false, message: 'Produk tidak ditemukan!' });
    }
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const { id } = req.params;
    let digitalProducts = readDigitalDB();
    digitalProducts = digitalProducts.filter(p => p.id !== id);
    saveDigitalDB(digitalProducts);
    res.json({ success: true, message: 'Produk berhasil dihapus!' });
});

// Status false dari salah satu sisi Digiflazz (buyer/seller) berarti produk tidak tersedia.
function isDigiflazzProductActive(product) {
    const isFalseStatus = value => value === false || value === 0 ||
        ['false', '0', 'off', 'nonaktif', 'gangguan', 'tidak tersedia'].includes(String(value ?? '').trim().toLowerCase());
    return !isFalseStatus(product?.buyer_product_status) && !isFalseStatus(product?.seller_product_status);
}

// Ambil pricelist dengan cache bersama agar checkout dan katalog selalu memakai sumber harga yang sama.
let productsRefreshPromise = null;
async function refreshDigiflazzProducts(force = false) {
    const now = Date.now();
    if (!force && cachedProducts && (now - cacheTimestamp <= CACHE_DURATION)) return cachedProducts;
    if (productsRefreshPromise) return productsRefreshPromise;

    productsRefreshPromise = (async () => {
        const user = process.env.DIGIFLAZZ_USERNAME;
        const key = process.env.DIGIFLAZZ_API_KEY;
        if (!user || !key) throw new Error('Kredensial Digiflazz belum dikonfigurasi di server.');

        const sign = crypto.createHash('md5').update(user + key + 'pricelist').digest('hex');
        const digiRes = await axios.post('https://api.digiflazz.com/v1/price-list', {
            cmd: 'prepaid',
            username: user,
            sign
        }, { headers: { 'Content-Type': 'application/json' }, timeout: 15000 });

        const raw = digiRes.data;
        const digiData = Array.isArray(raw.data) ? raw.data : (Array.isArray(raw) ? raw : []);
        const products = digiData.map(p => ({
            ...p,
            supplier: 'digiflazz',
            is_available: isDigiflazzProductActive(p),
            cost_price: Number(p.price),
            price: calculateMargin(p.price)
        })).filter(p => p.price > 0 && p.product_name && p.buyer_sku_code);

        if (!products.length) throw new Error('Digiflazz mengembalikan daftar produk kosong.');
        cachedProducts = products;
        cacheTimestamp = Date.now();
        return products;
    })();

    try {
        return await productsRefreshPromise;
    } finally {
        productsRefreshPromise = null;
    }
}

// Haybi memasok E-Money, produk game tertentu, dan paket data seluler. Data produk dan harga selalu diambil dari server Haybi.
const HAYBI_BASE_URL = 'https://haybi.id/api/h2h';
const HAYBI_EMONEY_BRANDS = [
    { brand: 'GO PAY', pattern: /(^|[^A-Z])GO[\s_-]*PAY([^A-Z]|$)/ },
    { brand: 'OVO', pattern: /(^|[^A-Z])OVO([^A-Z]|$)/ },
    { brand: 'DANA', pattern: /(^|[^A-Z])DANA([^A-Z]|$)/ },
    { brand: 'SHOPEE PAY', pattern: /SHOPEE[\s_-]*PAY/ },
    { brand: 'LINKAJA', pattern: /LINK[\s_-]*AJA/ },
    { brand: 'Sakuku', pattern: /(^|[^A-Z])SAKUKU([^A-Z]|$)/ }
];

// Produk E-Money dengan nominal input/bebas nominal tidak boleh masuk katalog.
function isHaybiFlexibleNominal(product) {
    const fields = [
        product.kode_produk, product.kode, product.buyer_sku_code, product.id,
        product.nama_produk, product.nama, product.product_name, product.produk,
        product.brand, product.operator, product.kategori, product.category,
        product.tipe, product.type, product.jenis, product.description,
        product.keterangan, product.note, product.nominal
    ];
    const descriptor = fields.filter(value => value !== null && value !== undefined)
        .map(value => String(value)).join(' ').toUpperCase();

    const explicitFlags = [
        product.is_custom_nominal, product.custom_nominal, product.nominal_bebas,
        product.bebas_nominal, product.is_open_nominal, product.open_nominal,
        product.flexible_nominal
    ];
    const flagged = explicitFlags.some(value =>
        value === true || value === 1 ||
        ['1', 'true', 'yes', 'ya', 'bebas', 'custom', 'open'].includes(String(value ?? '').trim().toLowerCase())
    );

    return flagged || /\b(?:BEBAS\s*NOMINAL|NOMINAL\s*BEBAS|CUSTOM\s*NOMINAL|OPEN\s*NOMINAL|INPUT\s*NOMINAL|ISI\s*NOMINAL|NOMINAL\s*SESUAI|SESUAI\s*NOMINAL|FLEXIBLE\s*NOMINAL|ANY\s*NOMINAL|DENOMINASI\s*BEBAS)\b/.test(descriptor);
}

const HAYBI_GAME_BRANDS = [
    { brand: 'Blood Strike', pattern: /BLOOD[\s_-]*STRIKE/ },
    { brand: 'EA Sports FC Mobile', pattern: /EA[\s_-]*SPORTS[\s_-]*FC[\s_-]*MOBILE|EAFC[\s_-]*MOBILE/ },
    { brand: 'Love and Deepspace', pattern: /LOVE[\s_-]*(?:AND|&)[\s_-]*DEEP[\s_-]*SPACE/ },
    { brand: 'Roblox', pattern: /\b(?:ROBLOX|ROBUX)\b/ },
    { brand: 'Magic Chess GoGo', pattern: /MAGIC[\s_-]*CHESS[\s_-]*GO[\s_-]*GO|\bMCGG\b/ },
    { brand: 'Free Fire', pattern: /\bFREE[\s_-]*FIRE\b|\bFF(?:MAX)?\b/ },
    { brand: 'PUBG Mobile', pattern: /\bPUBG(?:[\s_-]*MOBILE)?\b|\bPUBGM\b/ },
    { brand: 'Where Winds Meet', pattern: /WHERE[\s_-]*WINDS[\s_-]*MEET|\bWWM\b/ },
    { brand: 'Valorant', pattern: /\bVALORANT\b/ },
    { brand: 'Genshin Impact', pattern: /GENSHIN[\s_-]*IMPACT|\bGENSHIN\b/ },
    { brand: 'Honkai Star Rail', pattern: /HONKAI[^A-Z0-9]*STAR[^A-Z0-9]*RAIL|\bHSR\b/ },
    { brand: 'Call of Duty', pattern: /CALL[\s_-]*OF[\s_-]*DUTY|\bCODM\b/ },
    { brand: 'Arena of Valor', pattern: /ARENA[\s_-]*OF[\s_-]*VALOR|\bAOV\b/ },
    { brand: 'Honor of Kings', pattern: /HONOR[\s_-]*OF[\s_-]*KINGS|\bHOK\b/ },
    
    { brand: 'Point Blank', pattern: /POINT[\s_-]*BLANK|\bPB\b/ }
];
const HAYBI_DIGIFLAZZ_GAMES = [
    { brand: 'Mobile Legends', pattern: /MOBILE[\s_-]*LEGENDS|\bMLBB\b/ },
    { brand: 'Ragnarok Origin', pattern: /RAGNAROK[\s_-]*ORIGIN|\bROO\b/ },
    { brand: 'Lords Mobile', pattern: /LORDS[^A-Z0-9]*MOBILE/ }
];
function detectHaybiProduct(product) {
    const sku = String(product.kode_produk || product.kode || product.buyer_sku_code || product.id || '');
    const name = String(product.nama_produk || product.nama || product.product_name || product.produk || '');
    const brandInfo = [product.brand, product.operator, product.kategori].filter(Boolean).join(' ');
    const haybiText = (sku + ' ' + name + ' ' + brandInfo).toUpperCase();
    const emoneyMatch = HAYBI_EMONEY_BRANDS.find(item => item.pattern.test(haybiText));
    if (emoneyMatch) return { sku, name, brand: emoneyMatch.brand, productType: 'emoney' };
    const gameMatch = HAYBI_GAME_BRANDS.find(item => item.pattern.test(haybiText));
    if (gameMatch) return { sku, name, brand: gameMatch.brand, productType: 'game' };

    const operatorText = [product.operator, product.brand, product.kategori, sku, name].filter(Boolean).join(' ').toUpperCase();
    const operators = [
        { brand: 'Telkomsel', pattern: /TELKOMSEL|\bTSEL\b/ },
        { brand: 'Indosat', pattern: /INDOSAT|\bISAT\b|IM3/ },
        { brand: 'Axis', pattern: /\bAXIS\b/ },
        { brand: 'Smartfren', pattern: /SMARTFREN|\bSF\b/ },
        { brand: 'Tri', pattern: /\bTRI\b|\bTHREE\b|\b3(?:\s|[-_])/ },
        { brand: 'XL', pattern: /\bXL\b|XL[\s_-]*AXIATA/ },
        { brand: 'by.U', pattern: /BY[\s._-]*U|BYU/ }
    ];
    const operator = operators.find(item => item.pattern.test(operatorText));
    const categoryText = [
        product.kategori, product.category, product.tipe, product.type, product.jenis,
        product.jenis_produk, product.tipe_produk, product.description, product.deskripsi,
        product.keterangan, product.note, product.nama_produk, product.nama, product.product_name, product.produk,
        product.kode_produk, product.kode, product.buyer_sku_code, product.id
    ].filter(Boolean).join(' ').toUpperCase();
    const explicitlyPulsa = /\bPULSA\b/.test(categoryText);
    const packageSignal = /\b(?:DATA|PAKET|INTERNET|KUOTA|COMBO|UNLIMITED|OMG|FREEDOM|YELLOW|HOTROD|AIGO|XTRA|HAPPY|HARIAN|MINGGUAN|BULANAN)\b|\b\d+(?:[.,]\d+)?\s*(?:GB|MB|TB)\b/.test(categoryText);
    if (operator && !explicitlyPulsa && packageSignal) return { sku, name, brand: operator.brand, productType: 'data' };
    return null;
}

function parseHaybiRupiah(value) {
    if (typeof value === 'number') return Math.round(value);
    const normalized = String(value ?? '').trim().replace(/[^0-9.,]/g, '');
    if (!normalized) return NaN;
    if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) return Number(normalized.replace(/\./g, ''));
    if (/^\d{1,3}(?:,\d{3})+$/.test(normalized)) return Number(normalized.replace(/,/g, ''));
    const parsed = Number(normalized.replace(/,/g, '.'));
    return Number.isFinite(parsed) ? Math.round(parsed) : NaN;
}

async function refreshHaybiProducts(force = false) {
    const now = Date.now();
    if (!force && cachedHaybiProducts && now - haybiCacheTimestamp <= CACHE_DURATION) return cachedHaybiProducts;
    const username = String(process.env.HAYBI_USERNAME || '').trim();
    const apiKey = String(process.env.HAYBI_API_KEY || '').trim();
    if (!username || !apiKey) {
        cachedHaybiProducts = [];
        haybiCacheTimestamp = now;
        return [];
    }

    const refId = `PRC-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const sign = crypto.createHash('md5').update(username + apiKey + refId).digest('hex');
    const response = await axios.post(`${HAYBI_BASE_URL}/produk`, {
        username, ref_id: refId, sign
    }, { headers: { 'Content-Type': 'application/json' }, timeout: 15000 });

    const raw = response.data?.data || response.data;
    const rows = Array.isArray(raw) ? raw : (Array.isArray(raw?.produk) ? raw.produk : []);
    const products = rows.map(item => {
        // Filter di server: produk bebas nominal tidak dikirim ke katalog dan tidak lolos validasi checkout.
        if (isHaybiFlexibleNominal(item || {})) return null;
        const detected = detectHaybiProduct(item || {});
        if (!detected) return null;
        const rawCost = item.harga ?? item.price ?? item.selling_price ?? item.hargadasar;
        const cost = parseHaybiRupiah(rawCost);
        if (!Number.isSafeInteger(cost) || cost <= 0 || !detected.name.trim() || !detected.sku.trim()) return null;
        const activeFlag = item.is_active ?? item.aktif;
        const inactive = activeFlag === false || ['false', '0', 'off', 'nonaktif', 'gangguan', 'tidak tersedia'].includes(String(activeFlag ?? item.status ?? '').trim().toLowerCase()) ||
            item.status === false;
        return {
            buyer_sku_code: detected.sku,
            product_name: detected.name.trim(),
            brand: detected.brand,
            product_type: detected.productType,
            supplier: 'haybi',
            cost_price: cost,
            price: calculateMargin(cost),
            buyer_product_status: !inactive,
            is_available: !inactive,
            note: item.keterangan || item.note || 'Tersedia'
        };
    }).filter(Boolean);

    if (!products.length) throw new Error('Haybi tidak mengembalikan produk yang dikenali dengan harga valid.');
    cachedHaybiProducts = products;
    haybiCacheTimestamp = Date.now();
    return products;
}

function isEmoneyBrand(brand) {
    const value = String(brand || '').toUpperCase().replace(/[^A-Z]/g, '');
    return ['GOPAY', 'OVO', 'DANA', 'SHOPEEPAY', 'LINKAJA', 'SAKUKU'].includes(value);
}

function normalizeIndonesianPhoneNumber(value) {
  const raw = String(value || '').trim();
  if (!raw || !/^\+?[0-9\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  return /^08[0-9]{8,11}$/.test(digits) ? digits : null;
}

function isPhoneNumberProduct(product) {
  const brand = String(product?.brand || '');
  return product?.product_type === 'data' || isEmoneyBrand(brand) ||
    /^(TELKOMSEL|INDOSAT|IM3|AXIS|XL|TRI|THREE|SMARTFREN|BY\.?U)$/i.test(brand.trim());
}

function isRobloxBrand(brand) {
    return /\b(?:ROBLOX|ROBUX)\b/i.test(String(brand || ''));
}

function isMagicChessGoGoProduct(product) {
    const descriptor = typeof product === 'string'
        ? product
        : [product?.brand, product?.product_name, product?.nama_produk, product?.name, product?.buyer_sku_code]
            .filter(Boolean).join(' ');
    return /MAGIC[\s_-]*CHESS[\s_-]*GO[\s_-]*GO/i.test(String(descriptor));
}

function isHaybiSupportedProduct(product) {
    return product?.product_type === 'data' || product?.product_type === 'game' ||
        isEmoneyBrand(product?.brand) || isRobloxBrand(product?.brand) || isMagicChessGoGoProduct(product);
}
function isDigiflazzGameProduct(product) {
    const descriptor = [product?.brand, product?.product_name, product?.category, product?.category_name,
        product?.buyer_sku_code].filter(Boolean).join(' ').toUpperCase();
    return HAYBI_GAME_BRANDS.some(item => item.pattern.test(descriptor)) ||
        HAYBI_DIGIFLAZZ_GAMES.some(item => item.pattern.test(descriptor));
}
function isDigiflazzAllowedGame(product) {
    const descriptor = [product?.brand, product?.product_name, product?.category, product?.category_name,
        product?.buyer_sku_code].filter(Boolean).join(' ').toUpperCase();
    return HAYBI_DIGIFLAZZ_GAMES.some(item => item.pattern.test(descriptor));
}

// Produk inquiry internal (bukan barang jual) tidak boleh masuk pricelist publik.
function isInternalInquiryProduct(product) {
    const sku = String(product?.buyer_sku_code || product?.kode_produk || product?.kode || product?.id || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = String(product?.product_name || product?.nama_produk || product?.nama || product?.produk || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    // Tangkap variasi nama/kode inquiry, misalnya "CEK NAMA TOKEN PLN",
    // tanpa menyaring produk token PLN reguler.
    return sku === 'CEKPLN' || /^CEKPLN/.test(sku) ||
        /^CEKNAMA.*PLN/.test(name) || /^PLN.*CEKNAMA/.test(name);
}

// --- KATALOG PRODUK: ML + RAGNAROK DARI DIGIFLAZZ, GAME LAIN DARI HAYBI ---
app.get('/api/products', async (req, res) => {
    try {
        const digiProducts = await refreshDigiflazzProducts();
        // Digiflazz hanya untuk Mobile Legends dan Ragnarok Origin. Game lain dipasok Haybi.
        const digiflazzNonEmoney = digiProducts.filter(product => {
            if (isInternalInquiryProduct(product) || isEmoneyBrand(product.brand) ||
                isRobloxBrand(product.brand) || isMagicChessGoGoProduct(product)) return false;
            return !isDigiflazzGameProduct(product) || isDigiflazzAllowedGame(product);
        });
        let haybiProducts = [];
        try {
            haybiProducts = await refreshHaybiProducts();
        } catch (haybiError) {
            // Gangguan Haybi tidak boleh mematikan katalog Digiflazz yang sudah berjalan.
            console.error('[Haybi] Gagal memuat katalog produk:', haybiError.message);
        }
        // Produk gangguan tetap ditampilkan dengan is_available=false; frontend menonaktifkan pemilihannya.
        return res.json({ data: [...digiflazzNonEmoney, ...haybiProducts].filter(product => !isInternalInquiryProduct(product)) });
    } catch (err) {
        console.error('[Digiflazz] Gagal memuat pricelist:', err.message);
        return res.status(502).json({ message: 'Daftar produk Digiflazz gagal dimuat. Silakan coba lagi.' });
    }
});

// --- FUNGSI CEK TAGIHAN PASCABAYAR (INQUIRY) ---
app.post('/api/inquiry-pasca', async (req, res) => {
    const { sku, targetId } = req.body || {};
    if (typeof sku !== 'string' || !sku.trim() || typeof targetId !== 'string' || !targetId.trim() || targetId.length > 100) {
        return res.status(400).json({ success: false, message: 'SKU atau nomor pelanggan tidak valid.' });
    }
    const user = process.env.DIGIFLAZZ_USERNAME;
    const key = process.env.DIGIFLAZZ_API_KEY;
    
    if (!user || !key) return res.status(500).json({ success: false, message: 'API Key belum diatur' });
    
    const refId = `INQ-${Date.now()}`; 
    const sign = crypto.createHash('md5').update(user + key + refId).digest('hex');

    try {
        const digiRes = await axios.post('https://api.digiflazz.com/v1/transaction', {
            commands: "inq-pasca", 
            username: user,
            buyer_sku_code: sku,
            customer_no: targetId,
            ref_id: refId,
            sign: sign,
            testing: false
        });

        const result = digiRes.data.data;
        if (result && result.status === 'Sukses') {
            const base = Number(result.selling_price);
            if (!Number.isFinite(base) || base <= 0) return res.status(502).json({ success: false, message: 'Harga tagihan dari supplier tidak valid.' });
            const quoteToken = crypto.randomBytes(24).toString('hex');
            const quotePrice = Math.round(base + 2000);
            pascaQuotes.set(quoteToken, { sku: String(sku), targetId: String(targetId), price: quotePrice, costPrice: base, expiresAt: Date.now() + 5 * 60 * 1000 });
            res.json({ success: true, data: result, quoteToken, quotePrice });
        } else {
            res.json({ success: false, message: result?.message || 'Gagal cek tagihan' });
        }
    } catch (err) {
        res.status(500).json({ success: false, message: err.response?.data?.data?.message || err.message });
    }
});


// --- CEK NAMA PLN VIA HAYBI (TANPA PEMBELIAN TOKEN) ---
function parseHaybiPlnResult(result) {
    const sn = String(result?.sn || '').trim();
    const parts = sn.split('/').map(part => part.trim());
    if (parts.length < 4 || !parts[1]) return null;
    return { customerId: parts[0], customerName: parts[1], tariff: parts[2], power: parts.slice(3).join('/') , sn };
}

async function getHaybiPlnStatus(refId) {
    const username = String(process.env.HAYBI_USERNAME || '').trim();
    const apiKey = String(process.env.HAYBI_API_KEY || '').trim();
    const sign = crypto.createHash('md5').update(username + apiKey + refId).digest('hex');
    const response = await axios.post(`${HAYBI_BASE_URL}/cek-status`, {
        username, ref_id: refId, sign
    }, { timeout: 15000 });
    return response.data?.data || response.data || {};
}

app.post('/api/inquiry-pln', async (req, res) => {
    const targetId = String(req.body?.targetId || '').trim();
    if (!/^\d{10,13}$/.test(targetId)) return res.status(400).json({ success: false, message: 'Nomor meter/ID pelanggan PLN harus 10–13 digit.' });
    const username = String(process.env.HAYBI_USERNAME || '').trim();
    const apiKey = String(process.env.HAYBI_API_KEY || '').trim();
    if (!username || !apiKey) return res.status(503).json({ success: false, message: 'Layanan cek nama PLN sedang tidak tersedia.' });
    const refId = `PLN-CEK-${Date.now()}-${crypto.randomBytes(12).toString('hex')}`;
    const sign = crypto.createHash('md5').update(username + apiKey + refId).digest('hex');
    plnInquiryRefs.set(refId, { targetId, expiresAt: Date.now() + 10 * 60 * 1000 });
    try {
        const response = await axios.post(`${HAYBI_BASE_URL}/transaksi`, {
            username, ref_id: refId, sign, produk: 'CEKPLN', no_tujuan: targetId
        }, { timeout: 20000 });
        const result = response.data?.data || response.data || {};
        const status = String(result.status || '').toLowerCase();
        const rc = String(result.rc || '');
        if (status === 'sukses' || status === 'success' || rc === '00') {
            const parsed = parseHaybiPlnResult(result);
            if (!parsed || parsed.customerId !== targetId) return res.status(502).json({ success: false, message: 'Haybi berhasil merespons, tetapi format data pelanggan tidak valid.' });
            const quoteToken = crypto.randomBytes(24).toString('hex');
            plnQuotes.set(quoteToken, { targetId, expiresAt: Date.now() + 5 * 60 * 1000 });
            plnInquiryRefs.delete(refId);
            return res.json({ success: true, ...parsed, quoteToken });
        }
        if (status === 'gagal' || status === 'error' || rc === '02') {
            plnInquiryRefs.delete(refId);
            return res.status(422).json({ success: false, message: result.pesan || result.message || 'Nomor PLN tidak dapat diverifikasi.' });
        }
        return res.status(202).json({ success: false, pending: true, refId, message: 'Pengecekan sedang diproses.' });
    } catch (error) {
        console.error('[Haybi CEKPLN] Gagal mengirim inquiry:', error.response?.status || error.message);
        return res.status(502).json({ success: false, message: 'Haybi belum dapat memproses cek nama PLN. Silakan coba lagi.' });
    }
});

app.post('/api/inquiry-pln/status', async (req, res) => {
    const refId = String(req.body?.refId || '').trim();
    const record = plnInquiryRefs.get(refId);
    if (!record || record.expiresAt < Date.now()) {
        plnInquiryRefs.delete(refId);
        return res.status(404).json({ success: false, message: 'Sesi cek nama PLN kedaluwarsa. Silakan cek ulang.' });
    }
    try {
        const result = await getHaybiPlnStatus(refId);
        const status = String(result.status || '').toLowerCase();
        const rc = String(result.rc || '');
        if (status === 'sukses' || status === 'success' || rc === '00') {
            const parsed = parseHaybiPlnResult(result);
            if (!parsed || parsed.customerId !== record.targetId) return res.status(502).json({ success: false, message: 'Data pelanggan dari Haybi tidak valid.' });
            const quoteToken = crypto.randomBytes(24).toString('hex');
            plnQuotes.set(quoteToken, { targetId: record.targetId, expiresAt: Date.now() + 5 * 60 * 1000 });
            plnInquiryRefs.delete(refId);
            return res.json({ success: true, ...parsed, quoteToken });
        }
        if (status === 'gagal' || status === 'error' || rc === '02') {
            plnInquiryRefs.delete(refId);
            return res.status(422).json({ success: false, message: result.pesan || result.message || 'Nomor PLN tidak dapat diverifikasi.' });
        }
        return res.status(202).json({ success: false, pending: true, refId, message: 'Pengecekan masih berlangsung.' });
    } catch (error) {
        console.error('[Haybi CEKPLN] Gagal cek status:', error.response?.status || error.message);
        return res.status(502).json({ success: false, message: 'Belum dapat mengambil status cek nama dari Haybi.' });
    }
});

// --- FITUR AUTO-POLLING CEK STATUS REALTIME (Digiflazz dan Haybi) ---
// --- PEMULIHAN RIWAYAT TRANSAKSI DENGAN OTP EMAIL ---
const transactionOtpFile = path.join(__dirname, 'transaction_otp.json');
function readTransactionOtpStore() {
    try {
        if (!fs.existsSync(transactionOtpFile)) return { challenges: {}, rates: {} };
        const data = JSON.parse(fs.readFileSync(transactionOtpFile, 'utf8'));
        return { challenges: data.challenges || {}, rates: data.rates || {} };
    } catch (_) {
        return { challenges: {}, rates: {} };
    }
}
function saveTransactionOtpStore(store) {
    const temp = transactionOtpFile + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(temp, transactionOtpFile);
}
function transactionOtpSecret() {
    return process.env.OTP_SECRET || process.env.RESEND_API_KEY || '';
}
function transactionOtpHash(value) {
    return crypto.createHmac('sha256', transactionOtpSecret()).update(String(value)).digest('hex');
}
function cleanTransactionOtpStore(store, now) {
    for (const [key, value] of Object.entries(store.challenges)) {
        if (!value || Number(value.expires_at || 0) < now - 3600000) delete store.challenges[key];
    }
    for (const [key, value] of Object.entries(store.rates)) {
        if (!value || Number(value.updated_at || 0) < now - 86400000) delete store.rates[key];
    }
}
function publicOtpTransactions(matches) {
    return matches.map(t => ({
        order_id: t.order_id,
        target_id: t.target_id,
        product_name: t.product_name,
        amount: t.amount,
        status: t.status,
        sn: t.status === 'SUKSES'
            ? (t.sn || (t.is_digital ? 'Produk berhasil diproses. Periksa email konfirmasi pembelian.' : '-'))
            : (t.status === 'UNPAID' ? 'Menunggu pembayaran. Selesaikan pembayaran untuk menerima produk.' : '-'),
        created_at: t.created_at,
        hotel_order: Boolean(t.hotel_order),
        payment_status: t.payment_status || null,
        invoice_email_sent_at: t.invoice_email_sent_at || null,
        identifier_lookup: true
    }));
}
app.post('/api/transactions/otp/request', async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
            return res.status(200).json({ success: true, message: 'Jika email cocok dengan transaksi, kode verifikasi akan dikirim. Periksa kotak masuk dan folder spam.' });
        }
        const secret = transactionOtpSecret();
        const resendKey = process.env.RESEND_API_KEY;
        if (!secret || !resendKey) return res.status(503).json({ message: 'Layanan verifikasi email sementara tidak tersedia. Silakan hubungi CS.' });

        const now = Date.now();
        const store = readTransactionOtpStore();
        cleanTransactionOtpStore(store, now);
        const emailKey = transactionOtpHash('email:' + email);
        const ipKey = transactionOtpHash('ip:' + String(req.ip || req.socket?.remoteAddress || 'unknown'));
        const emailRateKey = 'email:' + emailKey;
        const ipRateKey = 'ip:' + ipKey;
        const emailRate = store.rates[emailRateKey] || { times: [], updated_at: now };
        const ipRate = store.rates[ipRateKey] || { times: [], updated_at: now };
        emailRate.times = (emailRate.times || []).filter(t => now - Number(t) < 900000);
        ipRate.times = (ipRate.times || []).filter(t => now - Number(t) < 900000);
        const previousChallenge = store.challenges[emailKey];
        if (emailRate.times.length >= 3 || ipRate.times.length >= 10 ||
            (previousChallenge && now - Number(previousChallenge.sent_at || 0) < 60000)) {
            return res.status(429).json({ message: 'Terlalu banyak permintaan kode. Tunggu sebentar sebelum mencoba lagi.' });
        }

        emailRate.times.push(now);
        ipRate.times.push(now);
        emailRate.updated_at = ipRate.updated_at = now;
        store.rates[emailRateKey] = emailRate;
        store.rates[ipRateKey] = ipRate;

        const digitalMatches = readDB().filter(t =>
            String(t.target_id || '').trim().toLowerCase() === email && t.is_digital === true
        );
        const hotelMatches = readHotelOrders().filter(order =>
            String(order.holder?.email || '').trim().toLowerCase() === email
        ).map(order => ({
            order_id: 'HT-' + String(order.token || '').toLowerCase(),
            customer_email: email,
            target_id: order.hotel?.name || 'Hotel',
            product_name: 'Hotel - ' + String(order.hotel?.name || 'Reservasi Hotel'),
            amount: Number(order.amount || 0),
            status: ['CONFIRMED'].includes(String(order.status || '').toUpperCase()) ? 'SUKSES'
                : ['CANCELLED', 'FAILED', 'REJECTED'].includes(String(order.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
            payment_status: order.paymentStatus || 'PAID',
            sn: order.status === 'CONFIRMED'
                ? 'Booking ID: ' + String(order.booking?.bookingId || '-') + '\\nKode konfirmasi: ' + String(order.booking?.hotelConfirmationCode || '-') + '\\nCheck-in: ' + String(order.stay?.checkin || '-') + '\\nCheck-out: ' + String(order.stay?.checkout || '-')
                : 'Status reservasi: ' + String(order.status || 'DIPROSES'),
            created_at: order.createdAt,
            hotel_order: true,
            invoice_email_sent_at: order.invoiceEmailSentAt || null
        }));
        const flightMatches = readFlightOrders().filter(order =>
            String(order.contact?.email || '').trim().toLowerCase() === email
        ).map(order => ({
            order_id: order.orderId, customer_email: email,
            target_id: [order.journey?.segments?.[0]?.originCode, order.journey?.segments?.slice(-1)[0]?.destinationCode].filter(Boolean).join(' → ') || 'Penerbangan',
            product_name: 'Pesawat - ' + ([order.journey?.segments?.[0]?.originCode, order.journey?.segments?.slice(-1)[0]?.destinationCode].filter(Boolean).join(' → ') || 'Tiket Pesawat'),
            amount: Number(order.amount || 0),
            status: String(order.status || '').toUpperCase() === 'CONFIRMED' ? 'SUKSES' : ['FAILED','REJECTED'].includes(String(order.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
            payment_status: order.paymentStatus || 'PENDING',
            sn: 'Booking ID: ' + String(order.booking?.bookingId || '-') + '\\nBooking reference: ' + String(order.booking?.bookingRef || '-') + '\\nPNR: ' + (Array.isArray(order.booking?.airlineLocators) ? order.booking.airlineLocators.map(x => x.airlinePnr).filter(Boolean).join(', ') : '-') + '\\nStatus: ' + String(order.status || 'DIPROSES'),
            created_at: order.createdAt, flight_order: true
        }));
        const matches = [...digitalMatches, ...hotelMatches, ...flightMatches];
        if (matches.length) {
            const code = String(crypto.randomInt(100000, 1000000));
            store.challenges[emailKey] = {
                code_hash: transactionOtpHash('code:' + email + ':' + code),
                expires_at: now + 10 * 60 * 1000,
                sent_at: now,
                attempts: 0
            };
            saveTransactionOtpStore(store);
            const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2937">
                <h2 style="color:#111827">Verifikasi Riwayat Transaksi TwidyShop</h2>
                <p>Gunakan kode berikut untuk membuka riwayat transaksi dengan email ini:</p>
                <div style="font-size:32px;font-weight:800;letter-spacing:8px;padding:18px;background:#f3f4f6;border-radius:10px;text-align:center">${code}</div>
                <p>Kode berlaku selama 10 menit dan hanya dapat digunakan sekali.</p>
                <p style="font-size:12px;color:#6b7280">Jika kamu tidak meminta kode ini, abaikan email ini. Jangan bagikan kode kepada siapa pun.</p>
                <strong>TWIDY SHOP</strong></div>`;
            try {
                await axios.post('https://api.resend.com/emails', {
                    from: 'Twidy Shop <noreply@twidyshop.my.id>',
                    to: email,
                    subject: 'Kode Verifikasi Riwayat Transaksi TwidyShop',
                    html
                }, { headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' }, timeout: 15000 });
            } catch (error) {
                delete store.challenges[emailKey];
                saveTransactionOtpStore(store);
                console.error('[Transaction OTP] Gagal mengirim email:', error.message);
                return res.status(503).json({ message: 'Email verifikasi belum dapat dikirim. Silakan coba lagi nanti atau hubungi CS.' });
            }
        } else {
            saveTransactionOtpStore(store);
        }
        return res.status(200).json({
            success: true,
            message: 'Jika email cocok dengan transaksi, kode verifikasi akan dikirim. Periksa kotak masuk dan folder spam.'
        });
    } catch (error) {
        console.error('[Transaction OTP] Request error:', error.message);
        return res.status(500).json({ message: 'Terjadi kesalahan. Silakan coba lagi.' });
    }
});

app.post('/api/transactions/otp/verify', (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const code = String(req.body?.code || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
            return res.status(400).json({ message: 'Kode verifikasi tidak valid atau sudah kedaluwarsa.' });
        }
        if (!transactionOtpSecret()) return res.status(503).json({ message: 'Layanan verifikasi sementara tidak tersedia.' });
        const now = Date.now();
        const store = readTransactionOtpStore();
        cleanTransactionOtpStore(store, now);
        const emailKey = transactionOtpHash('email:' + email);
        const challenge = store.challenges[emailKey];
        if (!challenge || Number(challenge.expires_at || 0) < now || Number(challenge.attempts || 0) >= 5) {
            delete store.challenges[emailKey];
            saveTransactionOtpStore(store);
            return res.status(400).json({ message: 'Kode verifikasi tidak valid atau sudah kedaluwarsa.' });
        }
        challenge.attempts = Number(challenge.attempts || 0) + 1;
        const expected = Buffer.from(String(challenge.code_hash || ''), 'hex');
        const actual = Buffer.from(transactionOtpHash('code:' + email + ':' + code), 'hex');
        const valid = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
        if (!valid) {
            if (challenge.attempts >= 5) delete store.challenges[emailKey];
            else store.challenges[emailKey] = challenge;
            saveTransactionOtpStore(store);
            return res.status(400).json({ message: 'Kode verifikasi tidak valid atau sudah kedaluwarsa.' });
        }
        delete store.challenges[emailKey];
        saveTransactionOtpStore(store);
        const digitalMatches = readDB()
            .filter(t => String(t.target_id || '').trim().toLowerCase() === email && t.is_digital === true);
        const hotelMatches = readHotelOrders()
            .filter(order => String(order.holder?.email || '').trim().toLowerCase() === email)
            .map(order => ({
                order_id: 'HT-' + String(order.token || '').toLowerCase(),
                customer_email: email,
                target_id: order.hotel?.name || 'Hotel',
                product_name: 'Hotel - ' + String(order.hotel?.name || 'Reservasi Hotel'),
                amount: Number(order.amount || 0),
                status: String(order.status || '').toUpperCase() === 'CONFIRMED' ? 'SUKSES'
                    : ['CANCELLED', 'FAILED', 'REJECTED'].includes(String(order.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
                payment_status: order.paymentStatus || 'PAID',
                sn: String(order.status || '').toUpperCase() === 'CONFIRMED'
                    ? 'Booking ID: ' + String(order.booking?.bookingId || '-') + '\\nKode konfirmasi: ' + String(order.booking?.hotelConfirmationCode || '-') + '\\nCheck-in: ' + String(order.stay?.checkin || '-') + '\\nCheck-out: ' + String(order.stay?.checkout || '-')
                    : 'Status reservasi: ' + String(order.status || 'DIPROSES'),
                created_at: order.createdAt,
                hotel_order: true,
                invoice_email_sent_at: order.invoiceEmailSentAt || null
            }));
        const flightMatches = readFlightOrders()
            .filter(order => String(order.contact?.email || '').trim().toLowerCase() === email)
            .map(order => ({
                order_id: order.orderId, customer_email: email,
                target_id: [order.journey?.segments?.[0]?.originCode, order.journey?.segments?.slice(-1)[0]?.destinationCode].filter(Boolean).join(' → ') || 'Penerbangan',
                product_name: 'Pesawat - ' + ([order.journey?.segments?.[0]?.originCode, order.journey?.segments?.slice(-1)[0]?.destinationCode].filter(Boolean).join(' → ') || 'Tiket Pesawat'),
                amount: Number(order.amount || 0),
                status: String(order.status || '').toUpperCase() === 'CONFIRMED' ? 'SUKSES' : ['FAILED','REJECTED'].includes(String(order.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
                payment_status: order.paymentStatus || 'PENDING',
                sn: 'Booking ID: ' + String(order.booking?.bookingId || '-') + '\\nBooking reference: ' + String(order.booking?.bookingRef || '-') + '\\nPNR: ' + (Array.isArray(order.booking?.airlineLocators) ? order.booking.airlineLocators.map(x => x.airlinePnr).filter(Boolean).join(', ') : '-') + '\\nStatus: ' + String(order.status || 'DIPROSES'),
                created_at: order.createdAt, flight_order: true
            }));
        const matches = [...digitalMatches, ...hotelMatches, ...flightMatches]
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
            .slice(0, 20);
        return res.status(200).json(publicOtpTransactions(matches).map((item, index) => {
            const source = matches[index];
            return { ...item, customer_email: source.customer_email || email, hotel_order: Boolean(source.hotel_order), flight_order: Boolean(source.flight_order), payment_status: source.payment_status || null };
        }));
    } catch (error) {
        console.error('[Transaction OTP] Verify error:', error.message);
        return res.status(500).json({ message: 'Terjadi kesalahan. Silakan coba lagi.' });
    }
});

app.get('/api/transactions', async (req, res) => {
    try {
        let db = readDB();
        let needsSave = false;
        
        // AUTO SYNC: cek transaksi diproses dan transaksi sukses yang SN-nya belum diterima.
        const requestedOrderId = String(req.query.orderId || '');
        const adminRequest = isAdmin(req);
        const now = Date.now();
        const pendingTrx = db.filter(t => {
            if (t.is_digital || !['digiflazz', 'haybi'].includes(t.supplier)) return false;
            const waitingForSn = t.status === 'SUKSES' && isMissingSupplierSn(t.sn);
            const stillProcessing = t.status === 'DIPROSES';
            const selected = adminRequest || (requestedOrderId && t.order_id === requestedOrderId);
            const checkedAt = Number(t.sn_last_checked_at || 0);
            return selected && (stillProcessing || waitingForSn) && now - checkedAt >= 30000;
        }).slice(-5);
        if (pendingTrx.length > 0) {
            await Promise.all(pendingTrx.map(async (trx) => {
                try {
                    if (!trx.product_code || !trx.order_id) return;
                    trx.sn_last_checked_at = Date.now();
                    needsSave = true;
                    if (trx.supplier === 'haybi') {
                        const username = process.env.HAYBI_USERNAME;
                        const apiKey = process.env.HAYBI_API_KEY;
                        if (!username || !apiKey) return;
                        const sign = crypto.createHash('md5').update(username + apiKey + trx.order_id).digest('hex');
                        const checkRes = await axios.post(`${HAYBI_BASE_URL}/cek-status`, {
                            username, ref_id: trx.order_id, sign
                        }, { timeout: 15000 });
                        const result = checkRes.data?.data || checkRes.data || {};
                        const status = String(result.status || '').toLowerCase();
                        const rc = String(result.rc || '');
                        const supplierSn = String(result.sn || result.pesan || result.message || '').trim();
                        if (status === 'sukses' || status === 'success' || rc === '00') {
                            trx.status = 'SUKSES';
                            if (supplierSn) trx.sn = supplierSn;
                            needsSave = true;
                        } else if (status === 'gagal' || status === 'error' || rc === '02') {
                            trx.status = 'GAGAL';
                            if (supplierSn) trx.sn = supplierSn;
                            else if (isMissingSupplierSn(trx.sn)) trx.sn = 'Transaksi gagal';
                            needsSave = true;
                        } else if (status === 'pending' || status === 'proses' || status === 'processing') {
                            trx.status = 'DIPROSES';
                            if (supplierSn) trx.sn = supplierSn;
                            needsSave = true;
                        }
                        return;
                    }
                    if (trx.supplier !== 'digiflazz') return;
                    const user = process.env.DIGIFLAZZ_USERNAME;
                    const key = process.env.DIGIFLAZZ_API_KEY;
                    if (!user || !key) return;
                    const sign = crypto.createHash('md5').update(user + key + trx.order_id).digest('hex');
                    const payload = {
                        username: user,
                        buyer_sku_code: trx.product_code,
                        customer_no: trx.target_id,
                        ref_id: trx.order_id,
                        sign
                    };
                    if (trx.is_pasca) payload.commands = 'pay-pasca';
                    const checkRes = await axios.post('https://api.digiflazz.com/v1/transaction', payload, { timeout: 15000 });
                    const result = checkRes.data?.data;
                    if (!result || !result.status) return;
                    const status = String(result.status).toLowerCase();
                    const supplierSn = getSupplierSn(result);
                    if (status === 'sukses') {
                        trx.status = 'SUKSES';
                        if (supplierSn) trx.sn = supplierSn;
                        needsSave = true;
                    } else if (status === 'gagal') {
                        trx.status = 'GAGAL';
                        if (supplierSn) trx.sn = supplierSn;
                        else if (isMissingSupplierSn(trx.sn)) trx.sn = 'Transaksi gagal';
                        needsSave = true;
                    } else if (status === 'pending' || status === 'proses') {
                        trx.status = 'DIPROSES';
                        if (supplierSn) trx.sn = supplierSn;
                        needsSave = true;
                    }
                } catch (err) {
                    console.error(`[${trx.supplier || 'Supplier'}] Gagal sinkron status/SN transaksi:`, err.message);
                }
            }));
            if (needsSave) saveDB(db);
            for (const trx of pendingTrx) if (['SUKSES', 'GAGAL'].includes(String(trx.status || '').toUpperCase())) await sendFinalTransactionEmail(trx);
        }
        if (adminRequest) return res.status(200).json(db.reverse());

        // Pencarian berdasarkan email/nomor tujuan tanpa OTP dinonaktifkan.
        // Email pemulihan harus melalui endpoint OTP; nomor HP diarahkan ke CS.
        const identifier = String(req.query.identifier || '').trim();
        if (identifier) {
            return res.status(403).json({ message: 'Untuk keamanan, verifikasi email diperlukan. Jika menggunakan nomor HP, silakan hubungi CS.' });
        }

        if (requestedOrderId && /^FL-[A-F0-9]{10}$/i.test(requestedOrderId)) {
            const flightOrder = readFlightOrders().find(item => String(item.orderId || '').toUpperCase() === requestedOrderId.toUpperCase());
            if (!flightOrder) return res.status(404).json({ message: 'Transaksi pesawat tidak ditemukan.' });
            const journey = flightOrder.booking?.journey || flightOrder.journey || {};
            const segments = Array.isArray(journey.segments) ? journey.segments : [];
            const route = [segments[0]?.originCode, segments.slice(-1)[0]?.destinationCode].filter(Boolean).join(' → ') || 'Penerbangan';
            const locators = Array.isArray(flightOrder.booking?.airlineLocators) ? flightOrder.booking.airlineLocators.map(x => x.airlinePnr).filter(Boolean).join(', ') : '';
            return res.status(200).json([{
                order_id: flightOrder.orderId, customer_email: flightOrder.contact?.email || '',
                target_id: route, product_name: 'Pesawat - ' + route, amount: Number(flightOrder.amount || 0),
                status: String(flightOrder.status || '').toUpperCase() === 'CONFIRMED' ? 'SUKSES' : ['FAILED','REJECTED'].includes(String(flightOrder.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
                payment_status: flightOrder.paymentStatus || 'PENDING',
                sn: 'Booking ID: ' + String(flightOrder.booking?.bookingId || '-') + '\\nBooking reference: ' + String(flightOrder.booking?.bookingRef || '-') + '\\nPNR: ' + (locators || '-') + '\\nStatus: ' + String(flightOrder.status || 'DIPROSES'),
                created_at: flightOrder.createdAt, flight_order: true, order_token: flightOrder.token
            }]);
        }
        if (requestedOrderId && /^HT-[A-F0-9]{10}$/i.test(requestedOrderId)) {
            const hotelOrder = readHotelOrders().find(item => hotelPublicOrderId(item) === requestedOrderId.toUpperCase());
            if (!hotelOrder) return res.status(404).json({ message: 'Transaksi hotel tidak ditemukan.' });
            if (hotelOrder.status === 'CONFIRMED') await sendHotelInvoiceEmail(hotelOrder);
            return res.status(200).json([{
                order_id: hotelPublicOrderId(hotelOrder), customer_email: hotelOrder.holder?.email || '',
                target_id: hotelOrder.hotel?.name || 'Hotel', product_name: 'Hotel - ' + String(hotelOrder.hotel?.name || 'Reservasi Hotel'),
                amount: Number(hotelOrder.amount || 0),
                status: hotelOrder.status === 'CONFIRMED' ? 'SUKSES' : ['CANCELLED','CANCELLED_WITH_CHARGES'].includes(String(hotelOrder.status || '').toUpperCase()) ? 'DIBATALKAN' : ['FAILED','REJECTED'].includes(String(hotelOrder.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
                payment_status: hotelOrder.paymentStatus || 'PENDING',
                sn: hotelOrder.status === 'CONFIRMED'
                    ? 'TwidyShop Order ID: ' + hotelPublicOrderId(hotelOrder) + '\\nBooking ID Nuitee: ' + String(hotelOrder.booking?.bookingId || '-') + '\\nKode konfirmasi: ' + String(hotelOrder.booking?.hotelConfirmationCode || '-') + '\\nCheck-in: ' + String(hotelOrder.stay?.checkin || '-') + '\\nCheck-out: ' + String(hotelOrder.stay?.checkout || '-')
                    : 'Status reservasi: ' + String(hotelOrder.status || 'DIPROSES'),
                created_at: hotelOrder.createdAt, hotel_order: true
            }]);
        }
        if (requestedOrderId && /^HT-[a-f0-9]{48}$/i.test(requestedOrderId)) {
            const hotelToken = requestedOrderId.slice(3).toLowerCase();
            const hotelOrder = readHotelOrders().find(item => item.token === hotelToken);
            if (!hotelOrder) return res.status(404).json({ message: 'Transaksi hotel tidak ditemukan.' });
            if (hotelOrder.status === 'CONFIRMED') await sendHotelInvoiceEmail(hotelOrder);
            return res.status(200).json([{
                order_id: hotelPublicOrderId(hotelOrder),
                customer_email: hotelOrder.holder?.email || '',
                target_id: hotelOrder.hotel?.name || 'Hotel',
                product_name: 'Hotel - ' + String(hotelOrder.hotel?.name || 'Reservasi Hotel'),
                amount: Number(hotelOrder.amount || 0),
                status: hotelOrder.status === 'CONFIRMED' ? 'SUKSES' : ['CANCELLED','CANCELLED_WITH_CHARGES'].includes(String(hotelOrder.status || '').toUpperCase()) ? 'DIBATALKAN' : ['FAILED','REJECTED'].includes(String(hotelOrder.status || '').toUpperCase()) ? 'GAGAL' : 'DIPROSES',
                payment_status: hotelOrder.paymentStatus || 'PENDING',
                sn: ['CANCELLED','CANCELLED_WITH_CHARGES'].includes(String(hotelOrder.status || '').toUpperCase())
                    ? 'Reservasi dibatalkan: ' + String(hotelOrder.status) + '\\nBiaya pembatalan: ' + String(hotelOrder.cancellation?.cancellationFee ?? '-') + ' ' + String(hotelOrder.cancellation?.currency || hotelOrder.currency || 'IDR') + '\\nRefund: ' + String(hotelOrder.cancellation?.refundAmount ?? '-') + ' ' + String(hotelOrder.cancellation?.currency || hotelOrder.currency || 'IDR') + '\\nStatus refund: ' + String(hotelOrder.refundStatus || 'Periksa Nuitee')
                    : hotelOrder.status === 'CONFIRMED'
                    ? 'Booking ID: ' + String(hotelOrder.booking?.bookingId || '-') + '\\nKode konfirmasi: ' + String(hotelOrder.booking?.hotelConfirmationCode || '-') + '\\nCheck-in: ' + String(hotelOrder.stay?.checkin || '-') + '\\nCheck-out: ' + String(hotelOrder.stay?.checkout || '-')
                    : 'Status reservasi: ' + String(hotelOrder.status || 'DIPROSES'),
                created_at: hotelOrder.createdAt,
                hotel_order: true
            }]);
        }
        if (requestedOrderId) {
            const receiptCandidate = db.find(t => t.order_id === requestedOrderId && ['SUKSES', 'GAGAL'].includes(String(t.status || '').toUpperCase()) && !t.receipt_email_sent_at);
            if (receiptCandidate) await sendFinalTransactionEmail(receiptCandidate);
            if (!/^TW-\d+-[a-f0-9]{16}$/i.test(requestedOrderId)) return res.status(404).json({ message: 'Transaksi tidak ditemukan.' });
            const found = db.find(t => t.order_id === requestedOrderId);
            return found ? res.status(200).json([found]) : res.status(404).json({ message: 'Transaksi tidak ditemukan.' });
        }
        return res.status(401).json({ message: 'Gunakan Order ID atau nomor tujuan untuk mengecek transaksi.' });
    } catch (e) {
        return res.status(500).json({ message: 'Error Database' });
    }
});

// Endpoint Checkout & Buat Transaksi Midtrans
app.post('/api/checkout', checkoutAbuseGuard, async (req, res) => {
  try {
    const body = req.body || {};
    const { targetId, serverId, isDigital, isPasca, cartItems, quoteToken } = body;
    if (typeof targetId !== 'string' || !targetId.trim() || targetId.length > 100) return res.status(400).json({ message: 'Nomor tujuan atau email tidak valid.' });
    const customerEmail = String(body.email || (isDigital ? targetId : '') || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || customerEmail.length > 160) return res.status(400).json({ message: 'Email wajib diisi dengan format yang valid untuk bukti transaksi.' });
    if (String(process.env.CHECKOUT_ENABLED || '').toLowerCase() !== 'true') return res.status(503).json({ message: 'Checkout sementara dinonaktifkan demi keamanan. Hubungi admin.' });
    if (!process.env.MIDTRANS_SERVER_KEY || !process.env.MIDTRANS_CLIENT_KEY) return res.status(503).json({ message: 'Pembayaran sedang dinonaktifkan: konfigurasi Midtrans belum lengkap.' });
    const orderId = `TW-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    let checkoutTargetId = targetId.trim();
    let fullTarget = serverId ? `${checkoutTargetId}${String(serverId).trim()}` : checkoutTargetId;
    let amount = 0, originalProductName = '', itemDetails = [], finalProductCode = '', finalSupplier = 'digiflazz', finalCustomNominal = null, finalCartItems = null, finalCostPrice = null;
    let plnQuoteTokenToConsume = null;
    if (isDigital === true) {
      if (!Array.isArray(cartItems) || cartItems.length < 1 || cartItems.length > 20) return res.status(400).json({ message: 'Keranjang produk digital tidak valid.' });
      const catalog = readDigitalDB();
      const authoritativeItems = [];
      for (const requested of cartItems) {
        const item = catalog.find(p => p.id && String(p.id) === String(requested && requested.id));
        if (!item || !Number.isSafeInteger(Number(item.price)) || Number(item.price) <= 0 || !item.downloadUrl || item.downloadUrl === '#') return res.status(400).json({ message: 'Ada produk digital yang sudah tidak tersedia. Muat ulang halaman dan coba lagi.' });
        authoritativeItems.push({ id: item.id, name: item.name, price: Number(item.price), costPrice: item.costPrice !== null && item.costPrice !== undefined && item.costPrice !== '' && Number.isSafeInteger(Number(item.costPrice)) && Number(item.costPrice) >= 0 ? Number(item.costPrice) : null, downloadUrl: item.downloadUrl });
      }
      amount = authoritativeItems.reduce((sum, item) => sum + item.price, 0);
      finalCostPrice = authoritativeItems.every(item => item.costPrice !== null) ? authoritativeItems.reduce((sum, item) => sum + item.costPrice, 0) : null;
      originalProductName = `Pembelian ${authoritativeItems.length} Produk Digital`;
      finalProductCode = 'DIGI-MULTI'; finalSupplier = 'digital'; finalCartItems = authoritativeItems;
      itemDetails = authoritativeItems.map(item => ({ id: String(item.id).substring(0, 50), price: item.price, quantity: 1, name: String(item.name || 'Produk Digital').replace(/[\[\]]/g, '').substring(0, 50) }));
    } else if (isPasca === true) {
      const quote = pascaQuotes.get(String(quoteToken || ''));
      if (!quote || quote.expiresAt < Date.now() || quote.targetId !== targetId.trim() || quote.sku !== String(body.productCode || '')) return res.status(400).json({ message: 'Kutipan tagihan kedaluwarsa atau tidak cocok. Silakan cek tagihan lagi.' });
      pascaQuotes.delete(String(quoteToken));
      amount = quote.price; finalCostPrice = Number.isSafeInteger(Number(quote.costPrice)) ? Number(quote.costPrice) : null; originalProductName = 'Pembayaran Tagihan Pascabayar'; finalProductCode = quote.sku; finalSupplier = 'digiflazz';
      itemDetails = [{ id: finalProductCode.substring(0, 50), price: amount, quantity: 1, name: originalProductName }];
    } else {
      const requestedCode = String(body.productCode || '');
      const requestedSupplier = String(body.supplier || 'digiflazz');
      if (!requestedCode || !['digiflazz', 'haybi'].includes(requestedSupplier)) return res.status(400).json({ message: 'Produk atau supplier tidak valid.' });
      let product;
      if (requestedSupplier === 'haybi') {
        if (!process.env.HAYBI_USERNAME || !process.env.HAYBI_API_KEY) return res.status(503).json({ message: 'Provider Haybi sedang tidak tersedia.' });
        try {
          const haybiProducts = await refreshHaybiProducts(true);
          product = haybiProducts.find(p => String(p.buyer_sku_code) === requestedCode && p.supplier === 'haybi' && p.buyer_product_status !== false);
        } catch (refreshError) {
          console.error('[Checkout] Gagal memperbarui pricelist Haybi:', refreshError.message);
          return res.status(503).json({ message: 'Harga produk Haybi sedang tidak dapat diperbarui. Silakan coba lagi.' });
        }
        if (!product || !isHaybiSupportedProduct(product)) return res.status(400).json({ message: 'Produk Haybi tidak ditemukan atau tidak tersedia. Muat ulang halaman.' });
      } else {
        let checkoutProducts;
        try {
          checkoutProducts = await refreshDigiflazzProducts();
        } catch (refreshError) {
          console.error('[Checkout] Gagal memperbarui pricelist Digiflazz:', refreshError.message);
          return res.status(503).json({ message: 'Harga produk sedang tidak dapat diperbarui. Silakan coba lagi beberapa saat.' });
        }
        product = checkoutProducts.find(p => String(p.buyer_sku_code || '') === requestedCode &&
            String(p.supplier || '') === 'digiflazz' && isDigiflazzProductActive(p) &&
            !isEmoneyBrand(p.brand) && !isRobloxBrand(p.brand) && !isMagicChessGoGoProduct(p) &&
            (!isDigiflazzGameProduct(p) || isDigiflazzAllowedGame(p)));
        if (!product) return res.status(400).json({ message: 'Produk tidak ditemukan atau supplier tidak cocok. Muat ulang halaman.' });
      }
      if (isPhoneNumberProduct(product)) {
        const normalizedPhone = normalizeIndonesianPhoneNumber(checkoutTargetId);
        if (!normalizedPhone) return res.status(400).json({ message: 'Nomor HP tidak valid. Gunakan format 08xxxxxxxxxx atau +62 8xxxxxxxxxx.' });
        checkoutTargetId = normalizedPhone;
        fullTarget = serverId ? `${checkoutTargetId}${String(serverId).trim()}` : checkoutTargetId;
      }
      if (requestedSupplier === 'digiflazz' && /\bPLN\b/i.test(`${product.brand || ''} ${product.product_name || ''}`)) {
        const token = String(body.plnQuoteToken || '');
        const quote = plnQuotes.get(token);
        if (!quote || quote.expiresAt < Date.now() || quote.targetId !== targetId.trim()) {
          return res.status(400).json({ message: 'Silakan cek nama PLN terlebih dahulu untuk nomor pelanggan ini.' });
        }
        plnQuoteTokenToConsume = token;
      }
      if (body.customNominal !== undefined && body.customNominal !== null && body.customNominal !== '') {
        const nominal = Number(body.customNominal);
        if (requestedSupplier !== 'digiflazz' || !String(product.product_name || '').toLowerCase().includes('bebas nominal') || !Number.isSafeInteger(nominal) || nominal < 1000 || nominal > 1000000) return res.status(400).json({ message: 'Nominal bebas tidak valid untuk produk ini.' });
        finalCustomNominal = nominal;
        finalCostPrice = nominal;
        amount = nominal + Math.max(200, Math.min(500, Math.round(nominal * 0.01)));
      } else {
        amount = Number(product.price);
        finalCostPrice = Number.isSafeInteger(Number(product.cost_price)) ? Number(product.cost_price) : null;
      }
      if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(400).json({ message: 'Harga produk tidak valid.' });
      originalProductName = `${product.brand ? product.brand + ' - ' : ''}${product.product_name || 'Produk'}`.substring(0, 120);
      finalProductCode = requestedCode; finalSupplier = requestedSupplier;
      itemDetails = [{ id: requestedCode.substring(0, 50), price: amount, quantity: 1, name: originalProductName.replace(/[\[\]]/g, '').substring(0, 50) }];
    }
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) return res.status(400).json({ message: 'Total pembayaran tidak valid.' });
    const parameter = {
      transaction_details: { order_id: orderId, gross_amount: amount },
      item_details: itemDetails,
      customer_details: { first_name: 'Pelanggan', last_name: 'TwidyShop', email: customerEmail }
    };

    let paymentResponse;
    let qrCodeUrl = '';
    const directQrisEnabled = String(process.env.MIDTRANS_DIRECT_QRIS || '').toLowerCase() === 'true';
    if (directQrisEnabled) {
      const acquirer = String(process.env.MIDTRANS_QRIS_ACQUIRER || 'gopay').toLowerCase();
      if (!['gopay', 'airpay shopee'].includes(acquirer)) {
        return res.status(503).json({ message: 'Konfigurasi acquirer QRIS tidak valid.' });
      }
      const serverKey = process.env.MIDTRANS_SERVER_KEY;
      const chargeRes = await axios.post('https://api.midtrans.com/v2/charge', {
        payment_type: 'qris',
        transaction_details: parameter.transaction_details,
        item_details: parameter.item_details,
        customer_details: parameter.customer_details,
        qris: { acquirer }
      }, {
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'Authorization': 'Basic ' + Buffer.from(serverKey + ':').toString('base64')
        },
        timeout: 20000
      });
      paymentResponse = chargeRes.data || {};
      const qrAction = Array.isArray(paymentResponse.actions)
        ? paymentResponse.actions.find(action => action && action.name === 'generate-qr-code')
          || paymentResponse.actions.find(action => action && action.name === 'generate-qr-code-v2')
        : null;
      if (String(paymentResponse.status_code) !== '201' || paymentResponse.transaction_status !== 'pending' || !qrAction?.url) {
        console.error('[Midtrans QRIS] Respons charge tidak lengkap:', paymentResponse.status_message || paymentResponse.status_code);
        return res.status(502).json({ message: 'Midtrans belum berhasil membuat QRIS. Silakan coba lagi.' });
      }
      const qrUrl = new URL(qrAction.url);
      if (qrUrl.protocol !== 'https:' || !['api.midtrans.com', 'api.sandbox.midtrans.com'].includes(qrUrl.hostname)) {
        console.error('[Midtrans QRIS] URL QR tidak valid.');
        return res.status(502).json({ message: 'Midtrans mengembalikan alamat QRIS yang tidak valid.' });
      }
      qrCodeUrl = qrUrl.toString();
    } else {
      paymentResponse = await snap.createTransaction(parameter);
    }

    if (typeof plnQuoteTokenToConsume === 'string') plnQuotes.delete(plnQuoteTokenToConsume);
    const db = readDB();
    db.push({
      order_id: orderId, target_id: fullTarget, customer_email: customerEmail, product_code: finalProductCode, product_name: originalProductName,
      amount, cost_price: finalCostPrice !== null && finalCostPrice !== undefined && Number.isSafeInteger(Number(finalCostPrice)) && Number(finalCostPrice) >= 0 ? Number(finalCostPrice) : null, status: 'UNPAID', supplier: finalSupplier,
      sn: isDigital ? 'Menunggu Pembayaran (tautan hanya tersedia setelah lunas).' : '-',
      is_digital: isDigital === true, is_pasca: isPasca === true, download_url: '', cart_items: finalCartItems,
      payment_type: directQrisEnabled ? 'qris' : 'snap',
      midtrans_transaction_id: paymentResponse.transaction_id || '',
      checkout_ip_hash: checkoutAbuseKey(req.ip || req.socket?.remoteAddress || ''),
      payment_status: String(paymentResponse.transaction_status || 'pending').toLowerCase(),
      created_at: new Date().toISOString()
    });
    saveDB(db);
    if (directQrisEnabled) return res.json({ qrCodeUrl, orderId, amount, paymentType: 'qris' });
    return res.json({ token: paymentResponse.token, orderId });
  } catch (error) {
    console.error('[Checkout] Gagal membuat transaksi Midtrans:', error.message);
    return res.status(500).json({ error: 'Gagal membuat pembayaran. Silakan coba lagi.' });
  }
});

// Webhook Midtrans - Eksekusi ke Supplier API
app.post('/api/webhook', async (req, res) => {
  try {
    const notif = req.body;
    if (!verifyMidtransNotification(notif)) {
      console.warn('[Midtrans Webhook] Ditolak: signature tidak valid atau konfigurasi key kosong.');
      return res.status(401).send('Invalid notification signature');
    }
    const { transaction_status, order_id } = notif;
    let db = readDB();
    let trx = db.find(t => t.order_id === order_id);
    if (!trx) return res.status(200).send('OK');
    const paidAmount = Number(notif.gross_amount);
    const paidEvent = transaction_status === 'settlement' || transaction_status === 'capture';
    if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== Number(trx.amount) ||
        (paidEvent && String(notif.status_code) !== '200') ||
        (notif.currency && String(notif.currency).toUpperCase() !== 'IDR') ||
        (paidEvent && notif.fraud_status && String(notif.fraud_status).toLowerCase() !== 'accept')) {
      console.warn('[Midtrans Webhook] Ditolak: amount/status/currency/fraud tidak cocok untuk', order_id);
      return res.status(400).send('Transaction verification failed');
    }
    if (transaction_status === 'settlement' || transaction_status === 'capture') {
        trx.payment_status = String(transaction_status).toLowerCase();
        if (['SUKSES', 'DIPROSES', 'GAGAL'].includes(trx.status)) {
            saveDB(db);
            return res.status(200).send("OK");
        }
        
        if (trx.is_digital) {
            trx.status = 'SUKSES';
            if (trx.cart_items && Array.isArray(trx.cart_items)) {
                trx.sn = trx.cart_items.map(item => `[${item.name}]: ${item.downloadUrl}`).join(' \n ');
            } else {
                trx.sn = `DOWNLOAD LINK: ${trx.download_url}`;
            }
            saveDB(db);
            await sendFinalTransactionEmail(trx);
            return res.status(200).send("OK");
        }

        trx.status = 'DIPROSES';
        trx.sn = 'Pembayaran terkonfirmasi; pesanan sedang diteruskan ke provider.';
        saveDB(db);

        if (trx.supplier === 'haybi') {
            const username = process.env.HAYBI_USERNAME;
            const apiKey = process.env.HAYBI_API_KEY;
            if (!username || !apiKey) {
                trx.sn = 'Konfigurasi Haybi belum tersedia; transaksi perlu diperiksa admin.';
                saveDB(db);
                return res.status(503).send('Supplier configuration unavailable');
            }
            try {
                const signHaybi = crypto.createHash('md5').update(username + apiKey + order_id).digest('hex');
                const payloadHaybi = {
                    username,
                    ref_id: order_id,
                    sign: signHaybi,
                    produk: trx.product_code,
                    no_tujuan: trx.target_id
                };
                const haybiRes = await axios.post(`${HAYBI_BASE_URL}/transaksi`, payloadHaybi, { timeout: 20000 });
                const result = haybiRes.data?.data || haybiRes.data || {};
                const status = String(result.status || '').toLowerCase();
                const rc = String(result.rc || '');
                if (status === 'sukses' || status === 'success' || rc === '00') trx.status = 'SUKSES';
                else if (status === 'gagal' || status === 'error' || rc === '02') trx.status = 'GAGAL';
                else trx.status = 'DIPROSES';
                const supplierSn = String(result.sn || result.pesan || result.message || '').trim();
                if (supplierSn) trx.sn = supplierSn;
                else if (trx.status === 'DIPROSES') trx.sn = 'Diproses (menunggu pembaruan status Haybi).';
                else if (trx.status === 'SUKSES') trx.sn = 'Diproses (Menunggu Pembaruan)';
                else trx.sn = 'Transaksi gagal.';
                saveDB(db);
                if (['SUKSES', 'GAGAL'].includes(String(trx.status || '').toUpperCase())) await sendFinalTransactionEmail(trx);
            } catch (err) {
                // Timeout tidak berarti transaksi gagal; jangan kirim ulang otomatis agar tidak dobel.
                console.error('[Haybi] Respons transaksi belum dapat dipastikan:', err.message);
                trx.status = 'DIPROSES';
                trx.sn = 'Status belum terkonfirmasi; sistem akan mengecek ulang ke Haybi.';
                saveDB(db);
            }
            return res.status(200).send('OK');
        }

        if (trx.supplier !== 'digiflazz') {
            trx.sn = 'Supplier transaksi tidak dikenali; perlu pemeriksaan admin.';
            saveDB(db);
            return res.status(200).send('OK');
        }

        const user = process.env.DIGIFLAZZ_USERNAME;
        const key = process.env.DIGIFLAZZ_API_KEY;
        if (!user || !key) {
            trx.status = 'DIPROSES';
            trx.sn = 'Konfigurasi Digiflazz belum tersedia; transaksi perlu diperiksa admin.';
            saveDB(db);
            return res.status(503).send('Supplier configuration unavailable');
        }
        const sign = crypto.createHash('md5').update(user + key + order_id).digest('hex');
        const payload = {
            username: user,
            buyer_sku_code: trx.product_code,
            customer_no: trx.target_id,
            ref_id: order_id,
            sign,
            testing: false
        };
        if (trx.is_pasca) payload.commands = 'pay-pasca';
        try {
            const digiRes = await axios.post('https://api.digiflazz.com/v1/transaction', payload, { timeout: 20000 });
            const result = digiRes.data?.data || {};
            const status = String(result.status || '').toLowerCase();
            if (status === 'sukses') trx.status = 'SUKSES';
            else if (status === 'gagal') trx.status = 'GAGAL';
            else trx.status = 'DIPROSES';
            const resultSn = getSupplierSn(result);
            if (resultSn) trx.sn = resultSn;
            else if (isMissingSupplierSn(trx.sn)) trx.sn = 'Diproses (Menunggu Pembaruan)';
            saveDB(db);
            if (['SUKSES', 'GAGAL'].includes(String(trx.status || '').toUpperCase())) await sendFinalTransactionEmail(trx);
        } catch (err) {
            console.error('[Digiflazz] Eksekusi transaksi gagal dihubungi:', err.message);
            // Jangan tandai gagal: supplier mungkin sudah menerima transaksi.
            trx.status = 'DIPROSES';
            trx.sn = 'Status belum terkonfirmasi; sistem akan melakukan pengecekan ulang.';
            saveDB(db);
        }
    } else if (['expire', 'cancel', 'deny'].includes(transaction_status)) {
        trx.payment_status = String(transaction_status).toLowerCase();
        trx.status = 'GAGAL';
        saveDB(db);
        await sendFinalTransactionEmail(trx);
    }
    return res.status(200).send("OK");
  } catch (e) {
    return res.status(500).send("Error");
  }
});

// Webhook Digiflazz
app.post('/api/digiflazz-webhook', async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || !payload.data || !payload.data.ref_id) return res.status(200).send("OK");

    if (!process.env.DIGIFLAZZ_WEBHOOK_SECRET || !constantTimeEqual(req.get('x-webhook-secret'), process.env.DIGIFLAZZ_WEBHOOK_SECRET)) return res.status(401).send('Webhook authentication required');
    const { ref_id, status, sn, message } = payload.data;
    let db = readDB();
    let trx = db.find(t => t.order_id === ref_id);
    if (!trx) return res.status(200).send("OK");

    const cStatus = (status || '').toLowerCase();
    if (cStatus === 'sukses') trx.status = 'SUKSES';
    else if (cStatus === 'gagal') trx.status = 'GAGAL';
    else trx.status = 'DIPROSES';
    
    const currentSn = getSupplierSn({ sn, message });
    // Jangan pernah menghapus SN valid atau menggantinya dengan teks sukses generik.
    if (currentSn) trx.sn = currentSn;
    
    saveDB(db);
    if (['SUKSES', 'GAGAL'].includes(String(trx.status || '').toUpperCase())) await sendFinalTransactionEmail(trx);
    return res.status(200).send("OK");
  } catch (error) {
    return res.status(500).send("Error");
  }
});

// --- HOTEL BOOKING: NUITEE CONNECT (SANDBOX/PRODUCTION) ---
app.get('/api/hotels/config', (req, res) => {
    const cfg = getNuiteeConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ enabled: Boolean(cfg), environment: cfg?.environment || 'not_configured', currency: 'IDR' });
});

// Autocomplete tujuan hotel melalui Nuitee Places. API key tetap berada di server.
const nuiteePlaceSuggestionsCache = new Map();
app.get('/api/hotels/places', async (req, res) => {
 const cfg=getNuiteeConfig(); if(!cfg)return res.status(503).json({success:false,message:'Layanan hotel belum dikonfigurasi.'});
 const textQuery=String(req.query?.q||'').trim().replace(/\s+/g,' ').slice(0,100);
 if(textQuery.length<2)return res.json({success:true,data:[]});
 const cacheKey=textQuery.toLocaleLowerCase('id-ID'),cached=nuiteePlaceSuggestionsCache.get(cacheKey);
 if(cached&&Date.now()-cached.at<300000)return res.json({success:true,data:cached.data});
 try{
  const response=await axios.get(NUITEE_SEARCH_BASE+'/data/places',{...nuiteeRequestConfig(cfg.apiKey,12000),params:{textQuery,type:'locality,administrative_area_level_1,administrative_area_level_2,sublocality,neighborhood',language:'id',timeout:8}});
  if(response.data?.error)throw new Error(response.data.error.message||response.data.error.description||'Places tidak tersedia.');
  const rows=Array.isArray(response.data?.data)?response.data.data:[];
  const data=rows.filter(p=>p&&p.placeId&&p.displayName).slice(0,8).map(p=>({placeId:String(p.placeId),displayName:String(p.displayName),formattedAddress:String(p.formattedAddress||''),types:Array.isArray(p.types)?p.types.slice(0,12):[]}));
  nuiteePlaceSuggestionsCache.set(cacheKey,{at:Date.now(),data});
  if(nuiteePlaceSuggestionsCache.size>300)nuiteePlaceSuggestionsCache.delete(nuiteePlaceSuggestionsCache.keys().next().value);
  return res.json({success:true,data});
 }catch(error){console.warn('[Nuitee Places]',error.response?.status||'',error.response?.data?.error?.message||error.message);return res.status(502).json({success:false,message:'Saran kota sedang tidak tersedia. Coba lagi sebentar.'});}
});

app.post('/api/hotels/search', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi. Periksa NUITEE_API_KEY dan NUITEE_ENV.' });
    const cityName = String(req.body?.cityName || '').trim().slice(0, 100);
    const placeId = String(req.body?.placeId || '').trim();
    const countryCode = String(req.body?.countryCode || 'ID').trim().toUpperCase();
    const checkin = String(req.body?.checkin || '');
    const checkout = String(req.body?.checkout || '');
    const rawOccupancies = Array.isArray(req.body?.occupancies) ? req.body.occupancies : [{ adults: Number.parseInt(req.body?.adults, 10) || 2, children: [] }];
    const occupancies = rawOccupancies.slice(0, 3).map(room => ({ adults: Math.max(1, Math.min(8, Number.parseInt(room?.adults, 10) || 2)), children: Array.isArray(room?.children) ? room.children.slice(0, 4).map(age => Math.max(0, Math.min(17, Number.parseInt(age, 10) || 0))) : [] }));
    const rooms = occupancies.length, adults = occupancies.reduce((sum, room) => sum + room.adults, 0);
    if (!rooms || rawOccupancies.length > 3) return res.status(400).json({ success: false, message: 'Pilih 1 sampai 3 kamar.' });
    const dateOk = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
    if ((!cityName && !placeId) || (placeId && !/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) || (!placeId && !/^[A-Z]{2}$/.test(countryCode)) || !dateOk(checkin) || !dateOk(checkout) ||
        new Date(checkout) <= new Date(checkin) || new Date(checkin) < new Date(new Date().toISOString().slice(0, 10))) {
        return res.status(400).json({ success: false, message: 'Tujuan atau tanggal menginap tidak valid.' });
    }
    try {
        const config = nuiteeRequestConfig(cfg.apiKey, 25000);
        const facilityNames = await getNuiteeFacilityNames(config);
        const sessionId = crypto.randomBytes(16).toString('hex');

        // Search through both Nuitee location methods. Place ID can return a
        // different inventory set from city/country search, so merge both.
        const cleanCityName = cityName.split(',')[0].trim();
        const commonBody = {
            occupancies, currency: 'IDR', guestNationality: 'ID',
            checkin, checkout, timeout: 12,
            maxRatesPerHotel: 1, roomMapping: false,
            includeHotelData: true, limit: 5000, sessionId
        };
        const searchJobs = [
            ...(placeId ? [axios.post(NUITEE_SEARCH_BASE + '/hotels/rates', { ...commonBody, placeId }, config)] : []),
            ...(cleanCityName ? [axios.post(NUITEE_SEARCH_BASE + '/hotels/rates', { ...commonBody, countryCode, cityName: cleanCityName }, config)] : [])
        ];
        const searchResults = await Promise.allSettled(searchJobs);
        const successfulResponses = searchResults
            .filter(item => item.status === 'fulfilled')
            .map(item => item.value.data)
            .filter(payload => payload && !payload.error);
        if (!successfulResponses.length) {
            const failed = searchResults.find(item => item.status === 'rejected');
            const apiError = failed?.reason?.response?.data?.error;
            throw new Error(apiError?.message || apiError?.description || failed?.reason?.message || 'Rate hotel tidak tersedia.');
        }

        const hotelMap = new Map();
        const rateMap = new Map();
        for (const payload of successfulResponses) {
            const hotelRows = Array.isArray(payload.hotels) ? payload.hotels : [];
            for (const hotel of hotelRows) {
                const id = String(hotel?.id || hotel?.hotelId || '');
                if (id && !hotelMap.has(id)) hotelMap.set(id, hotel);
            }
            const rateRows = Array.isArray(payload.data) ? payload.data : [];
            for (const rateData of rateRows) {
                const id = String(rateData?.hotelId || '');
                if (!id) continue;
                const roomTypes = Array.isArray(rateData.roomTypes) ? rateData.roomTypes : [];
                const offers = roomTypes.map(room => {
                    const rates = (Array.isArray(room.rates) ? room.rates : [])
                        .filter(rate => Number(rate.retailRate?.total?.[0]?.amount) > 0);
                    return {
                        offerId: room.offerId || rates[0]?.offerId || null,
                        rates,
                        total: rates.reduce((sum, rate) => sum + Number(rate.retailRate.total[0].amount || 0), 0),
                        currency: rates[0]?.retailRate?.total?.[0]?.currency || 'IDR'
                    };
                }).filter(offer => offer.offerId && offer.rates.length);
                const price = offers.length ? Math.min(...offers.map(offer => offer.total).filter(value => Number.isFinite(value) && value > 0)) : 0;
                if (!price) continue;
                const existing = rateMap.get(id);
                if (!existing || price < existing.minPrice) rateMap.set(id, { id, offers, minPrice: price });
            }
        }

        const hotels = [...rateMap.values()].map(entry => {
            const hotel = hotelMap.get(entry.id);
            if (!hotel) return null;
            const loc = hotel.location || {};
            const facilities = Array.isArray(hotel.hotelFacilities) && hotel.hotelFacilities.length
                ? hotel.hotelFacilities
                : Array.isArray(hotel.facilities) && hotel.facilities.length
                    ? hotel.facilities.map(x => typeof x === 'string' ? x : x?.name).filter(Boolean)
                    : Array.isArray(hotel.facilityIds) ? hotel.facilityIds.map(id => facilityNames.get(String(id))).filter(Boolean) : [];
            const cheapestOffer = entry.offers.reduce((best, offer) => !best || offer.total < best.total ? offer : best, null);
            return {
                id: entry.id, name: hotel.name || hotel.hotelName || 'Hotel',
                address: hotel.address || '', city: hotel.city || hotel.city_name || cleanCityName || cityName,
                country: hotel.country || hotel.country_code || countryCode,
                stars: Number(hotel.starRating || hotel.stars || 0),
                rating: Number(hotel.rating || 0), reviewCount: Number(hotel.reviewCount || hotel.review_count || 0),
                image: hotel.main_photo || hotel.mainPhoto || hotel.thumbnail || '',
                facilities,
                latitude: Number(loc.latitude || hotel.latitude || 0), longitude: Number(loc.longitude || hotel.longitude || 0),
                description: String(hotel.hotelDescription || hotel.story || ''),
                minPrice: entry.minPrice, currency: cheapestOffer?.currency || 'IDR',
                offerCount: entry.offers.length
            };
        }).filter(Boolean).sort((a, b) => a.minPrice - b.minPrice);

        return res.json({
            success: true, data: hotels,
            stay: { cityName, placeId: placeId || null, countryCode, checkin, checkout, adults, rooms, occupancies, sessionId, nights: Math.round((new Date(checkout) - new Date(checkin)) / 86400000) }
        });
    } catch (error) {
        const detail = error.response?.data?.error?.message || error.response?.data?.message || error.response?.data?.error?.description;
        console.error('[Nuitee Hotel Search]', error.response?.status || '', detail || error.message);
        return res.status(502).json({ success: false, message: detail || 'Pencarian hotel sedang bermasalah. Silakan coba lagi.' });
    }
});

app.get('/api/hotels/reviews/:hotelId', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi.' });
    const hotelId = String(req.params.hotelId || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(hotelId)) return res.status(400).json({ success: false, message: 'ID hotel tidak valid.' });
    try {
        const response = await axios.get(NUITEE_SEARCH_BASE + '/data/reviews', {
            ...nuiteeRequestConfig(cfg.apiKey, 12000), params: { hotelId, limit: 6, offset: 0, timeout: 8 }
        });
        const payload = response.data?.data;
        const reviews = Array.isArray(payload) ? payload : Array.isArray(payload?.reviews) ? payload.reviews : [];
        return res.json({ success: true, data: reviews.slice(0, 6) });
    } catch (error) {
        console.warn('[Nuitee Hotel Reviews]', error.response?.status || '', error.message);
        return res.json({ success: true, data: [], unavailable: true });
    }
});

app.post('/api/hotels/detail', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi.' });
    const hotelId = String(req.body?.hotelId || '').trim();
    const checkin = String(req.body?.checkin || '');
    const checkout = String(req.body?.checkout || '');
    const rawOccupancies = Array.isArray(req.body?.occupancies) ? req.body.occupancies : [{ adults: Number.parseInt(req.body?.adults, 10) || 2, children: [] }];
    const occupancies = rawOccupancies.slice(0, 3).map(room => ({ adults: Math.max(1, Math.min(8, Number.parseInt(room?.adults, 10) || 2)), children: Array.isArray(room?.children) ? room.children.slice(0, 4).map(age => Math.max(0, Math.min(17, Number.parseInt(age, 10) || 0))) : [] }));
    const rooms = occupancies.length, adults = occupancies.reduce((sum, room) => sum + room.adults, 0);
    const sessionId = String(req.body?.sessionId || '');
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(hotelId) || !/^\d{4}-\d{2}-\d{2}$/.test(checkin) || !/^\d{4}-\d{2}-\d{2}$/.test(checkout) || new Date(checkout) <= new Date(checkin) || (sessionId && !/^[a-f0-9]{32}$/.test(sessionId))) {
        return res.status(400).json({ success: false, message: 'Data hotel atau tanggal tidak valid.' });
    }
    try {
        const config = nuiteeRequestConfig(cfg.apiKey, 25000);
        const [detailResponse, ratesResponse] = await Promise.all([
            axios.get(NUITEE_SEARCH_BASE + '/data/hotel', { ...config, params: { hotelId, timeout: 10 } }),
            axios.post(NUITEE_SEARCH_BASE + '/hotels/rates', {
                hotelIds: [hotelId],
                occupancies,
                currency: 'IDR', guestNationality: 'ID', checkin, checkout,
                timeout: 12, roomMapping: true, maxRatesPerHotel: 20,
                ...(sessionId ? { sessionId } : {})
            }, config)
        ]);
        if (ratesResponse.data?.error) throw new Error(ratesResponse.data.error.message || ratesResponse.data.error.description || 'Rate hotel tidak tersedia.');
        const hotel = detailResponse.data?.data || {};
        const row = (ratesResponse.data?.data || []).find(item => String(item.hotelId) === hotelId);
        const roomTypes = Array.isArray(row?.roomTypes) ? row.roomTypes : [];
        const mappedRooms = new Map((Array.isArray(hotel.rooms) ? hotel.rooms : []).map(room => [String(room.id), room]));
        const rates = roomTypes.map(room => {
            const roomRates = (room.rates || []).filter(rate => Number(rate.retailRate?.total?.[0]?.amount) > 0).map(rate => ({
                ...rate, roomDetails: rate.mappedRoomId != null ? (mappedRooms.get(String(rate.mappedRoomId)) || null) : null
            }));
            const total = roomRates.reduce((sum, rate) => sum + Number(rate.retailRate.total[0].amount || 0), 0);
            const first = roomRates[0] || {};
            return { ...first, offerId: room.offerId || first.offerId || null, roomTypeId: room.roomTypeId || null, rates: roomRates, retailRate: { total: [{ amount: total, currency: first.retailRate?.total?.[0]?.currency || 'IDR' }] } };
        }).filter(room => room.offerId && room.rates.length);
        rates.sort((a,b)=>Number(a.retailRate.total[0].amount)-Number(b.retailRate.total[0].amount));
        for (const offer of rates) {
            if (!offer.offerId) continue;
            nuiteeOfferPolicyCache.set(String(offer.offerId), {
                hotelId, expiresAt: Date.now() + 30 * 60 * 1000,
                rooms: (offer.rates || []).map(rate => ({
                    cancellationPolicies: rate.cancellationPolicies || null,
                    amount: Number(rate.retailRate?.total?.[0]?.amount || 0),
                    currency: String(rate.retailRate?.total?.[0]?.currency || 'IDR'),
                    refundableTag: String(rate.cancellationPolicies?.refundableTag || '')
                }))
            });
        }
        for (const [key, value] of nuiteeOfferPolicyCache) if (value.expiresAt < Date.now()) nuiteeOfferPolicyCache.delete(key);
        return res.json({ success: true, data: { ...hotel, id: hotel.id || hotelId, rates } });
    } catch (error) {
        const detail = error.response?.data?.error?.message || error.response?.data?.message || error.response?.data?.error?.description;
        console.error('[Nuitee Hotel Detail]', error.response?.status || '', detail || error.message);
        return res.status(502).json({ success: false, message: detail || 'Detail hotel dan ketersediaan kamar gagal dimuat.' });
    }
});

app.post('/api/hotels/prebook', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi.' });
    const offerId = String(req.body?.offerId || '').trim();
    const holder = req.body?.holder || {};
    const firstName = String(holder.firstName || '').trim().slice(0, 80);
    const lastName = String(holder.lastName || '').trim().slice(0, 80);
    const email = String(holder.email || '').trim().slice(0, 160);
    const phone = normalizeHotelPhone(holder.phone);
    const hotel = req.body?.hotel || {};
    const stay = req.body?.stay || {};
    const room = req.body?.room || {};
    const roomList = Array.isArray(room.rooms) ? room.rooms.slice(0, 3) : [];
    const occupancies = Array.isArray(stay.occupancies) ? stay.occupancies.slice(0, 3) : [{ adults: Number(stay.adults) || 2, children: [] }];
    if (!offerId || offerId.length > 5000 || !firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone || !roomList.length || roomList.length !== occupancies.length) {
        return res.status(400).json({ success: false, message: 'Nama, email, dan nomor HP pemesan harus diisi dengan benar.' });
    }
    try {
        const response = await axios.post(NUITEE_BOOK_BASE + '/rates/prebook?timeout=120', {
            offerId, usePaymentSdk: true, booker: { firstName, lastName, email, phone }
        }, nuiteeRequestConfig(cfg.apiKey, 130000));
        const data = response.data?.data || {};
        if (!data.prebookId || !data.transactionId || !data.secretKey) throw new Error('Nuitee tidak mengembalikan data sesi pembayaran lengkap.');
        const cachedOffer = nuiteeOfferPolicyCache.get(offerId);
        if (cachedOffer && cachedOffer.expiresAt < Date.now()) nuiteeOfferPolicyCache.delete(offerId);
        const prebookRates = (Array.isArray(data.roomTypes) ? data.roomTypes : []).flatMap(roomType => Array.isArray(roomType.rates) ? roomType.rates : []);
        const trustedPolicyRates = roomList.map((_, index) => {
            const live = prebookRates[index] || {}, cached = cachedOffer?.rooms?.[index] || {};
            return {
                ...cached, ...live,
                cancellationPolicies: live.cancellationPolicies || cached.cancellationPolicies || null,
                amount: live.retailRate?.total?.[0]?.amount ?? live.amount ?? cached.amount ?? 0,
                currency: live.retailRate?.total?.[0]?.currency || live.currency || cached.currency || currency,
                refundableTag: live.cancellationPolicies?.refundableTag || cached.refundableTag || ''
            };
        });
        const token = crypto.randomBytes(24).toString('hex');
        const price = Number(data.price || data.retailRate?.total?.[0]?.amount || data.roomTypes?.[0]?.rates?.[0]?.retailRate?.total?.[0]?.amount);
        const currency = String(data.currency || data.roomTypes?.[0]?.rates?.[0]?.retailRate?.total?.[0]?.currency || 'IDR');
        const orders = readHotelOrders();
        const order = {
            token, orderId: 'HT-' + crypto.randomBytes(5).toString('hex').toUpperCase(), status: 'PAYMENT_PENDING', environment: cfg.environment,
            prebookId: data.prebookId, transactionId: data.transactionId, secretKey: data.secretKey,
            holder: { firstName, lastName, email, phone },
            paymentStatus: 'PENDING',
            invoiceEmailSentAt: null,
            guests: occupancies.map((occupancy, index) => ({ occupancyNumber: index + 1, firstName, lastName, email })),
            hotel: { id: String(hotel.id || data.hotelId || ''), name: String(hotel.name || 'Hotel').slice(0, 160), image: String(hotel.image || '').slice(0, 1000), address: String(hotel.address || '').slice(0, 300) },
            stay: { checkin: String(stay.checkin || ''), checkout: String(stay.checkout || ''), adults: occupancies.reduce((sum, item) => sum + (Number(item.adults) || 1), 0), rooms: roomList.length, occupancies },
            room: { name: String(room.name || 'Paket kamar').slice(0, 200), boardName: String(room.boardName || '').slice(0, 100), refundableTag: String(trustedPolicyRates[0]?.cancellationPolicies?.refundableTag || trustedPolicyRates[0]?.refundableTag || '').slice(0, 20), cancellationPolicies: data.cancellationPolicies || null, rooms: roomList.map((item, index) => {
                const trusted = trustedPolicyRates[index] || {};
                return { name: String(item.name || 'Kamar').slice(0, 200), boardName: String(item.boardName || '').slice(0, 100),
                    refundableTag: String(trusted.cancellationPolicies?.refundableTag || trusted.refundableTag || '').slice(0, 20),
                    cancellationPolicies: trusted.cancellationPolicies || null,
                    amount: Number(trusted.retailRate?.total?.[0]?.amount ?? trusted.amount ?? 0),
                    currency: String(trusted.retailRate?.total?.[0]?.currency || trusted.currency || currency),
                    adults: Number(item.adults) || 1, children: Array.isArray(item.children) ? item.children.slice(0, 4) : [] };
            }) },
            amount: Number.isFinite(price) ? price : null, currency,
            createdAt: new Date().toISOString()
        };
        orders.push(order); saveHotelOrders(orders);
        return res.json({
            success: true, orderToken: token, amount: order.amount, currency,
            environment: cfg.environment, publicKey: cfg.publicKey, secretKey: data.secretKey,
            returnUrl: '/?hotel_payment=success&ref=' + token + '&tid=' + encodeURIComponent(data.transactionId) + '&pid=' + encodeURIComponent(data.prebookId)
        });
    } catch (error) {
        const detail = error.response?.data?.error?.message || error.response?.data?.message || error.response?.data?.error?.description;
        console.error('[Nuitee Hotel Prebook]', error.response?.status || '', detail || error.message);
        return res.status(502).json({ success: false, message: detail || 'Harga atau ketersediaan kamar berubah. Silakan pilih kamar lagi.' });
    }
});

app.post('/api/hotels/complete', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi.' });
    const token = String(req.body?.orderToken || '');
    const returnedTransactionId = String(req.body?.transactionId || '').trim();
    const returnedPrebookId = String(req.body?.prebookId || '').trim();
    if (!/^[a-f0-9]{48}$/.test(token)) return res.status(400).json({ success: false, message: 'Referensi pesanan tidak valid.' });
    if (!returnedTransactionId || !returnedPrebookId) return res.status(400).json({ success: false, message: 'Referensi pembayaran Nuitee tidak lengkap. Silakan hubungi bantuan TwidyShop.' });
    const orders = readHotelOrders();
    const index = orders.findIndex(item => item.token === token);
    if (index < 0) return res.status(404).json({ success: false, message: 'Pesanan hotel tidak ditemukan.' });
    const order = orders[index];
    if (order.environment !== cfg.environment) return res.status(409).json({ success: false, message: 'Environment pembayaran berbeda dengan sesi pesanan. Hubungi admin.' });
    // Cocokkan kedua ID dari redirect Payment SDK dengan sesi prebook yang tersimpan di server.
    if (returnedTransactionId !== String(order.transactionId || '') || returnedPrebookId !== String(order.prebookId || '')) {
        return res.status(403).json({ success: false, message: 'Sesi pembayaran tidak cocok dengan pesanan ini. Reservasi tidak diproses.' });
    }
    if (order.status === 'CONFIRMED' && order.booking?.bookingId) {
        await sendHotelInvoiceEmail(order);
        return res.json({ success: true, order: hotelOrderPublicView(order) });
    }
    if (order.status !== 'PAYMENT_PENDING') return res.status(409).json({ success: false, message: 'Pesanan sedang diverifikasi. Jangan ulangi pembayaran atau booking.', order: hotelOrderPublicView(order) });
    order.status = 'BOOKING_REQUESTED'; order.publicError = null; saveHotelOrders(orders);
    try {
        const response = await axios.post(NUITEE_BOOK_BASE + '/rates/book', {
            prebookId: order.prebookId, holder: order.holder, guests: order.guests,
            payment: { method: 'TRANSACTION_ID', transactionId: order.transactionId }
        }, nuiteeRequestConfig(cfg.apiKey, 70000));
        const data = response.data?.data || response.data || {};
        order.booking = data;
        order.paymentStatus = 'PAID';
        order.paymentConfirmedAt = order.paymentConfirmedAt || new Date().toISOString();
        const returnedStatus = String(data.status || '').toUpperCase().replace('CANCELED', 'CANCELLED');
        if (returnedStatus === 'CONFIRMED' && data.bookingId) {
            order.status = 'CONFIRMED';
            order.publicError = null;
        } else if (['PENDING', 'PENDING_CONFIRMATION', 'CANCELLED', 'CANCELLED_WITH_CHARGES', 'FAILED', 'REJECTED'].includes(returnedStatus)) {
            order.status = returnedStatus;
            order.publicError = returnedStatus === 'PENDING' || returnedStatus === 'PENDING_CONFIRMATION'
                ? 'Pembayaran diterima. Reservasi masih menunggu konfirmasi hotel.'
                : 'Pembayaran telah diproses, tetapi status reservasi memerlukan bantuan TwidyShop.';
        } else {
            order.status = 'BOOKING_CHECK_REQUIRED';
            order.publicError = 'Pembayaran telah diproses, tetapi konfirmasi reservasi belum lengkap. Simpan referensi pesanan dan hubungi bantuan TwidyShop.';
        }
        order.completedAt = new Date().toISOString();
        orders[index] = order; saveHotelOrders(orders);
        if (order.status === 'CONFIRMED') await sendHotelInvoiceEmail(order);
        return res.json({ success: order.status === 'CONFIRMED', order: hotelOrderPublicView(order) });
    } catch (error) {
        const detail = error.response?.data?.error?.message || error.response?.data?.message || error.response?.data?.error?.description;
        order.paymentStatus = 'PAID';
        order.paymentConfirmedAt = order.paymentConfirmedAt || new Date().toISOString();
        order.status = 'BOOKING_CHECK_REQUIRED';
        order.publicError = 'Pembayaran telah diproses, tetapi konfirmasi reservasi belum diterima. Simpan referensi pesanan dan hubungi bantuan TwidyShop.';
        order.bookingError = String(detail || error.message).slice(0, 500);
        orders[index] = order; saveHotelOrders(orders);
        console.error('[Nuitee Hotel Book]', error.response?.status || '', detail || error.message);
        return res.status(202).json({ success: false, message: order.publicError, order: hotelOrderPublicView(order) });
    }
});


app.get('/api/hotels/cancel-preview/:token',async(req,res)=>{
 const cfg=getNuiteeConfig();if(!cfg)return res.status(503).json({success:false,message:'Layanan hotel belum dikonfigurasi.'});
 const token=String(req.params.token||'').toLowerCase();if(!/^[a-f0-9]{48}$/.test(token))return res.status(400).json({success:false,message:'Referensi pesanan tidak valid.'});
 const orders=readHotelOrders(),index=orders.findIndex(x=>x.token===token);if(index<0)return res.status(404).json({success:false,message:'Pesanan hotel tidak ditemukan.'});
 const order=orders[index];if(order.environment!==cfg.environment)return res.status(409).json({success:false,message:'Environment booking berbeda dari konfigurasi Nuitee saat ini. Hubungi admin.'});if(!order.booking?.bookingId)return res.status(409).json({success:false,message:'Booking ID Nuitee belum tersedia. Pesanan masih dalam proses konfirmasi.'});
 try{
  const r=await axios.get(NUITEE_BOOK_BASE+'/bookings/'+encodeURIComponent(order.booking.bookingId),nuiteeRequestConfig(cfg.apiKey,20000)),b=r.data?.data||r.data||{};
  order.booking={...order.booking,...b};order.status=String(order.booking.status||order.status||'').toUpperCase().replace('CANCELED','CANCELLED');orders[index]=order;saveHotelOrders(orders);
  if(order.status!=='CONFIRMED')return res.status(409).json({success:false,message:order.status.startsWith('CANCELLED')?'Reservasi ini sudah dibatalkan.':'Reservasi belum berstatus confirmed.',order:hotelOrderPublicView(order)});
  const preview=buildHotelCancellationPreview(order,order.booking);
  if(!preview.canCancel)return res.status(409).json({success:false,message:preview.cancellationReason||'Kebijakan hotel tidak mengizinkan pembatalan melalui TwidyShop.',preview,order:hotelOrderPublicView(order)});
  const quoteId=crypto.randomBytes(18).toString('hex');
  hotelCancellationQuotes.set(quoteId,{token,fingerprint:hotelCancellationFingerprint(preview),expiresAt:Date.now()+300000});
  for(const [k,v] of hotelCancellationQuotes)if(v.expiresAt<Date.now())hotelCancellationQuotes.delete(k);
  return res.json({success:true,quoteId,expiresInSeconds:300,preview,order:hotelOrderPublicView(order)});
 }catch(e){console.error('[Nuitee Hotel Cancel Preview]',e.response?.status||'',e.response?.data||e.message);return res.status(502).json({success:false,message:'Kebijakan pembatalan terbaru gagal diperiksa ke Nuitee. Tidak ada pembatalan yang dilakukan. Silakan coba lagi.'});}
});
app.post('/api/hotels/cancel/:token',async(req,res)=>{
 const cfg=getNuiteeConfig();if(!cfg)return res.status(503).json({success:false,message:'Layanan hotel belum dikonfigurasi.'});
 const token=String(req.params.token||'').toLowerCase(),quoteId=String(req.body?.quoteId||'');
 if(!/^[a-f0-9]{48}$/.test(token)||!/^[a-f0-9]{36}$/.test(quoteId))return res.status(400).json({success:false,message:'Referensi pembatalan tidak valid.'});
 if(hotelCancellationInFlight.has(token))return res.status(409).json({success:false,message:'Permintaan pembatalan sedang diproses. Jangan kirim ulang.'});
 const orders=readHotelOrders(),index=orders.findIndex(x=>x.token===token);if(index<0)return res.status(404).json({success:false,message:'Pesanan hotel tidak ditemukan.'});
 const order=orders[index],status=String(order.status||'').toUpperCase().replace('CANCELED','CANCELLED');
 if(order.environment!==cfg.environment)return res.status(409).json({success:false,message:'Environment booking berbeda dari konfigurasi Nuitee saat ini. Hubungi admin.'});
 if(['CANCELLED','CANCELLED_WITH_CHARGES'].includes(status))return res.json({success:true,alreadyCancelled:true,order:hotelOrderPublicView(order)});
 const quote=hotelCancellationQuotes.get(quoteId);if(!quote||quote.token!==token||quote.expiresAt<Date.now())return res.status(409).json({success:false,message:'Pratinjau pembatalan sudah kedaluwarsa. Periksa ulang estimasi sebelum melanjutkan.'});
 if(!order.booking?.bookingId||status!=='CONFIRMED')return res.status(409).json({success:false,message:'Hanya reservasi confirmed yang dapat diajukan pembatalan.'});
 hotelCancellationInFlight.add(token);
 try{
  const fresh=await axios.get(NUITEE_BOOK_BASE+'/bookings/'+encodeURIComponent(order.booking.bookingId),nuiteeRequestConfig(cfg.apiKey,20000));
  order.booking={...order.booking,...(fresh.data?.data||fresh.data||{})};
  const preview=buildHotelCancellationPreview(order,order.booking),freshStatus=String(order.booking.status||'').toUpperCase().replace('CANCELED','CANCELLED');
  if(freshStatus!=='CONFIRMED'){order.status=freshStatus||order.status;orders[index]=order;saveHotelOrders(orders);hotelCancellationQuotes.delete(quoteId);return res.status(409).json({success:false,message:'Status booking berubah. Silakan periksa status terbaru.',order:hotelOrderPublicView(order)});}
  if(!preview.canCancel){hotelCancellationQuotes.delete(quoteId);return res.status(409).json({success:false,message:preview.cancellationReason||'Kebijakan hotel tidak mengizinkan pembatalan melalui TwidyShop.'});}
  if(hotelCancellationFingerprint(preview)!==quote.fingerprint){hotelCancellationQuotes.delete(quoteId);return res.status(409).json({success:false,quoteChanged:true,message:'Kebijakan atau estimasi pembatalan berubah. Periksa estimasi terbaru sebelum menyetujui.',preview});}
  const response=await axios.put(NUITEE_BOOK_BASE+'/bookings/'+encodeURIComponent(order.booking.bookingId),null,{...nuiteeRequestConfig(cfg.apiKey,30000),params:{timeout:4}});
  let result=response.data?.data||response.data||{},resultStatus=String(result.status||'').toUpperCase().replace('CANCELED','CANCELLED');
  if(response.status===204||!['CANCELLED','CANCELLED_WITH_CHARGES'].includes(resultStatus)){
   const verify=await axios.get(NUITEE_BOOK_BASE+'/bookings/'+encodeURIComponent(order.booking.bookingId),nuiteeRequestConfig(cfg.apiKey,20000));result={...result,...(verify.data?.data||verify.data||{})};resultStatus=String(result.status||'').toUpperCase().replace('CANCELED','CANCELLED');
  }
  if(!['CANCELLED','CANCELLED_WITH_CHARGES'].includes(resultStatus))return res.status(502).json({success:false,message:'Nuitee belum mengonfirmasi pembatalan. Status booking tidak diubah di TwidyShop; silakan periksa kembali beberapa saat lagi.'});
  const fee=Number(result.cancellation_fee??result.cancellationFee??0),refund=Number(result.refund_amount??result.refundAmount??result.amountRefunded??result.amount_refunded??0);
  order.booking={...order.booking,...result,status:resultStatus};order.status=resultStatus;
  order.cancellation={status:resultStatus,cancellationFee:Number.isFinite(fee)?fee:0,refundAmount:Number.isFinite(refund)?refund:0,currency:String(result.currency||order.currency||'IDR'),
   refundType:result.refundType||result.refund_type||(refund<=0?'none':refund>=Number(order.amount||0)?'full':'partial'),requestedAt:new Date().toISOString(),
   cancelledAt:result.cancelledAt||result.cancelled_at||new Date().toISOString(),refundedAt:result.refundedAt||result.refunded_at||null};
  order.refundStatus=refund>0?(order.cancellation.refundedAt?'REFUNDED':'PROCESSING'):'NO_REFUND';order.publicError=null;orders[index]=order;saveHotelOrders(orders);hotelCancellationQuotes.delete(quoteId);
  sendHotelCancellationEmail(order).catch(error=>console.warn('[Nuitee Hotel Cancellation Email]',error.message));
  return res.json({success:true,order:hotelOrderPublicView(order)});
 }catch(e){
  const http=Number(e.response?.status||0),code=String(e.response?.data?.error?.code||e.response?.data?.code||'');console.error('[Nuitee Hotel Cancel]',http,code,e.response?.data||e.message);
  if(http===409&&code==='40906')return res.status(409).json({success:false,retryable:true,message:'Nuitee sedang memperbarui booking ini. Belum ada pembatalan. Silakan periksa kembali beberapa menit lagi.'});
  if(http===409&&code==='40901')return res.status(409).json({success:false,message:'Pihak hotel atau supplier menolak pembatalan. Reservasi tetap aktif. Silakan hubungi CS TwidyShop.'});
  if(http===409)return res.status(409).json({success:false,message:'Nuitee menolak pembatalan karena status atau kebijakan booking. Reservasi belum dibatalkan.'});
  return res.status(502).json({success:false,message:'Permintaan pembatalan belum dapat dikonfirmasi oleh Nuitee. Periksa status booking sebelum mencoba lagi.'});
 }finally{hotelCancellationInFlight.delete(token);}
});

app.get('/api/hotels/invoice/:token', async (req, res) => {
    const reference = String(req.params.token || '').trim();
    const isPublicId = /^HT-[A-F0-9]{10}$/i.test(reference);
    const token = reference.toLowerCase();
    if (!isPublicId && !/^[a-f0-9]{48}$/.test(token)) return res.status(400).json({ success: false, message: 'Referensi invoice tidak valid.' });
    const order = readHotelOrders().find(item => isPublicId ? hotelPublicOrderId(item) === reference.toUpperCase() : String(item.token || '').toLowerCase() === token);
    if (!order) return res.status(404).json({ success: false, message: 'Pesanan hotel tidak ditemukan.' });
    if (String(order.status || '').toUpperCase() !== 'CONFIRMED' || !order.booking) {
        return res.status(409).json({ success: false, message: 'Invoice dapat dicetak setelah reservasi hotel terkonfirmasi.' });
    }
    await sendHotelInvoiceEmail(order); // Retry email delivery when a confirmed invoice is reopened.
    const invoiceNo = 'TSH-' + token.slice(0, 12).toUpperCase();
    const pdf = createHotelInvoicePdf(order);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Invoice-TwidyShop-' + invoiceNo + '.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(pdf);
});

app.get('/api/hotels/order/:token', async (req, res) => {
    const cfg = getNuiteeConfig();
    if (!cfg) return res.status(503).json({ success: false, message: 'Layanan hotel belum dikonfigurasi.' });
    const reference = String(req.params.token || '').trim();
    const isPublicId = /^HT-[A-F0-9]{10}$/i.test(reference);
    const token = reference.toLowerCase();
    if (!isPublicId && !/^[a-f0-9]{48}$/.test(token)) return res.status(400).json({ success: false, message: 'Referensi pesanan tidak valid.' });
    const orders = readHotelOrders();
    const index = orders.findIndex(item => isPublicId ? hotelPublicOrderId(item) === reference.toUpperCase() : item.token === token);
    if (index < 0) return res.status(404).json({ success: false, message: 'Pesanan hotel tidak ditemukan.' });
    const order = orders[index];
    if (order.booking?.bookingId) {
        try {
            const latest = await axios.get(NUITEE_BOOK_BASE + '/bookings/' + encodeURIComponent(order.booking.bookingId), nuiteeRequestConfig(cfg.apiKey, 15000));
            const booking = latest.data?.data || latest.data || {};
            if (booking && typeof booking === 'object') {
                order.booking = { ...order.booking, ...booking };
                order.status = String(booking.status || order.status).toUpperCase().replace('CANCELED','CANCELLED');
                const refundedRaw = booking.amountRefunded ?? booking.amount_refunded ?? order.cancellation?.refundAmount;
                const refunded = refundedRaw == null ? null : Number(refundedRaw);
                const refundedAt = booking.refundedAt || booking.refunded_at || order.cancellation?.refundedAt || null;
                if (['CANCELLED','CANCELLED_WITH_CHARGES'].includes(order.status)) {
                    const feeRaw = booking.cancellationFee ?? booking.cancellation_fee ?? order.cancellation?.cancellationFee;
                    if (!order.cancellation) order.cancellation = {
                        status: order.status, cancellationFee: feeRaw == null ? null : Number(feeRaw),
                        refundAmount: refunded == null || !Number.isFinite(refunded) ? null : refunded,
                        currency: booking.currency || order.currency || 'IDR',
                        refundType: booking.refundType || booking.refund_type || null,
                        requestedAt: booking.cancelledAt || booking.cancelled_at || null,
                        cancelledAt: booking.cancelledAt || booking.cancelled_at || null,
                        refundedAt
                    };
                    else {
                        if (refunded != null && Number.isFinite(refunded)) order.cancellation.refundAmount = refunded;
                        if (feeRaw != null) order.cancellation.cancellationFee = Number(feeRaw);
                        order.cancellation.refundedAt = refundedAt;
                        order.cancellation.refundType = booking.refundType || booking.refund_type || order.cancellation.refundType;
                    }
                    order.refundStatus = refundedAt ? 'REFUNDED' : refunded != null && refunded > 0 ? 'PROCESSING' : feeRaw === 0 ? 'NO_REFUND' : (order.refundStatus || 'PENDING');
                }
                orders[index] = order; saveHotelOrders(orders);
                if (order.status === 'CONFIRMED') await sendHotelInvoiceEmail(order);
                if (['CANCELLED','CANCELLED_WITH_CHARGES'].includes(order.status) && order.cancellation) await sendHotelCancellationEmail(order);
            }
        } catch (error) { console.warn('[Nuitee Hotel Booking Refresh]', error.response?.status || '', error.message); }
    }
    return res.json({ success: true, order: hotelOrderPublicView(order) });
});

const PORT = process.env.PORT || 3000;

function getNuiteeFlightsConfig() {
 const apiKey=String(process.env.NUITEE_FLIGHTS_API_KEY||'').trim();
 const environment=String(process.env.NUITEE_FLIGHTS_ENV||'sandbox').trim().toLowerCase();
 if(!apiKey||!['sandbox','production'].includes(environment))return null;
 if(environment==='sandbox'&&!apiKey.startsWith('sand_'))return null;
 if(environment==='production'&&!apiKey.startsWith('prod_'))return null;
 return {apiKey,environment};
}
app.get('/api/flights/config',(req,res)=>{
 const cfg=getNuiteeFlightsConfig();res.setHeader('Cache-Control','no-store');
 res.json({enabled:Boolean(cfg),environment:cfg?.environment||'not_configured'});
});
app.post('/api/flights/search',flightRateLimit('search',30,60*1000),async(req,res)=>{
 const cfg=getNuiteeFlightsConfig();
 if(!cfg)return res.status(503).json({success:false,message:'Pencarian pesawat belum dikonfigurasi. Periksa NUITEE_FLIGHTS_API_KEY dan NUITEE_FLIGHTS_ENV.'});
 const raw=Array.isArray(req.body?.legs)?req.body.legs:[];
 const adults=Number.parseInt(req.body?.adults,10),children=Number.parseInt(req.body?.children||0,10),infants=Number.parseInt(req.body?.infants||0,10),currency=String(req.body?.currency||'IDR').trim().toUpperCase();
 const cabinInput=String(req.body?.cabinClass||req.body?.cabin||'ECONOMY').trim().toUpperCase().replace(/[- ]/g,'_');
 const cabinClass=({ECONOMY:'ECONOMY',PREMIUM_ECONOMY:'PREMIUM_ECONOMY',BUSINESS:'BUSINESS',FIRST:'FIRST'})[cabinInput];
 const dateOk=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&!Number.isNaN(Date.parse(String(v)+'T00:00:00Z'));
 const legs=raw.slice(0,2).map((x,i)=>({origin:String(x?.origin||'').trim().toUpperCase(),destination:String(x?.destination||'').trim().toUpperCase(),date:String(x?.date||'').trim(),...(raw.length===2?{direction:i===0?'OUTBOUND':'INBOUND'}:{})}));
 if(raw.length<1||raw.length>2||legs.some(x=>!/^[A-Z]{3}$/.test(x.origin)||!/^[A-Z]{3}$/.test(x.destination)||x.origin===x.destination||!dateOk(x.date)||x.date<new Date().toISOString().slice(0,10))||(legs.length===2&&(legs[0].origin!==legs[1].destination||legs[0].destination!==legs[1].origin||legs[1].date<legs[0].date))||!Number.isInteger(adults)||adults<1||adults>9||!Number.isInteger(children)||children<0||children>4||!Number.isInteger(infants)||infants<0||infants>4||infants>adults||!cabinClass||!/^[A-Z]{3}$/.test(currency))return res.status(400).json({success:false,message:'Rute, tanggal, kelas kabin, atau jumlah penumpang tidak valid.'});
 try{
  const searchBody={legs,adults,children,infants,cabinClass,currency,country:'ID'};
  const response=await axios.post(NUITEE_SEARCH_BASE+'/flights/rates',searchBody,nuiteeRequestConfig(cfg.apiKey,60000));
  if(response.data?.error)throw new Error(response.data.error.message||response.data.error.description||'Pencarian penerbangan tidak tersedia.');
  // Request a one-adult reference price separately; never divide a group fare by pax count.
  let adultResponse=response;
  if(adults!==1||children!==0||infants!==0){
   try{
    adultResponse=await axios.post(NUITEE_SEARCH_BASE+'/flights/rates',{...searchBody,adults:1,children:0,infants:0},nuiteeRequestConfig(cfg.apiKey,60000));
    if(adultResponse.data?.error)adultResponse=response;
   }catch(adultPriceError){
    console.warn('[Nuitee Flights Adult Price]',adultPriceError.response?.status||'',adultPriceError.response?.data?.error?.message||adultPriceError.message);
    adultResponse=response;
   }
  }
  const journeyKey=j=>(Array.isArray(j?.segments)?j.segments:[]).map(s=>[s?.carrier?.marketingCode||s?.carrier?.operatingCode||'',s?.flight?.marketingNumber||'',s?.departureTime||'',s?.arrivalTime||'',s?.originCode||'',s?.destinationCode||''].join(':')).join('|');
  const fareKey=o=>String(o?.fare?.brand||o?.fare?.name||o?.fare?.family||o?.fare?.fareFamily||o?.fare?.cabin||'');
  const adultPrices=new Map(),adultJourneyOfferCounts=new Map();
  for(const group of(Array.isArray(adultResponse.data?.data)?adultResponse.data.data:[]))for(const journey of(Array.isArray(group?.journeys)?group.journeys:[])){
   const key=journeyKey(journey),adultOffers=(Array.isArray(journey?.offers)?journey.offers:[]).filter(o=>Number(o?.pricing?.display?.total)>0);
   adultJourneyOfferCounts.set(key,adultOffers.length);
   for(const offer of adultOffers){
    const fare=fareKey(offer),price=Number(offer?.pricing?.display?.total);
    if(key&&fare&&Number.isFinite(price)&&price>0)adultPrices.set(key+'::'+fare,Math.min(adultPrices.get(key+'::'+fare)||Infinity,price));
    else if(key&&adultOffers.length===1&&Number.isFinite(price)&&price>0)adultPrices.set(key+'::__single__',price);
   }
  }
  // Independent one-way searches provide per-leg display prices; retain round-trip offer prices for payment.
  const oneWayPriceMaps=[];
  if(legs.length===2){
   for(const leg of legs){
    try{
     const oneWay=await axios.post(NUITEE_SEARCH_BASE+'/flights/rates',{legs:[{origin:leg.origin,destination:leg.destination,date:leg.date}],adults:1,children:0,infants:0,cabinClass,currency,country:'ID'},nuiteeRequestConfig(cfg.apiKey,60000));
     const priceMap=new Map(),counts=new Map();
     for(const group of(Array.isArray(oneWay.data?.data)?oneWay.data.data:[]))for(const j of(Array.isArray(group?.journeys)?group.journeys:[])){
      const jk=journeyKey(j),offers=(Array.isArray(j?.offers)?j.offers:[]).filter(x=>Number(x?.pricing?.display?.total)>0);counts.set(jk,offers.length);
      for(const x of offers){const fk=fareKey(x),p=Number(x?.pricing?.display?.total);if(jk&&fk&&Number.isFinite(p)&&p>0)priceMap.set(jk+'::'+fk,Math.min(priceMap.get(jk+'::'+fk)||Infinity,p));else if(jk&&offers.length===1&&p>0)priceMap.set(jk+'::__single__',p);}
     }
     oneWayPriceMaps.push({direction:leg.direction==='INBOUND'?'back':'go',priceMap,counts});
    }catch(e){console.warn('[Nuitee Flights One-way Display Price]',leg.origin,leg.destination,e.response?.status||'',e.message);}
   }
  }
  const segmentKey=segments=>(segments||[]).map(s=>[s?.carrier?.marketingCode||s?.carrier?.operatingCode||'',s?.flight?.marketingNumber||'',s?.departureTime||'',s?.arrivalTime||'',s?.originCode||'',s?.destinationCode||''].join(':')).join('|');
  const groups=Array.isArray(response.data?.data)?response.data.data:[],data=[];
  for(const group of groups)for(const journey of(Array.isArray(group?.journeys)?group.journeys:[])){
   const segments=Array.isArray(journey?.segments)?journey.segments:[];
   const key=journeyKey(journey);
   const offers=(Array.isArray(journey?.offers)?journey.offers:[]).map(o=>{
    const fare=fareKey(o),adultPrice=adultPrices.get(key+'::'+fare)??(adultJourneyOfferCounts.get(key)===1?adultPrices.get(key+'::__single__'):null),displayPrices={};
    for(const leg of legs){
     const direction=leg.direction==='INBOUND'?'back':'go',marked=segments.filter(seg=>String(seg?.direction||'').toUpperCase()===(direction==='go'?'OUTBOUND':'INBOUND'));
     const routeSegments=marked.length?marked:segments.filter(seg=>String(seg?.originCode||'').toUpperCase()===(direction==='go'?leg.origin:leg.destination)&&String(seg?.destinationCode||'').toUpperCase()===(direction==='go'?leg.destination:leg.origin));
     const source=oneWayPriceMaps.find(x=>x.direction===direction);
     if(source&&routeSegments.length){const rk=segmentKey(routeSegments),p=source.priceMap.get(rk+'::'+fare)??(source.counts.get(rk)===1?source.priceMap.get(rk+'::__single__'):null);if(Number.isFinite(p)&&p>0)displayPrices[direction]=p;}
    }
    return {offerId:String(o?.offerId||''),price:Number(o?.pricing?.display?.total||0),adultPrice:adultPrice||null,displayPrices,currency:String(o?.pricing?.display?.currency||currency),baggage:o?.baggage??null,seats:o?.seats??o?.fare?.seatsRemaining??null,fare:o?.fare||null,segmentFares:o?.segmentFares||[],terms:o?.terms||null,expiration:o?.expiration||null};
   }).filter(o=>o.offerId&&Number.isFinite(o.price)&&o.price>0);
   if(segments.length&&offers.length)data.push({segments,offers,totalDuration:journey.totalDuration||null});
  }
  data.sort((a,b)=>Math.min(...a.offers.map(x=>x.price))-Math.min(...b.offers.map(x=>x.price)));
  return res.json({success:true,data,count:data.reduce((n,x)=>n+x.offers.length,0),sessionId:response.data?.sessionId||response.data?.data?.[0]?.sessionId||null,environment:cfg.environment});
 }catch(error){
  const detail=error.response?.data?.error?.message||error.response?.data?.error?.description||error.response?.data?.message;
  console.error('[Nuitee Flights Search]',error.response?.status||'',detail||error.message);
  return res.status(502).json({success:false,message:detail||'Pencarian penerbangan sedang bermasalah. Silakan coba lagi.'});
 }
});
app.post('/api/flights/verify',flightRateLimit('verify',30,60*1000),async(req,res)=>{
 const cfg=getNuiteeFlightsConfig();
 if(!cfg)return res.status(503).json({success:false,message:'Verifikasi penerbangan belum dikonfigurasi.'});
 const offerId=String(req.body?.offerId||'').trim(),sessionId=String(req.body?.sessionId||'').trim();
 if(!offerId||offerId.length>4096||/[\r\n]/.test(sessionId)||sessionId.length>64)return res.status(400).json({success:false,message:'Pilihan tiket tidak valid atau sudah kedaluwarsa.'});
 try{
  const response=await axios.post(NUITEE_SEARCH_BASE+'/flights/verify',{offerId,...(sessionId?{sessionId}:{})},nuiteeRequestConfig(cfg.apiKey,45000));
  if(response.data?.error)throw new Error(response.data.error.message||response.data.error.description||'Verifikasi tiket gagal.');
  const first=Array.isArray(response.data?.data)?response.data.data[0]:null,journey=first?.journey||first;
  if(!journey||typeof journey!=='object')throw new Error('Provider tidak mengembalikan detail verifikasi tiket.');
  const bookingRequirements=first?.bookingRequirements||journey.bookingRequirements||first?.requirements||journey.requirements||null;
  return res.json({success:true,journey,changes:first?.changes||journey.changes||null,bookingRequirements});
 }catch(error){
  const detail=error.response?.data?.error?.message||error.response?.data?.error?.description||error.response?.data?.message;
  console.error('[Nuitee Flights Verify]',error.response?.status||'',detail||error.message);
  return res.status(502).json({success:false,message:detail||'Harga atau ketersediaan tiket berubah. Silakan cari ulang.'});
 }
});


const flightOrdersFile = path.join(__dirname, 'flight_orders.json');
const readFlightOrders = () => {
 if (!fs.existsSync(flightOrdersFile)) return [];
 const data = JSON.parse(fs.readFileSync(flightOrdersFile, 'utf8'));
 if (!Array.isArray(data)) throw new Error('Flight orders file has an invalid format; refusing to overwrite it.');
 return data;
};
const saveFlightOrders = data => {
 const tempFile = `${flightOrdersFile}.${process.pid}.tmp`;
 const serialized = JSON.stringify(data.slice(-3000), null, 2);
 fs.writeFileSync(tempFile, serialized, { encoding: 'utf8', mode: 0o600 });
 fs.renameSync(tempFile, flightOrdersFile);
 fs.chmodSync(flightOrdersFile, 0o600);
};
const flightPublicTicketData = value => {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
 const safe = {};
 for (const key of ['ticketedAt', 'ticketed_at', 'issuedAt', 'issued_at', 'confirmationId', 'confirmation_id', 'ticketNumber']) {
  const item = value[key];
  if ((typeof item === 'string' || typeof item === 'number') && String(item).length <= 100) safe[key] = item;
 }
 return Object.keys(safe).length ? safe : null;
};
const flightBookingInFlight = new Set();
// Serialize flight-order read/modify/write requests within this Node process.
let flightStorageQueue = Promise.resolve();
let flightStoragePending = 0;
function flightStorageSerial(req, res, next) {
 if (flightStoragePending >= 100) return res.status(503).json({success:false,message:'Layanan pemesanan sedang sibuk. Coba lagi sebentar.'});
 flightStoragePending += 1;
 const previous = flightStorageQueue;
 let release;
 flightStorageQueue = new Promise(resolve => { release = resolve; });
 previous.then(() => {
  let finished = false;
  const done = () => {
   if (finished) return;
   finished = true;
   flightStoragePending = Math.max(0, flightStoragePending - 1);
   release();
  };
  res.once('finish', done);
  // A disconnected client can emit "close" while an async provider request is
  // still running. Do not immediately unlock and allow another stale snapshot.
  res.once('close', () => {
   if (res.writableFinished) return done();
   setTimeout(done, 180000);
  });
  if (res.writableFinished) return done();
  try { next(); } catch (error) { done(); next(error); }
 }).catch(error => {
  flightStoragePending = Math.max(0, flightStoragePending - 1);
  release();
  next(error);
 });
}
const flightRateBuckets = new Map();
function flightRateLimit(name, maxRequests, windowMs) {
 return (req, res, next) => {
  const ip = String(req.ip || req.socket?.remoteAddress || '').trim();
  if (!ip) return res.status(503).json({ success: false, message: 'Koneksi tidak dapat diverifikasi. Coba lagi.' });
  const now = Date.now(), key = name + ':' + ip;
  let bucket = flightRateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
  if (bucket.count >= maxRequests) {
   res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
   return res.status(429).json({ success: false, message: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
  }
  bucket.count += 1;
  flightRateBuckets.set(key, bucket);
  if (flightRateBuckets.size > 5000) {
   for (const [entry, value] of flightRateBuckets) if (value.resetAt <= now) flightRateBuckets.delete(entry);
  }
  return next();
 };
}
const flightPublicPassenger = passenger => ({ firstName: String(passenger?.firstName || passenger?.givenName || '').slice(0, 80), lastName: String(passenger?.lastName || passenger?.surname || '').slice(0, 80), passengerType: Number.isInteger(Number(passenger?.passengerType)) ? Number(passenger.passengerType) : null });
// Keep identity/document data out of persistent flight order records after provider prebook.
const flightStoredBooking = booking => booking && typeof booking === 'object' ? { ...booking, ...(Array.isArray(booking.passengers) ? { passengers: booking.passengers.map(flightPublicPassenger) } : {}) } : booking;
const flightPublicOrder = order => {
 const bookings=Array.isArray(order.bookings)&&order.bookings.length?order.bookings:(order.booking?[order.booking]:[]);
 return {
  orderToken: order.token, orderId: order.orderId, status: order.status, paymentStatus: order.paymentStatus,
  amount: order.amount, currency: order.currency, createdAt: order.createdAt,
  contact: order.contact ? { firstName: order.contact.firstName, lastName: order.contact.lastName, email: order.contact.email, phoneCountryCode: order.contact.phoneCountryCode || null, phoneNumber: order.contact.phoneNumber || null } : null,
  passengers: (Array.isArray(order.passengers) && order.passengers.length ? order.passengers : (Array.isArray(order.booking?.passengers) ? order.booking.passengers : [])).map(flightPublicPassenger),
  journey: order.booking?.journey || order.journey || null,
  baggage: order.baggage || order.booking?.journey?.baggage || order.journey?.baggage || null,
  segmentFares: Array.isArray(order.segmentFares) ? order.segmentFares : [], fare: order.fare || null,
  bookingId: order.booking?.bookingId || null, bookingRef: order.booking?.bookingRef || null,
  airlineLocators: Array.isArray(order.booking?.airlineLocators) ? order.booking.airlineLocators : [],
  ticketData: flightPublicTicketData(order.booking?.ticketData),
  bookings: bookings.map((booking,index)=>({
   leg: index===0?'go':index===1?'back':'other', bookingId:booking.bookingId||null,
   bookingRef:booking.bookingRef||null, status:String(booking.status||booking.bookingStatus||'').toUpperCase(),
   journey:booking.journey||null, passengers:Array.isArray(booking.passengers)?booking.passengers.map(flightPublicPassenger):[], pricing:booking.pricing||null, bookedServices:Array.isArray(booking.bookedServices)?booking.bookedServices:[], airlineLocators:Array.isArray(booking.airlineLocators)?booking.airlineLocators:[], ticketData:flightPublicTicketData(booking.ticketData)
  })),
  message: order.publicMessage || null
 };
};
app.post('/api/flights/prebook', flightRateLimit('prebook',6,10*60*1000), flightStorageSerial, async (req,res) => {
 const cfg=getNuiteeFlightsConfig();
 if(!cfg)return res.status(503).json({success:false,message:'Booking pesawat belum dikonfigurasi.'});
 const offerId=String(req.body?.offerId||'').trim(),sessionId=String(req.body?.sessionId||'').trim();
 const contact=req.body?.contact||{},passengers=Array.isArray(req.body?.passengers)?req.body.passengers:[];
 const firstName=String(contact.firstName||'').trim().slice(0,80),lastName=String(contact.lastName||'').trim().slice(0,80);
 const email=String(contact.email||'').trim().toLowerCase().slice(0,160);
 const phoneCountryCode=String(contact.phoneCountryCode||'').replace(/\D/g,'').slice(0,4);
 const phoneNumber=String(contact.phoneNumber||'').replace(/\D/g,'').slice(0,20);
 const cleanPassengers=passengers.slice(0,17).map(p=>({
  passengerType:Number(p.passengerType),firstName:String(p.firstName||'').trim().slice(0,80),lastName:String(p.lastName||'').trim().slice(0,80),
  birthday:String(p.birthday||''),gender:String(p.gender||'').toUpperCase(),nationality:String(p.nationality||'').toUpperCase(),nik:String(p.nik||'').replace(/\D/g,'').slice(0,16),
  ...(p.documentType?{documentType:String(p.documentType).toLowerCase()}:{}),...(p.documentNumber?{documentNumber:String(p.documentNumber).trim().slice(0,40)}:{}),
  ...(p.documentIssueCountry?{documentIssueCountry:String(p.documentIssueCountry).toUpperCase()}:{}),...(p.documentExpiry?{documentExpiry:String(p.documentExpiry)}:{})
 }));
 const validDate=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;};
 if(!offerId||offerId.length>5000||sessionId.length>64||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!firstName||!lastName||phoneCountryCode.length<1||phoneNumber.length<6||!cleanPassengers.length||cleanPassengers.some(p=>![0,1,2].includes(p.passengerType)||!p.firstName||!p.lastName||!validDate(p.birthday)||!['M','F'].includes(p.gender)||!/^[A-Z]{2}$/.test(p.nationality)||(p.nationality==='ID'&&!/^\d{16}$/.test(p.nik))||(p.nik&&!/^\d{16}$/.test(p.nik))||(p.documentExpiry&&!validDate(p.documentExpiry))||(p.documentNumber&&(!p.documentType||!p.documentIssueCountry||! /^[A-Z]{2}$/.test(p.documentIssueCountry)||!p.documentExpiry||!validDate(p.documentExpiry)||Date.parse(p.documentExpiry+'T23:59:59Z')<=Date.now()))||(p.documentType&&!p.documentNumber))){
  return res.status(400).json({success:false,message:'Periksa data kontak dan seluruh data penumpang. Tanggal lahir, jenis kelamin, kewarganegaraan, serta dokumen perjalanan wajib lengkap.'});
 }
 try{
  const providerPassengers=cleanPassengers.map(p=>{
   const out={...p};delete out.nik;
   // Domestic WNI: use the already-collected NIK as the KTP document.
   // KTP has lifetime validity; Nuitee's provider validation requires an expiry date,
   // so use a far-future technical date only when no explicit document expiry exists.
   if(p.nationality==='ID'&&/^\d{16}$/.test(p.nik)&&!p.documentNumber){
    out.documentType='id_card';
    out.documentNumber=p.nik;
    out.documentIssueCountry='ID';
    out.documentExpiry='2099-12-31';
   }
   return out;
  });
  const body={offerId,usePaymentSdk:true,contact:{firstName,lastName,email,phoneCountryCode,phoneNumber},passengers:providerPassengers,...(sessionId?{sessionId}:{})};
  const response=await axios.post(NUITEE_SEARCH_BASE+'/flights/prebooks',body,nuiteeRequestConfig(cfg.apiKey,90000));
  if(response.data?.error)throw new Error(response.data.error.message||response.data.error.description||'Prebook penerbangan gagal.');
  const data=Array.isArray(response.data?.data)?response.data.data[0]:response.data?.data||{};
  if(!data.prebookId||!data.transactionId||!data.secretKey)throw new Error('Nuitee tidak mengembalikan sesi pembayaran lengkap.');
  const amount=Number(data.price??data.booking?.journey?.pricing?.display?.total);
  const currency=String(data.currency||data.booking?.journey?.pricing?.display?.currency||'IDR').toUpperCase();
  if(!Number.isFinite(amount)||amount<=0)throw new Error('Harga final dari Nuitee tidak valid.');
  const token=crypto.randomBytes(24).toString('hex'),orders=readFlightOrders();
  const order={
   token,orderId:'FL-'+crypto.randomBytes(5).toString('hex').toUpperCase(),status:'PAYMENT_PENDING',paymentStatus:'PENDING',
   environment:cfg.environment,prebookId:data.prebookId,transactionId:data.transactionId,
   amount,currency,contact:{firstName,lastName,email,phoneCountryCode,phoneNumber},
   passengers:cleanPassengers.map(p=>({firstName:p.firstName,lastName:p.lastName,passengerType:p.passengerType})),journey:data.booking?.journey||null,
   baggage:req.body?.baggage??data.booking?.journey?.baggage??null,
   segmentFares:Array.isArray(req.body?.segmentFares)?req.body.segmentFares.slice(0,30):[],fare:req.body?.fare&&typeof req.body.fare==='object'?req.body.fare:null,
   createdAt:new Date().toISOString()
  };
  orders.push(order);saveFlightOrders(orders);
  return res.json({success:true,orderToken:token,amount,currency,publicKey:cfg.environment==='production'?'live':'sandbox',secretKey:data.secretKey,
   returnUrl:'/?flight_payment=success&ref='+token+'&tid='+encodeURIComponent(data.transactionId)+'&pid='+encodeURIComponent(data.prebookId)});
 }catch(error){
  const upstream=error.response?.data||{},apiError=upstream.error||{},detail=apiError.description||apiError.message||upstream.description||upstream.message||error.message;const field=apiError.key||apiError.field||upstream.key||'';
  console.error('[Nuitee Flights Prebook]',error.response?.status||'',field,detail);
  return res.status(502).json({success:false,message:(field?field+': ':'')+String(detail||'Harga atau ketersediaan tiket berubah. Silakan cari ulang.').slice(0,300)});
 }
});
function flightPdfEscape(v){return String(v??'-').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E]/g,' ').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');}
function createFlightTicketPdf(order){
 const bookings=Array.isArray(order.bookings)&&order.bookings.length?order.bookings:(order.booking?[order.booking]:[]);
 const pax=Array.isArray(order.passengers)&&order.passengers.length?order.passengers:(bookings[0]?.passengers||[]);
 const segments=bookings.flatMap(b=>Array.isArray(b.journey?.segments)?b.journey.segments:[]);
 const unique=[];const seen=new Set();for(const s of segments){const k=[s.originCode||s.origin?.code,s.destinationCode||s.destination?.code,s.departureTime||s.departureDateTime,s.flight?.marketingNumber||s.flight?.number||s.flightNumber].join('|');if(!seen.has(k)){seen.add(k);unique.push(s);}}
 const pnrs=[...new Set(bookings.flatMap(b=>(b.airlineLocators||[]).map(x=>x.airlinePnr||x.pnr).filter(Boolean)))];
 const tickets=[...new Set(bookings.flatMap(b=>{const d=b.ticketData||{};return [d.ticketNumber,d.ticketNo,d.number,d.documentNumber].filter(Boolean);}).map(String).filter(n=>!pnrs.some(p=>String(p).toUpperCase()===n.toUpperCase())))];
 const esc=flightPdfEscape, pages=[];
 const money=v=>Number.isFinite(Number(v))?'Rp '+new Intl.NumberFormat('id-ID',{maximumFractionDigits:0}).format(Number(v)):'-';
 const date=v=>{if(!v)return '-';const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'});};
 const get=(...v)=>v.find(x=>x!==undefined&&x!==null&&x!=='')??'-';
 const baggageText=v=>{if(typeof v==='string')return v;if(!v||typeof v!=='object')return v?' '+v:'';if(Array.isArray(v))return v.map(baggageText).filter(Boolean).join(', ');const inc=Array.isArray(v.included)?v.included:[];if(inc.length)return inc.map(x=>[x.bagType,x.weightKg??x.weight?(String(x.weightKg??x.weight)+' kg'):''].filter(Boolean).join(' ')).join(', ');return get(v.description,v.text,v.label,v.weightKg?(v.weightKg+' kg'):'');};
 const page=(draw)=>{const a=[];const rect=(x,y,w,h,c)=>a.push(c+' rg '+x+' '+(842-y-h)+' '+w+' '+h+' re f');const line=(x,y,w,c='0.78 0.84 0.92')=>a.push(c+' RG 0.7 w '+x+' '+(842-y)+' m '+(x+w)+' '+(842-y)+' l S');const txt=(x,y,size,t,b=false,c='0.08 0.15 0.29')=>a.push(c+' rg BT /'+(b?'F2':'F1')+' '+size+' Tf 1 0 0 1 '+x+' '+(842-y-size)+' Tm ('+esc(t)+') Tj ET');const box=(x,y,w,h,fill='0.96 0.98 1')=>{rect(x,y,w,h,fill);a.push('0.78 0.85 0.94 RG 0.7 w '+x+' '+(842-y-h)+' '+w+' '+h+' re S');};draw({a,rect,line,txt,box});pages.push(a.join('\n'));};
 const airlineName=s=>get(s.carrier?.marketingName,s.carrier?.name,s.airlineName,s.airline?.name,'Maskapai');
 const flightNo=s=>get(s.flight?.marketingNumber,s.flight?.number,s.flightNumber,s.flightNo,'');
 const code=(v)=>typeof v==='string'?v:get(v?.code,v?.iataCode,v?.iata,v?.name);
 const airportName=v=>typeof v==='object'&&v?get(v.name,v.airportName,v.city,''):'';
 const dep=s=>get(s.departureTime,s.departureDateTime,s.departure?.dateTime,s.departure?.datetime,s.departure?.at);
 const arr=s=>get(s.arrivalTime,s.arrivalDateTime,s.arrival?.dateTime,s.arrival?.datetime,s.arrival?.at);
 const orderId=String(order.orderId||'-'), bookingRef=bookings.map(b=>b.bookingRef).filter(Boolean).join(', ')||'-';
 const passengerName=p=>[p.firstName,p.lastName].filter(Boolean).join(' ')||[p.givenName,p.surname].filter(Boolean).join(' ')||p.name||'Penumpang';
 const currency=String(order.currency||'IDR').toUpperCase();
 page(({rect,line,txt,box})=>{
  rect(0,0,595,842,'1 1 1');rect(0,0,595,88,'0.02 0.18 0.39');rect(0,82,595,6,'0.05 0.58 0.91');
  txt(34,24,23,'TWIDYSHOP',true,'1 1 1');txt(35,55,9,'YOUR TRAVEL COMPANION',false,'0.78 0.88 1');txt(455,28,20,'E-TICKET',true,'1 1 1');
  txt(34,108,9,'ORDER ID',false,'0.36 0.43 0.54');txt(34,124,13,orderId,true);txt(225,108,9,'BOOKING REFERENCE',false,'0.36 0.43 0.54');txt(225,124,12,bookingRef,true);txt(445,108,9,'PNR MASKAPAI',false,'0.36 0.43 0.54');txt(445,124,12,pnrs.join(', ')||'-',true);
  line(34,151,527);
  let y=169;
  const segmentRows=Math.ceil(unique.length/2);
  const segmentCardH=58,segmentGap=6;
  unique.forEach((s,i)=>{
   const col=i%2,row=Math.floor(i/2),x=34+col*267,cy=y+row*(segmentCardH+segmentGap);
   const from=get(s.originCode,s.origin?.code,s.originIata,code(s.origin)),to=get(s.destinationCode,s.destination?.code,s.destinationIata,code(s.destination));
   const fromName=get(s.originName,airportName(s.origin),''),toName=get(s.destinationName,airportName(s.destination),'');
   box(x,cy,260,segmentCardH,'0.985 0.99 1');rect(x,cy,4,segmentCardH,'0.05 0.52 0.88');
   txt(x+10,cy+5,7,(i===0?'PENERBANGAN':'SEGMEN '+(i+1))+' | '+String(airlineName(s))+' '+String(flightNo(s)).slice(0,14),true,'0.05 0.40 0.72');
   txt(x+10,cy+17,12,String(from),true);txt(x+111,cy+19,8,'---->');txt(x+158,cy+17,12,String(to),true);
   txt(x+10,cy+33,6,String(fromName).slice(0,29));txt(x+158,cy+33,6,String(toName).slice(0,29));
   txt(x+10,cy+45,6,'BERANGKAT '+date(dep(s)).slice(0,19));txt(x+138,cy+45,6,'TIBA '+date(arr(s)).slice(0,19));
  });
  if(!unique.length){box(34,y,527,58);txt(50,y+18,10,'Rincian segmen belum tersedia dari data booking Nuitee.',true);y+=64;}
  else y+=segmentRows*(segmentCardH+segmentGap)-segmentGap+10;
  const paxRows=Math.ceil(pax.length/2),paxBoxH=Math.max(54,34+paxRows*12);
  box(34,y,527,paxBoxH,'0.94 0.97 1');txt(50,y+8,10,'DATA PENUMPANG ('+pax.length+')',true,'0.05 0.27 0.58');
  pax.forEach((p,i)=>{const col=i<paxRows?0:1,row=i<paxRows?i:i-paxRows;const kind=Number(p.passengerType)===1?'Anak':Number(p.passengerType)===2?'Bayi':'Dewasa';txt(col===0?50:310,y+24+row*12,8,(i+1)+'. '+passengerName(p).slice(0,34)+' ('+kind+')');});
  y+=paxBoxH+8;
  txt(34,y+2,9,'FASILITAS & LAYANAN',true,'0.05 0.27 0.58');
  const facility=unique.map(s=>baggageText(get(s.baggage,s.baggageAllowance,s.checkedBaggage,s.fare?.baggage,s.fare?.baggageAllowance))).filter(x=>x&&x!=='-');
  const services=bookings.flatMap(b=>Array.isArray(b.bookedServices)?b.bookedServices:[]).map(x=>get(x.name,x.description,x.serviceName,x.type)).filter(x=>x&&x!=='-');
  const facilities=[...new Set([...facility,...services])];
  txt(34,y+15,7,facilities.length?facilities.join(' | ').slice(0,145):'Rincian bagasi/layanan tidak tersedia dari provider. Periksa ketentuan fare dan maskapai.');
  txt(34,y+27,7,'CHECK-IN: Periksa jadwal dan pembukaan check-in pada situs/aplikasi resmi maskapai.');
  txt(34,y+38,7,'Siapkan kode booking (PNR) dan nama penumpang sesuai dokumen perjalanan.');
  const ticketLabel=tickets.length?tickets.join(', '):'Nomor e-ticket resmi belum tersedia pada data provider';
  box(34,y+51,527,37,'0.97 0.98 1');txt(48,y+61,8,'NOMOR E-TICKET',false,'0.36 0.43 0.54');txt(160,y+61,9,ticketLabel.slice(0,72),true);
  if(y+96>785){txt(34,780,6,'Untuk itinerary/penumpang yang sangat banyak, rincian lanjutan dapat diminta melalui bantuan TwidyShop.',false,'0.36 0.43 0.54');}

 });
 page(({rect,line,txt,box})=>{
  rect(0,0,595,842,'1 1 1');rect(0,0,595,88,'0.02 0.18 0.39');rect(0,82,595,6,'0.05 0.58 0.91');
  txt(34,24,23,'TWIDYSHOP',true,'1 1 1');txt(35,55,9,'BUKTI PEMBELIAN',false,'0.78 0.88 1');txt(422,28,18,'RECEIPT',true,'1 1 1');
  txt(34,111,21,'Bukti Pembelian (Receipt)',true);txt(34,140,10,'Nomor: '+orderId+'   |   Tanggal: '+date(order.confirmedAt||order.updatedAt||order.createdAt));
  line(34,166,527,'0.05 0.52 0.88');
  txt(34,185,12,'DETAIL PEMBAYARAN',true,'0.05 0.27 0.58');
  const contact=[order.contact?.firstName,order.contact?.lastName].filter(Boolean).join(' ')||'-';
  txt(34,211,10,'Nama pemesan: '+contact);txt(34,230,10,'Email: '+get(order.contact?.email,'-'));txt(34,249,10,'No. kontak: '+[order.contact?.phoneCountryCode,order.contact?.phoneNumber].filter(Boolean).join(' ')||'-');
  txt(330,185,12,'DETAIL TRANSAKSI',true,'0.05 0.27 0.58');txt(330,211,10,'No. pesanan: '+orderId);txt(330,230,10,'Metode pembayaran: Nuitee Payment SDK');txt(330,249,10,'Status: LUNAS / TERKONFIRMASI',true,'0.05 0.55 0.32');
  line(34,276,527);txt(34,296,12,'DETAIL PEMESANAN',true,'0.05 0.27 0.58');
  txt(34,321,10,'Booking reference: '+bookingRef);txt(34,341,10,'PNR maskapai: '+(pnrs.join(', ')||'-'));
  line(34,367,527);txt(34,386,12,'DETAIL PENERBANGAN',true,'0.05 0.27 0.58');
  const rows=unique.slice(0,5);let yy=412;rect(34,yy,527,25,'0.88 0.93 0.99');txt(43,yy+7,9,'No.');txt(76,yy+7,9,'Jenis Barang');txt(190,yy+7,9,'Deskripsi');txt(490,yy+7,9,'Total');
  yy+=25;rows.forEach((s,i)=>{const desc=String(airlineName(s)+' '+flightNo(s)+' '+code(s.origin)+' - '+code(s.destination)+' '+date(dep(s))).slice(0,58);line(34,yy,527);txt(43,yy+7,9,String(i+1));txt(76,yy+7,9,'Tiket pesawat');txt(190,yy+7,8,desc);txt(490,yy+7,9,i===0?money(order.amount):'-');yy+=31;});
  if(!rows.length){line(34,yy,527);txt(43,yy+7,9,'1');txt(76,yy+7,9,'Tiket pesawat');txt(190,yy+7,9,'Pemesanan penerbangan');txt(490,yy+7,9,money(order.amount));yy+=31;}
  line(34,yy,527);yy+=18;txt(330,yy,10,'TOTAL PEMBAYARAN',true);txt(478,yy,11,money(order.amount),true,'0.05 0.27 0.58');
  box(34,yy+38,527,72,'0.94 0.97 1');txt(49,yy+51,11,'BUTUH BANTUAN?',true,'0.05 0.27 0.58');txt(49,yy+72,9,'Hubungi customer service TwidyShop melalui kanal bantuan di website.');
  txt(34,yy+132,10,'Dokumen ini merupakan bukti transaksi yang diterbitkan TwidyShop.',false,'0.36 0.43 0.54');
  rect(0,795,595,47,'0.02 0.18 0.39');txt(34,811,10,'Pesan mudah, perjalanan lebih menyenangkan  |  www.twidyshop.my.id',true,'1 1 1');
 });
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 7 0 R] /Count 2 >>'];
 const pageObj=(contentId)=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents '+contentId+' 0 R >>';
 objs.push(pageObj(6),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
 for(let i=0;i<2;i++){objs.push('<< /Length '+Buffer.byteLength(pages[i],'ascii')+' >>\nstream\n'+pages[i]+'\nendstream');if(i===0)objs.push(pageObj(8));}
 let pdf='%PDF-1.4\n',offs=[0];for(let i=0;i<objs.length;i++){offs.push(Buffer.byteLength(pdf,'ascii'));pdf+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n';}
 const x=Buffer.byteLength(pdf,'ascii');pdf+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n';for(let i=1;i<offs.length;i++)pdf+=String(offs[i]).padStart(10,'0')+' 00000 n \n';pdf+='trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF';return Buffer.from(pdf,'ascii');
}
async function sendFlightConfirmationEmail(order,orders,index){
 const key=process.env.RESEND_API_KEY,email=String(order?.contact?.email||'').trim().toLowerCase(),token=String(order?.token||'');
 if(!key||!email||!token||(order.flightEmailSentAt&&order.flightEmailType==='twidyshop-pdf-v3')||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return false;
 const bookings=Array.isArray(order.bookings)&&order.bookings.length?order.bookings:(order.booking?[order.booking]:[]);if(!bookings.length||!bookings.every(b=>String(b.status||b.bookingStatus||'').toUpperCase()==='CONFIRMED'))return false;order.status='CONFIRMED';
 const pnrs=[...new Set(bookings.flatMap(b=>(b.airlineLocators||[]).map(x=>x.airlinePnr||x.pnr).filter(Boolean)))];
 const ids=[...new Set(bookings.flatMap(b=>{const d=b.ticketData||{};return [d.ticketNumber,d.ticketNo,d.number,d.documentNumber].filter(Boolean);}).map(String).filter(n=>!pnrs.some(p=>String(p).toUpperCase()===n.toUpperCase())))];
 const esc=v=>String(v??'-').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const segments=bookings.flatMap(b=>Array.isArray(b.journey?.segments)?b.journey.segments:[]);
 const itinerary=segments.map(x=>'<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb">'+esc((x.carrier?.marketingName||x.carrier?.name||x.airlineName||'Maskapai')+' '+(x.flight?.marketingNumber||x.flight?.number||x.flightNumber||''))+'</td><td style="padding:8px;border-bottom:1px solid #e5e7eb">'+esc((x.originCode||x.origin?.code||'-')+' → '+(x.destinationCode||x.destination?.code||'-'))+'</td><td style="padding:8px;border-bottom:1px solid #e5e7eb">'+esc(x.departureTime||x.departureDateTime||'-')+'</td></tr>').join('');
 const html='<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#172033;line-height:1.6"><div style="background:#0b1730;color:#fff;padding:22px;border-radius:14px 14px 0 0"><b style="font-size:20px;letter-spacing:2px">TWIDYSHOP</b><div style="color:#bfdbfe">Dokumen perjalanan terlampir</div></div><div style="border:1px solid #e5e7eb;padding:22px;border-radius:0 0 14px 14px"><h2>Pemesanan Anda terkonfirmasi</h2><p>Pembayaran diterima dan Nuitee telah mengonfirmasi booking penerbangan Anda. Dokumen perjalanan PDF TwidyShop terlampir.</p><p><b>Order ID:</b> '+esc(order.orderId)+'<br><b>Booking reference:</b> '+esc(bookings.map(b=>b.bookingRef).filter(Boolean).join(', ')||'-')+'<br><b>PNR maskapai:</b> '+esc(pnrs.join(', ')||'-')+(ids.length?'<br><b>Nomor e-ticket:</b> '+esc(ids.join(', ')):'')+'</p>'+(itinerary?'<table style="width:100%;border-collapse:collapse;font-size:13px"><tr><th align="left">Maskapai</th><th align="left">Rute</th><th align="left">Berangkat</th></tr>'+itinerary+'</table>':'')+'<p style="font-size:12px;color:#64748b">PDF terlampir merupakan dokumen perjalanan yang dibuat TwidyShop dari data Nuitee, bukan file e-ticket resmi maskapai. PNR bukan nomor e-ticket.</p></div></div>';
 try{const pdf=createFlightTicketPdf(order),filename='Dokumen-Tiket-'+String(order.orderId||'TwidyShop').replace(/[^A-Za-z0-9-]/g,'')+'.pdf';await axios.post('https://api.resend.com/emails',{from:'Twidy Shop <noreply@twidyshop.my.id>',to:email,subject:'Dokumen tiket penerbangan - '+String(order.orderId||''),html,attachments:[{filename,content:pdf.toString('base64')}]},{headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'twidyshop-flight-pdf-v3-'+token},timeout:25000});order.flightEmailSentAt=new Date().toISOString();order.flightEmailType='twidyshop-pdf-v3';orders[index]=order;saveFlightOrders(orders);return true;}catch(error){console.error('[Resend Flight PDF]',order.orderId,error.response?.data||error.message);return false;}
}

app.post('/api/flights/complete',flightRateLimit('complete',12,60*1000),flightStorageSerial,async(req,res)=>{
 const cfg=getNuiteeFlightsConfig();if(!cfg)return res.status(503).json({success:false,message:'Booking pesawat belum dikonfigurasi.'});
 const token=String(req.body?.orderToken||'').toLowerCase(),transactionId=String(req.body?.transactionId||''),prebookId=String(req.body?.prebookId||'');
 if(!/^[a-f0-9]{48}$/.test(token)||!transactionId||!prebookId)return res.status(400).json({success:false,message:'Referensi pembayaran tidak valid.'});
 const orders=readFlightOrders(),index=orders.findIndex(x=>x.token===token);if(index<0)return res.status(404).json({success:false,message:'Pesanan pesawat tidak ditemukan.'});
 const order=orders[index];
 if(order.environment!==cfg.environment)return res.status(409).json({success:false,message:'Environment pembayaran berbeda dari sesi pesanan.'});
 if(transactionId!==String(order.transactionId)||prebookId!==String(order.prebookId))return res.status(403).json({success:false,message:'Sesi pembayaran tidak cocok. Booking tidak diproses.'});
 if(order.status==='CONFIRMED'&&order.booking?.bookingId){if(!order.flightEmailSentAt||order.flightEmailType!=='twidyshop-pdf-v3')await sendFlightConfirmationEmail(order,orders,index);return res.json({success:true,order:flightPublicOrder(order)});}
 if(flightBookingInFlight.has(token)||order.status==='BOOKING_REQUESTED')return res.status(202).json({success:false,message:'Booking sedang diverifikasi. Jangan kirim pembayaran ulang.',order:flightPublicOrder(order)});
 if(order.status!=='PAYMENT_PENDING')return res.status(409).json({success:false,message:'Status pesanan tidak mengizinkan booking ulang.',order:flightPublicOrder(order)});
 flightBookingInFlight.add(token);order.status='BOOKING_REQUESTED';saveFlightOrders(orders);
 try{
  const response=await axios.post(NUITEE_SEARCH_BASE+'/flights/bookings',{
   prebookId:order.prebookId,payment:{method:'TRANSACTION_ID',transactionId:order.transactionId},clientReference:order.orderId
  },nuiteeRequestConfig(cfg.apiKey,90000));
  if(response.data?.error)throw new Error(response.data.error.message||response.data.error.description||'Konfirmasi booking gagal.');
  const payload=response.data?.data??response.data??{};
  const bookingItems=Array.isArray(payload)?payload:Array.isArray(payload.bookings)?payload.bookings:Array.isArray(payload.tickets)?payload.tickets:[payload];
  const bookings=bookingItems.flatMap(item=>Array.isArray(item?.booking)?item.booking:[item?.booking||item]).filter(item=>item&&item.bookingId);
  if(!bookings.length)throw new Error('Nuitee belum mengembalikan Booking ID yang dapat disimpan.');
  order.bookings=bookings.map(flightStoredBooking);order.booking=order.bookings[0];order.paymentStatus='PAID';order.paymentConfirmedAt=new Date().toISOString();
  const statuses=bookings.map(item=>String(item.status||item.bookingStatus||'').toUpperCase());
  if(statuses.every(status=>status==='CONFIRMED')){order.status='CONFIRMED';order.publicMessage='Seluruh tiket berhasil dikonfirmasi oleh Nuitee.';}
  else if(statuses.some(status=>['CREATED','PENDING','PENDING_CONFIRMATION'].includes(status))){order.status='PENDING_CONFIRMATION';order.publicMessage='Pembayaran diterima. Sebagian atau seluruh tiket masih menunggu konfirmasi maskapai.';}
  else {order.status='BOOKING_CHECK_REQUIRED';order.publicMessage='Pembayaran diterima. Status satu atau lebih tiket perlu diperiksa di Nuitee.';}
  order.completedAt=new Date().toISOString();orders[index]=order;saveFlightOrders(orders);
  if(order.status==='CONFIRMED')await sendFlightConfirmationEmail(order,orders,index);
  return res.status(order.status==='CONFIRMED'?200:202).json({success:order.status==='CONFIRMED',order:flightPublicOrder(order)});
 }catch(error){
  const detail=error.response?.data?.error?.message||error.response?.data?.message||error.response?.data?.error?.description;
  order.paymentStatus='VERIFY_REQUIRED';order.status='BOOKING_CHECK_REQUIRED';order.publicMessage='Status pembayaran atau booking belum dapat diverifikasi oleh Nuitee. Jangan lakukan pembayaran ulang. Simpan Order ID dan hubungi bantuan TwidyShop.';
  order.paymentVerificationRequired=true;order.bookingError=String(detail||error.message).slice(0,500);orders[index]=order;saveFlightOrders(orders);
  console.error('[Nuitee Flights Book]',error.response?.status||'',detail||error.message);
  return res.status(202).json({success:false,message:order.publicMessage,order:flightPublicOrder(order)});
 }finally{flightBookingInFlight.delete(token);}
});
app.get('/api/flights/order/:token', flightRateLimit('order-status',30,60*1000), flightStorageSerial, async (req,res)=>{
 const token=String(req.params.token||'').toLowerCase();if(!/^[a-f0-9]{48}$/.test(token))return res.status(400).json({success:false,message:'Referensi pesanan tidak valid.'});
 const orders=readFlightOrders(),index=orders.findIndex(x=>x.token===token);if(index<0)return res.status(404).json({success:false,message:'Pesanan tidak ditemukan.'});
 const order=orders[index],cfg=getNuiteeFlightsConfig();
 // Recover an interrupted booking with the same prebookId. Nuitee documents
 // POST /flights/bookings as idempotent for a given prebookId.
 if(cfg&&order.environment===cfg.environment&&['BOOKING_REQUESTED','BOOKING_CHECK_REQUIRED'].includes(String(order.status||'').toUpperCase())&&!flightBookingInFlight.has(token)){
  const lastAttempt=Date.parse(order.lastBookingRecoveryAttemptAt||'');
  const attempts=Number(order.bookingRecoveryAttempts||0);
  if((!Number.isFinite(lastAttempt)||Date.now()-lastAttempt>=60*1000)&&attempts<30){
   flightBookingInFlight.add(token);
   order.lastBookingRecoveryAttemptAt=new Date().toISOString();
   order.bookingRecoveryAttempts=attempts+1;
   orders[index]=order;saveFlightOrders(orders);
   try{
    const recovery=await axios.post(NUITEE_SEARCH_BASE+'/flights/bookings',{
     prebookId:order.prebookId,payment:{method:'TRANSACTION_ID',transactionId:order.transactionId},clientReference:order.orderId
    },nuiteeRequestConfig(cfg.apiKey,90000));
    if(recovery.data?.error)throw new Error(recovery.data.error.message||recovery.data.error.description||'Konfirmasi booking masih diproses.');
    const payload=recovery.data?.data??recovery.data??{};
    const items=Array.isArray(payload)?payload:Array.isArray(payload.bookings)?payload.bookings:Array.isArray(payload.tickets)?payload.tickets:[payload];
    const recovered=items.flatMap(item=>Array.isArray(item?.booking)?item.booking:[item?.booking||item]).filter(item=>item&&item.bookingId);
    if(!recovered.length)throw new Error('Nuitee belum mengembalikan Booking ID.');
    order.bookings=recovered.map(flightStoredBooking);order.booking=order.bookings[0];order.paymentStatus='PAID';order.paymentConfirmedAt=order.paymentConfirmedAt||new Date().toISOString();
    const states=recovered.map(item=>String(item.status||item.bookingStatus||'').toUpperCase());
    if(states.every(state=>state==='CONFIRMED')){order.status='CONFIRMED';order.publicMessage='Seluruh tiket berhasil dikonfirmasi oleh Nuitee.';}
    else if(states.some(state=>['CREATED','PENDING','PENDING_CONFIRMATION'].includes(state))){order.status='PENDING_CONFIRMATION';order.publicMessage='Pembayaran diterima. Tiket masih menunggu konfirmasi maskapai.';}
    else{order.status='BOOKING_CHECK_REQUIRED';order.publicMessage='Nuitee mengembalikan booking yang perlu diperiksa.';}
    order.completedAt=new Date().toISOString();order.bookingError=null;if(order.status==='CONFIRMED')await sendFlightConfirmationEmail(order,orders,index);
   }catch(recoveryError){
    const detail=recoveryError.response?.data?.error?.message||recoveryError.response?.data?.message||recoveryError.message;
    order.status='BOOKING_CHECK_REQUIRED';
    if(order.paymentStatus!=='PAID')order.paymentStatus='VERIFY_REQUIRED';
    order.publicMessage='Status pembayaran atau booking masih diverifikasi oleh Nuitee. Jangan lakukan pembayaran ulang.';
    order.bookingError=String(detail||'Status belum tersedia').slice(0,500);
    console.warn('[Nuitee Flights Recovery]',order.orderId,recoveryError.response?.status||'',detail||recoveryError.message);
   }finally{
    flightBookingInFlight.delete(token);
    orders[index]=order;saveFlightOrders(orders);
   }
  }
 }
 const trackedBookings=Array.isArray(order.bookings)&&order.bookings.length?order.bookings:(order.booking?[order.booking]:[]);
 if(cfg&&order.environment===cfg.environment&&trackedBookings.length&&trackedBookings.some(booking=>!['CANCELLED','CANCELLED_WITH_CHARGES','FAILED'].includes(String(booking.status||'').toUpperCase())&&(!['CONFIRMED'].includes(String(booking.status||'').toUpperCase())||!booking.ticketData||!Array.isArray(booking.journey?.segments)||!booking.journey.segments.length))){
  for(let i=0;i<trackedBookings.length;i++){
   const current=trackedBookings[i];if(!current.bookingId||['CANCELLED','CANCELLED_WITH_CHARGES','FAILED'].includes(String(current.status||'').toUpperCase())||(String(current.status||'').toUpperCase()==='CONFIRMED'&&current.ticketData&&Array.isArray(current.journey?.segments)&&current.journey.segments.length))continue;
   try{
    const latest=await axios.get(NUITEE_SEARCH_BASE+'/flights/bookings/'+encodeURIComponent(current.bookingId),nuiteeRequestConfig(cfg.apiKey,20000));
    const payload=latest.data?.data??latest.data??{},result=Array.isArray(payload)?payload[0]:payload,booking=result?.booking||result;
    if(booking?.bookingId)trackedBookings[i]=flightStoredBooking(booking);
   }catch(error){console.warn('[Nuitee Flights Status]',current.bookingId,error.response?.status||'',error.response?.data?.error?.message||error.message);}
  }
  order.bookings=trackedBookings;order.booking=trackedBookings[0]||order.booking;
  const statuses=trackedBookings.map(booking=>String(booking.status||booking.bookingStatus||'').toUpperCase());
  if(statuses.length&&statuses.every(status=>status==='CONFIRMED')){order.status='CONFIRMED';order.publicMessage='Seluruh tiket berhasil dikonfirmasi dan diterbitkan oleh maskapai.';}
  else if(statuses.some(status=>['PENDING_CONFIRMATION','CREATED','PENDING'].includes(status))){order.status='PENDING_CONFIRMATION';order.publicMessage='Pembayaran diterima. Sebagian atau seluruh tiket masih menunggu konfirmasi maskapai.';}
  else if(statuses.some(status=>status==='CANCELLED'||status==='CANCELLED_WITH_CHARGES')){order.status='BOOKING_CHECK_REQUIRED';order.publicMessage='Status salah satu tiket berubah menjadi pembatalan. Periksa detail setiap tiket.';}
  orders[index]=order;saveFlightOrders(orders);
 }
 if((String(order.status||'').toUpperCase()==='CONFIRMED'||trackedBookings.length&&trackedBookings.every(b=>String(b.status||b.bookingStatus||'').toUpperCase()==='CONFIRMED'))&&(!order.flightEmailSentAt||order.flightEmailType!=='twidyshop-pdf-v3'))await sendFlightConfirmationEmail(order,orders,index);
 return res.json({success:true,order:flightPublicOrder(order)});
});


app.get('/api/flights/ticket-info/:token', flightRateLimit('ticket-info',10,60*1000), flightStorageSerial, async (req,res)=>{
 const token=String(req.params.token||'').toLowerCase();
 if(!/^[a-f0-9]{48}$/.test(token))return res.status(400).json({success:false,message:'Referensi pesanan tidak valid.'});
 const orders=readFlightOrders(),index=orders.findIndex(x=>x.token===token);
 if(index<0)return res.status(404).json({success:false,message:'Pesanan pesawat tidak ditemukan.'});
 const order=orders[index],cfg=getNuiteeFlightsConfig();
 if(!cfg||order.environment!==cfg.environment)return res.status(503).json({success:false,message:'Konfigurasi Nuitee untuk environment pesanan tidak tersedia.'});
 if(String(order.status||'').toUpperCase()!=='CONFIRMED')return res.status(409).json({success:false,message:'Booking belum berstatus CONFIRMED.'});
 const bookings=Array.isArray(order.bookings)&&order.bookings.length?order.bookings:(order.booking?[order.booking]:[]);
 if(!bookings.length)return res.status(404).json({success:false,message:'Booking ID Nuitee belum tersedia.'});
 const results=[];
 for(const booking of bookings){
  const bookingId=String(booking.bookingId||'').trim();
  if(!bookingId)continue;
  const result={bookingId,success:false,bookingDetails:null,cancellationQuotes:null};
  try{
   // Read the authoritative booking record first. GET is read-only and includes ticketData when available.
   const response=await axios.get(NUITEE_SEARCH_BASE+'/flights/bookings/'+encodeURIComponent(bookingId),nuiteeRequestConfig(cfg.apiKey,30000));
   const root=response.data?.data??response.data??{};
   const record=Array.isArray(root)?(root[0]?.booking||root[0]||{}):(root.booking||root);
   const ticketData=record.ticketData&&typeof record.ticketData==='object'?record.ticketData:{};
   const airlineLocators=Array.isArray(record.airlineLocators)?record.airlineLocators:[];
   const airlineBookings=Array.isArray(record.order?.reference?.airlineBookings)?record.order.reference.airlineBookings:[];
   const details={
    status:record.status||null,
    paymentStatus:record.paymentStatus||null,
    bookingRef:record.bookingRef||null,
    ticketData:flightPublicTicketData(ticketData),recordFieldNames:Object.keys(record),orderReferenceKeys:Object.keys(record.order?.reference||{}),
    airlineLocators:airlineLocators.map(x=>({airlineCode:x.airlineCode||null,airlinePnr:x.airlinePnr||null})),
    airlineBookings:airlineBookings.map(x=>({airlineCode:x.airlineCode||null,airlineName:x.airlineName||null,airlinePnr:x.airlinePnr||null,pnr:x.pnr||null})),
    ticketLimitTime:record.ticketLimitTime||null,
    lastRefreshedAt:record.lastRefreshedAt||null
   };
   result.success=true;result.bookingDetails=details;
   booking.bookingDetailsLookup={checkedAt:new Date().toISOString(),...details};
   // Keep the cancellation quote as a separate read-only source for ticketNumber, when supplied.
   try{
    const quoteResponse=await axios.get(NUITEE_SEARCH_BASE+'/flights/bookings/'+encodeURIComponent(bookingId)+'/cancellations',nuiteeRequestConfig(cfg.apiKey,30000));
    const quotePayload=quoteResponse.data?.data??quoteResponse.data??{};
    const quotes=Array.isArray(quotePayload)?quotePayload:[quotePayload];
    const normalized=quotes.map(q=>({
     pnr:q.pnr||null,confidence:q.confidence||null,timestamp:q.timestamp||null,
     tickets:(Array.isArray(q.tickets)?q.tickets:[]).map(t=>({
      ticketNumber:t.ticketNumber||null,status:t.status||null,
      isRefundable:t.isRefundable??null,isVoidable:t.isVoidable??null
     }))
    }));
    result.cancellationQuotes=normalized;
    booking.ticketLookup={checkedAt:new Date().toISOString(),quotes:normalized};
   }catch(quoteError){
    result.cancellationQuoteError={httpStatus:quoteError.response?.status||null,message:String(quoteError.response?.data?.error?.message||quoteError.response?.data?.message||quoteError.message||'Quote tidak tersedia').slice(0,250)};
   }
   const actualTicketNumbers=(result.cancellationQuotes||[]).flatMap(q=>q.tickets||[]).map(t=>t.ticketNumber).filter(Boolean);
   const knownPnrs=[...details.airlineLocators.map(x=>x.airlinePnr),...details.airlineBookings.flatMap(x=>[x.airlinePnr,x.pnr]),...(result.cancellationQuotes||[]).map(x=>x.pnr)].filter(Boolean).map(x=>String(x).trim().toUpperCase());
   result.verifiedTicketNumbers=actualTicketNumbers.filter(number=>String(number).trim()&&!knownPnrs.includes(String(number).trim().toUpperCase()));
  }catch(error){
   const detail=error.response?.data?.error?.message||error.response?.data?.message||error.message;
   result.httpStatus=error.response?.status||null;
   result.message=String(detail||'Nuitee booking detail lookup gagal').slice(0,300);
  }
  results.push(result);
 }
 order.bookings=bookings;order.booking=bookings[0]||order.booking;orders[index]=order;saveFlightOrders(orders);
 const detailsFound=results.some(r=>r.success);
 const ticketFound=results.some(r=>Array.isArray(r.verifiedTicketNumbers)&&r.verifiedTicketNumbers.length>0);
 return res.json({success:detailsFound,found:ticketFound,results,message:ticketFound?'Nomor tiket ditemukan pada respons provider.':detailsFound?'Detail booking terbaru berhasil diambil. PNR dan ticketData ditampilkan terpisah; nomor e-ticket individual belum ditemukan secara eksplisit.':'Detail booking Nuitee belum berhasil diambil.'});
});

app.get('/api/flights/invoice/:token', async (req,res)=>{
 const tokens=String(req.params.token||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
 if(!tokens.length||tokens.length>4||tokens.some(x=>!/^[a-f0-9]{48}$/.test(x)))return res.status(400).json({success:false,message:'Referensi pesanan tidak valid.'});
 const all=readFlightOrders(),orders=tokens.map(token=>all.find(x=>x.token===token));
 if(orders.some(x=>!x))return res.status(404).json({success:false,message:'Pesanan pesawat tidak ditemukan.'});
 if(orders.some(x=>String(x.status||'').toUpperCase()!=='CONFIRMED'))return res.status(409).json({success:false,message:'E-ticket dan invoice tersedia setelah seluruh penerbangan terkonfirmasi.'});
 const bookings=orders.flatMap(o=>Array.isArray(o.bookings)&&o.bookings.length?o.bookings:(o.booking?[o.booking]:[]));
 if(!bookings.length||bookings.some(b=>!b.bookingId))return res.status(409).json({success:false,message:'Data booking Nuitee belum lengkap untuk membuat dokumen.'});
 const order={...orders[0],orderId:orders.map(o=>o.orderId).filter(Boolean).join(' + '),amount:orders.reduce((sum,o)=>sum+Number(o.amount||0),0),bookings,booking:bookings[0],passengers:[...new Map(orders.flatMap(o=>Array.isArray(o.passengers)?o.passengers:[]).map(p=>[String(p.firstName||p.givenName||'')+'|'+String(p.lastName||p.surname||''),p])).values()],contact:orders[0].contact};
 try{
  const pdf=createFlightTicketPdf(order);
  if(pdf.length<8||pdf.subarray(0,5).toString('ascii')!=='%PDF-')throw new Error('Dokumen PDF TwidyShop tidak valid.');
  const filename='E-Ticket-Invoice-'+String(orders[0].orderId||'flight').replace(/[^a-z0-9_-]/gi,'')+'.pdf';
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition','inline; filename="'+filename+'"');
  res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options','nosniff');
  return res.status(200).send(pdf);
 }catch(error){
  console.error('[TwidyShop Flight PDF]',orders[0].orderId,error.message);
  return res.status(500).json({success:false,message:'Dokumen E-Ticket + Invoice gagal dibuat. Silakan coba lagi.'});
 }
});

// ROUTING SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'), {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    }
  });
});

app.listen(PORT, () => console.log(`Server Twidy Shop berjalan di port ${PORT}`));
