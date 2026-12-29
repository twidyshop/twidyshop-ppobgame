// TwidyShop Hotel Booking UI - Nuitee Connect
let hotelSearchResults = [];
let currentHotelStay = null;
let currentHotelDetails = null;
let selectedHotelRate = null;

function hotelEsc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function hotelFormatMoney(amount, currency) {
    const n = Number(amount); currency = currency || 'IDR';
    if (!Number.isFinite(n)) return 'Harga belum tersedia';
    try { return new Intl.NumberFormat('id-ID',{style:'currency',currency,maximumFractionDigits:currency === 'IDR' ? 0 : 2}).format(n); }
    catch (_) { return currency + ' ' + n.toLocaleString('id-ID'); }
}
function hotelDatePlus(days, base) {
    const d = base ? new Date(base + 'T12:00:00') : new Date();
    d.setDate(d.getDate()+days);
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function initializeHotelDates() {
    const ci=document.getElementById('hotelCheckin'), co=document.getElementById('hotelCheckout');
    if(!ci||!co)return;
    ci.min=hotelDatePlus(0); co.min=hotelDatePlus(1);
    if(!ci.value||ci.value<ci.min)ci.value=hotelDatePlus(1);
    if(!co.value||co.value<=ci.value)co.value=hotelDatePlus(2);
    ci.onchange=function(){co.min=hotelDatePlus(1,ci.value);if(co.value<=ci.value)co.value=co.min;};
}
function hotelSetLoading(loading) {
    const b=document.getElementById('hotelSearchButton');
    if(b){b.disabled=loading;b.innerHTML=loading?'<i class="fas fa-circle-notch fa-spin"></i> Mencari...':'<i class="fas fa-search"></i> Cari Hotel';}
}
async function searchHotels() {
    const city=document.getElementById('hotelCity').value.trim();
    const checkin=document.getElementById('hotelCheckin').value;
    const checkout=document.getElementById('hotelCheckout').value;
    if(!city||!checkin||!checkout||checkout<=checkin)return alert('Pilih tujuan dan tanggal menginap yang benar.');
    currentHotelStay={cityName:city,countryCode:document.getElementById('hotelCountry').value,checkin,checkout,adults:Number(document.getElementById('hotelAdults').value||2),rooms:1};
    ['hotelDetailSection','hotelOrderSection','hotelResultsSection'].forEach(id=>document.getElementById(id).classList.add('hidden'));
    document.getElementById('hotelEmptyState').classList.add('hidden');
    document.getElementById('hotelSearchState').classList.remove('hidden');hotelSetLoading(true);
    try{
        const response=await fetch('/api/hotels/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(currentHotelStay)});
        const result=await response.json();if(!response.ok||!result.success)throw new Error(result.message||'Pencarian hotel gagal.');
        hotelSearchResults=Array.isArray(result.data)?result.data:[];currentHotelStay=result.stay||currentHotelStay;
        document.getElementById('hotelResultsTitle').textContent='Hotel di '+city;
        document.getElementById('hotelResultsMeta').textContent=(currentHotelStay.nights||1)+' malam · '+currentHotelStay.adults+' tamu · '+checkin+' – '+checkout;
        document.getElementById('hotelResultsSection').classList.remove('hidden');renderHotelResults();
    }catch(e){alert(e.message||'Terjadi kesalahan saat mencari hotel.');document.getElementById('hotelEmptyState').classList.remove('hidden');}
    finally{document.getElementById('hotelSearchState').classList.add('hidden');hotelSetLoading(false);}
}
function renderHotelResults() {
    const grid=document.getElementById('hotelResultsGrid');if(!grid)return;
    const stars=Number(document.getElementById('hotelStarFilter').value||0),sort=document.getElementById('hotelSort').value;
    const items=hotelSearchResults.filter(x=>!stars||Number(x.stars||0)>=stars);
    items.sort((a,b)=>sort==='rating'?Number(b.rating||0)-Number(a.rating||0):sort==='stars'?Number(b.stars||0)-Number(a.stars||0):Number(a.minPrice||0)-Number(b.minPrice||0));
    if(!items.length){grid.innerHTML='<div class="col-span-full rounded-xl border border-borderDim bg-bgCard p-8 text-center text-sm text-textMuted">Tidak ada hotel yang cocok atau kamar tidak tersedia untuk tanggal tersebut. Coba ubah tanggal atau filter.</div>';return;}
    let html='';
    items.forEach(h=>{
        html+='<article class="group overflow-hidden rounded-2xl border border-borderDim bg-bgCard shadow-lg transition hover:border-amber-300/50"><div class="relative h-48 overflow-hidden bg-[#0d1728] md:h-52">';
        html+='<img src="'+hotelEsc(h.image)+'" alt="'+hotelEsc(h.name)+'" loading="lazy" class="h-full w-full object-cover transition duration-700 group-hover:scale-105" onerror="this.style.display=\'none\'">';
        html+='<span class="absolute left-3 top-3 rounded-full bg-black/65 px-3 py-1 text-[10px] font-bold text-white">'+(h.stars?'★'.repeat(Math.min(5,Number(h.stars))):'HOTEL')+'</span><span class="absolute bottom-3 right-3 rounded-lg bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-white">'+Number(h.offerCount||0)+' pilihan harga</span></div>';
        html+='<div class="p-4"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><h3 class="line-clamp-2 text-base font-extrabold text-white">'+hotelEsc(h.name)+'</h3><p class="mt-1 line-clamp-2 text-[11px] text-slate-400"><i class="fas fa-location-dot mr-1 text-amber-300"></i>'+hotelEsc(h.address||h.city||'')+'</p></div>';
        if(h.rating)html+='<span class="shrink-0 rounded-lg bg-blue-500/15 px-2 py-1 text-xs font-extrabold text-blue-300">'+Number(h.rating).toFixed(1)+'</span>';
        html+='</div><div class="mt-4 flex items-end justify-between border-t border-borderDim pt-3"><div><p class="text-[10px] text-slate-400">Total menginap</p><p class="mt-0.5 text-lg font-black text-amber-300">'+hotelFormatMoney(h.minPrice,h.currency)+'</p><p class="text-[9px] text-slate-500">Harga mengikuti penawaran Nuitee</p></div><button type="button" onclick="openHotelDetails(\''+hotelEsc(h.id)+'\')" class="rounded-xl bg-amber-300 px-4 py-2.5 text-xs font-extrabold text-slate-950">Lihat Kamar <i class="fas fa-arrow-right ml-1"></i></button></div></div></article>';
    });
    grid.innerHTML=html;
}
async function openHotelDetails(hotelId) {
    if(!currentHotelStay)return;
    document.getElementById('hotelResultsSection').classList.add('hidden');document.getElementById('hotelSearchState').classList.remove('hidden');
    try{
        const response=await fetch('/api/hotels/detail',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hotelId,checkin:currentHotelStay.checkin,checkout:currentHotelStay.checkout,adults:currentHotelStay.adults,rooms:1,sessionId:currentHotelStay.sessionId})});
        const result=await response.json();if(!response.ok||!result.success)throw new Error(result.message||'Detail hotel gagal dimuat.');
        currentHotelDetails=result.data;selectedHotelRate=null;renderHotelDetails();
        document.getElementById('hotelDetailSection').classList.remove('hidden');document.getElementById('hotelDetailSection').scrollIntoView({behavior:'smooth',block:'start'});
    }catch(e){alert(e.message||'Gagal memuat detail hotel.');document.getElementById('hotelResultsSection').classList.remove('hidden');}
    finally{document.getElementById('hotelSearchState').classList.add('hidden');}
}
function renderHotelDetails() {
    const h=currentHotelDetails||{},images=Array.isArray(h.hotelImages)?h.hotelImages.slice(0,5):[],cover=(images.find(x=>x.defaultImage)||images[0]||{}).url||h.main_photo||'';
    const description=String(h.hotelDescription||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim(),rates=Array.isArray(h.rates)?h.rates:[];
    let gallery='';images.slice(0,4).forEach(x=>gallery+='<img src="'+hotelEsc(x.url)+'" alt="Foto hotel" loading="lazy" class="h-24 w-full rounded-lg object-cover md:h-32">');
    let html='<div class="overflow-hidden rounded-2xl border border-borderDim bg-bgCard"><div class="grid grid-cols-1 gap-1 bg-[#0b1424] md:grid-cols-5"><div class="relative h-56 md:col-span-3 md:h-80"><img src="'+hotelEsc(cover)+'" alt="'+hotelEsc(h.name)+'" class="h-full w-full object-cover"></div><div class="grid grid-cols-4 gap-1 p-1 md:col-span-2 md:grid-cols-2">'+gallery+'</div></div><div class="p-4 md:p-6"><span class="rounded-full bg-amber-300/10 px-3 py-1 text-[10px] font-bold text-amber-200">'+(h.stars?'★'.repeat(Math.min(5,Number(h.stars)))+' Bintang':'Akomodasi pilihan')+'</span><h2 class="mt-3 text-2xl font-black text-white">'+hotelEsc(h.name||'Detail Hotel')+'</h2><p class="mt-2 text-xs text-slate-400"><i class="fas fa-location-dot mr-1 text-amber-300"></i>'+hotelEsc([h.address,h.city,h.country].filter(Boolean).join(', '))+'</p><p class="mt-4 text-xs leading-6 text-slate-300">'+hotelEsc(description.slice(0,1100)||'Informasi fasilitas hotel.')+'</p></div></div>';
    html+='<div class="space-y-3"><div><p class="text-[10px] font-bold uppercase tracking-widest text-amber-300">Ketersediaan langsung</p><h3 class="mt-1 text-xl font-extrabold text-white">Pilih kamar</h3><p class="mt-1 text-[11px] text-slate-400">'+currentHotelStay.adults+' tamu · '+currentHotelStay.checkin+' sampai '+currentHotelStay.checkout+'</p></div><div class="grid grid-cols-1 gap-3">';
    if(!rates.length)html+='<div class="rounded-xl border border-borderDim bg-bgCard p-8 text-center text-sm text-slate-400">Kamar tidak tersedia untuk tanggal tersebut. Silakan ubah tanggal.</div>';
    rates.forEach((r,i)=>{
        const total=r.retailRate?.total?.[0]||{},refundable=String(r.cancellationPolicies?.refundableTag||'').toUpperCase()==='RFN',chosen=selectedHotelRate&&selectedHotelRate.rateId===r.rateId;
        const remarks=String(r.remarks||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,180);
        html+='<article class="rounded-xl border '+(chosen?'border-amber-300 bg-amber-300/5':'border-borderDim bg-bgCard')+' p-4"><div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div class="min-w-0 flex-1"><h4 class="font-bold text-white">'+hotelEsc(r.name||'Kamar')+'</h4><div class="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-400"><span class="rounded-md bg-white/5 px-2 py-1"><i class="fas fa-utensils mr-1"></i>'+hotelEsc(r.boardName||'Paket kamar')+'</span><span class="rounded-md '+(refundable?'bg-emerald-500/10 text-emerald-300':'bg-rose-500/10 text-rose-300')+' px-2 py-1">'+(refundable?'Dapat dibatalkan sesuai ketentuan':'Non-refundable')+'</span></div><p class="mt-2 line-clamp-2 text-[10px] text-slate-500">'+hotelEsc(remarks)+'</p></div><div class="flex items-center justify-between gap-4 border-t border-borderDim pt-3 sm:min-w-[190px] sm:flex-col sm:items-end sm:border-0 sm:pt-0"><div class="sm:text-right"><p class="text-lg font-black text-amber-300">'+hotelFormatMoney(total.amount,total.currency||'IDR')+'</p><p class="text-[9px] text-slate-500">Total sesuai penawaran Nuitee</p></div><button type="button" onclick="selectHotelRoom('+i+')" class="rounded-lg '+(chosen?'bg-emerald-600 text-white':'bg-amber-300 text-slate-950')+' px-4 py-2 text-xs font-extrabold">'+(chosen?'Dipilih':'Pilih Kamar')+'</button></div></div></article>';
    });
    html+='</div></div><div id="hotelGuestForm" class="hidden rounded-2xl border border-amber-300/30 bg-bgCard p-4 md:p-6"><p class="text-[10px] font-bold uppercase tracking-widest text-amber-300">Langkah terakhir</p><h3 class="mt-1 text-xl font-extrabold text-white">Data pemesan</h3><p class="mt-1 text-xs text-slate-400">Nama dan email digunakan untuk menerbitkan konfirmasi reservasi.</p><div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"><label><span class="mb-1 block text-[10px] font-semibold text-slate-400">Nama depan</span><input id="hotelGuestFirst" required maxlength="80" autocomplete="given-name" class="w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label><label><span class="mb-1 block text-[10px] font-semibold text-slate-400">Nama belakang</span><input id="hotelGuestLast" required maxlength="80" autocomplete="family-name" class="w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label><label class="sm:col-span-2"><span class="mb-1 block text-[10px] font-semibold text-slate-400">Email aktif</span><input id="hotelGuestEmail" type="email" required maxlength="160" autocomplete="email" placeholder="nama@email.com" class="w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label></div><div class="mt-5 flex flex-col gap-3 border-t border-borderDim pt-4 sm:flex-row sm:items-center sm:justify-between"><p class="text-[10px] text-slate-400">Periksa kebijakan pembatalan dan ketentuan kamar sebelum membayar.</p><button type="button" onclick="startHotelCheckout()" class="rounded-xl bg-amber-300 px-6 py-3 text-sm font-extrabold text-slate-950"><i class="fas fa-lock mr-2"></i>Lanjut ke Pembayaran</button></div></div>';
    document.getElementById('hotelDetailContent').innerHTML=html;
    if(selectedHotelRate)document.getElementById('hotelGuestForm').classList.remove('hidden');
}
function selectHotelRoom(index){selectedHotelRate=(currentHotelDetails?.rates||[])[index]||null;renderHotelDetails();const form=document.getElementById('hotelGuestForm');if(form){form.classList.remove('hidden');form.scrollIntoView({behavior:'smooth',block:'center'});}}
function backToHotelResults(){document.getElementById('hotelDetailSection').classList.add('hidden');document.getElementById('hotelResultsSection').classList.remove('hidden');selectedHotelRate=null;}
async function loadNuiteePaymentSdk(){
    if(window.LiteAPIPayment)return;
    await new Promise((resolve,reject)=>{
        const existing=document.querySelector('script[data-nuitee-payment-sdk]');
        if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});return;}
        const script=document.createElement('script');script.src='https://payment-wrapper.liteapi.travel/dist/liteAPIPayment.js?v=a1';script.async=true;script.dataset.nuiteePaymentSdk='true';script.onload=resolve;script.onerror=()=>reject(new Error('Payment SDK Nuitee gagal dimuat.'));document.head.appendChild(script);
    });
    if(!window.LiteAPIPayment)throw new Error('Payment SDK Nuitee tidak tersedia.');
}
async function startHotelCheckout(){
    if(!selectedHotelRate||!currentHotelDetails||!currentHotelStay)return alert('Pilih kamar terlebih dahulu.');
    const firstName=document.getElementById('hotelGuestFirst').value.trim(),lastName=document.getElementById('hotelGuestLast').value.trim(),email=document.getElementById('hotelGuestEmail').value.trim();
    if(!firstName||!lastName||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return alert('Lengkapi nama depan, nama belakang, dan email aktif.');
    const button=document.querySelector('#hotelGuestForm button[onclick="startHotelCheckout()"]');if(button){button.disabled=true;button.textContent='Memeriksa harga & ketersediaan...';}
    try{
        const response=await fetch('/api/hotels/prebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId:selectedHotelRate.offerId,holder:{firstName,lastName,email},hotel:{id:currentHotelDetails.id,name:currentHotelDetails.name,image:currentHotelDetails.main_photo||currentHotelDetails.hotelImages?.[0]?.url||'',address:currentHotelDetails.address||''},stay:currentHotelStay,room:{name:selectedHotelRate.name,boardName:selectedHotelRate.boardName,refundableTag:selectedHotelRate.cancellationPolicies?.refundableTag||''}})});
        const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Gagal membuat sesi pembayaran.');
        document.getElementById('hotelPaymentSummary').innerHTML='<div class="flex justify-between gap-3"><span class="text-slate-400">Hotel</span><strong class="text-right text-white">'+hotelEsc(currentHotelDetails.name)+'</strong></div><div class="mt-2 flex justify-between gap-3"><span class="text-slate-400">Kamar</span><strong class="text-right text-white">'+hotelEsc(selectedHotelRate.name)+'</strong></div><div class="mt-2 flex justify-between gap-3"><span class="text-slate-400">Total</span><strong class="text-right text-xl text-amber-300">'+hotelFormatMoney(data.amount,data.currency)+'</strong></div><p class="mt-2 text-[10px] text-slate-500">Harga dikonfirmasi ulang oleh Nuitee. Tidak ada markup tambahan dari TwidyShop.</p>';
        document.getElementById('hotelPaymentModal').classList.remove('hidden');document.getElementById('hotelPaymentElement').innerHTML='<div class="py-12 text-center text-sm text-slate-500"><i class="fas fa-circle-notch fa-spin mr-2"></i>Menyiapkan formulir pembayaran aman...</div>';
        await loadNuiteePaymentSdk();document.getElementById('hotelPaymentElement').innerHTML='';
        const config={publicKey:data.publicKey,secretKey:data.secretKey,returnUrl:window.location.origin+data.returnUrl,targetElement:'#hotelPaymentElement',appearance:{theme:'flat'},options:{business:{name:'TwidyShop Hotel'}}};
        const sdk=new window.LiteAPIPayment(config);sdk.handlePayment();
    }catch(error){alert(error.message||'Tidak dapat memulai pembayaran hotel.');document.getElementById('hotelPaymentModal').classList.add('hidden');}
    finally{if(button){button.disabled=false;button.innerHTML='<i class="fas fa-lock mr-2"></i>Lanjut ke Pembayaran';}}
}
function closeHotelPayment(){document.getElementById('hotelPaymentModal').classList.add('hidden');}
function renderHotelOrder(order){
    const booking=order.booking||{},status=String(order.status||'').toUpperCase(),confirmed=status==='CONFIRMED';
    const title=confirmed?'Reservasi terkonfirmasi':status==='PENDING'||status==='PENDING_CONFIRMATION'?'Menunggu konfirmasi hotel':status==='BOOKING_CHECK_REQUIRED'?'Perlu pemeriksaan reservasi':'Pesanan sedang diproses';
    const section=document.getElementById('hotelOrderSection');
    ['hotelResultsSection','hotelDetailSection','hotelEmptyState'].forEach(id=>document.getElementById(id).classList.add('hidden'));section.classList.remove('hidden');
    let html='<div class="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-borderDim bg-bgCard shadow-2xl"><div class="bg-gradient-to-r from-[#123b34] to-[#142b43] p-6 text-center"><div class="mx-auto flex h-16 w-16 items-center justify-center rounded-full '+(confirmed?'bg-emerald-400/15 text-emerald-300':'bg-amber-300/15 text-amber-200')+' text-3xl"><i class="fas '+(confirmed?'fa-check':'fa-clock')+'"></i></div><h2 class="mt-4 text-2xl font-black text-white">'+title+'</h2><p class="mt-2 text-xs text-slate-300">'+(confirmed?'Booking hotel berhasil diproses melalui Nuitee.':'Simpan referensi ini. Status reservasi dapat diperiksa kembali.')+'</p></div><div class="space-y-4 p-5 md:p-7"><div class="flex gap-4"><img src="'+hotelEsc(order.hotel?.image||'')+'" class="h-20 w-24 rounded-xl object-cover"><div><h3 class="font-extrabold text-white">'+hotelEsc(order.hotel?.name||'Hotel')+'</h3><p class="mt-1 text-xs text-slate-400">'+hotelEsc(order.hotel?.address||'')+'</p><p class="mt-1 text-xs text-slate-400">'+hotelEsc(order.stay?.checkin||'')+' – '+hotelEsc(order.stay?.checkout||'')+'</p></div></div><div class="grid grid-cols-1 gap-3 rounded-xl border border-borderDim bg-[#0b101e] p-4 sm:grid-cols-2"><div><p class="text-[10px] text-slate-500">Kode reservasi</p><p class="mt-1 break-all font-mono text-sm font-bold text-amber-300">'+hotelEsc(booking.hotelConfirmationCode||booking.bookingId||order.token)+'</p></div><div><p class="text-[10px] text-slate-500">Total</p><p class="mt-1 font-extrabold text-white">'+hotelFormatMoney(order.amount,order.currency)+'</p></div><div><p class="text-[10px] text-slate-500">Nama pemesan</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc((order.holder?.firstName||'')+' '+(order.holder?.lastName||''))+'</p></div><div><p class="text-[10px] text-slate-500">Status</p><p class="mt-1 text-xs font-bold '+(confirmed?'text-emerald-300':'text-amber-200')+'">'+hotelEsc(status)+'</p></div></div>';
    if(order.errorMessage)html+='<p class="rounded-lg bg-amber-400/10 p-3 text-xs text-amber-100">'+hotelEsc(order.errorMessage)+'</p>';
    html+='<div class="flex flex-col gap-2 sm:flex-row"><button type="button" onclick="copyHotelOrderRef(\''+hotelEsc(order.token)+'\')" class="flex-1 rounded-xl border border-borderDim px-4 py-3 text-xs font-bold text-slate-200"><i class="fas fa-copy mr-2"></i>Salin referensi</button><button type="button" onclick="checkHotelOrder(\''+hotelEsc(order.token)+'\')" class="flex-1 rounded-xl bg-amber-300 px-4 py-3 text-xs font-extrabold text-slate-950"><i class="fas fa-rotate mr-2"></i>Periksa status</button><button type="button" onclick="switchCategory(\'hotel\')" class="flex-1 rounded-xl border border-borderDim px-4 py-3 text-xs font-bold text-slate-200">Cari hotel lain</button></div></div></div>';
    section.innerHTML=html;localStorage.setItem('twidyHotelLastOrderToken',order.token);section.scrollIntoView({behavior:'smooth',block:'start'});
}
async function checkHotelOrder(token){
    try{const response=await fetch('/api/hotels/order/'+encodeURIComponent(token));const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Status pesanan tidak dapat dimuat.');renderHotelOrder(data.order);}
    catch(e){alert(e.message||'Gagal memeriksa status pesanan.');}
}
function copyHotelOrderRef(token){
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(token).then(()=>alert('Referensi pesanan berhasil disalin.')).catch(()=>prompt('Salin referensi pesanan ini:',token));
    else prompt('Salin referensi pesanan ini:',token);
}
async function handleHotelPaymentReturn(){
    const params=new URLSearchParams(window.location.search);if(params.get('hotel_payment')!=='success')return;
    const token=params.get('ref')||'';history.replaceState({},'','/');switchCategory('hotel');
    const section=document.getElementById('hotelOrderSection');section.classList.remove('hidden');section.innerHTML='<div class="rounded-2xl border border-borderDim bg-bgCard p-10 text-center"><i class="fas fa-circle-notch fa-spin text-3xl text-amber-300"></i><h2 class="mt-4 text-lg font-extrabold text-white">Memfinalisasi reservasi hotel...</h2><p class="mt-2 text-xs text-slate-400">Meminta konfirmasi booking dari Nuitee.</p></div>';
    if(!/^[a-f0-9]{48}$/.test(token)){section.innerHTML='<div class="rounded-xl bg-red-500/10 p-5 text-sm text-red-200">Referensi pembayaran tidak valid. Hubungi bantuan TwidyShop.</div>';return;}
    try{const response=await fetch('/api/hotels/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderToken:token})});const data=await response.json();if(data.order)renderHotelOrder(data.order);else throw new Error(data.message||'Konfirmasi booking belum berhasil.');}
    catch(e){section.innerHTML='<div class="rounded-xl border border-amber-300/30 bg-bgCard p-6 text-sm text-amber-100"><h3 class="font-bold">Pembayaran kembali ke TwidyShop</h3><p class="mt-2 text-xs leading-relaxed">'+hotelEsc(e.message)+'</p><button type="button" onclick="checkHotelOrder(\''+hotelEsc(token)+'\')" class="mt-4 rounded-lg bg-amber-300 px-4 py-2 text-xs font-bold text-slate-950">Periksa status pesanan</button></div>';}
}
window.addEventListener('DOMContentLoaded',function(){
    initializeHotelDates();
    if(new URLSearchParams(window.location.search).get('hotel_payment')==='success')handleHotelPaymentReturn();
});
