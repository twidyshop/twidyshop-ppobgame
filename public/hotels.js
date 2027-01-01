// TwidyShop Hotel Booking UI - Nuitee Connect
let hotelSearchResults = [];
let currentHotelStay = null;
let currentHotelDetails = null;
let selectedHotelRate = null;
let currentHotelOrderForVoucher = null;
let hotelOccupancies = [{adults:2,children:[]}];
let hotelSelectedPlace = null;
let hotelPlaceSearchTimer = null;
let hotelPlaceRequestId = 0;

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
function initializeHotelDates(){const ci=document.getElementById('hotelCheckin'),co=document.getElementById('hotelCheckout');if(!ci||!co)return;ci.min=hotelDatePlus(0);co.min=hotelDatePlus(1);if(!ci.value||ci.value<ci.min)ci.value=hotelDatePlus(1);if(!co.value||co.value<=ci.value)co.value=hotelDatePlus(2);ci.onchange=function(){co.min=hotelDatePlus(1,ci.value);if(co.value<=ci.value)co.value=co.min;};renderHotelOccupancies();initializeHotelPlaceAutocomplete();}
function hotelOccupancySummary(){return hotelOccupancies.reduce((n,r)=>n+r.adults+r.children.length,0)+' tamu · '+hotelOccupancies.length+' kamar';}
function renderHotelOccupancies(){const sum=document.getElementById('hotelGuestRoomSummary'),panel=document.getElementById('hotelGuestRoomPanel');if(sum)sum.textContent=hotelOccupancySummary();if(!panel)return;panel.innerHTML=hotelOccupancies.map((r,i)=>'<div class="rounded-xl border border-slate-700 p-3"><div class="mb-2 flex justify-between"><b class="text-xs text-white">Kamar '+(i+1)+'</b>'+(hotelOccupancies.length>1?'<button type="button" onclick="removeHotelOccupancy('+i+')" class="text-[10px] text-rose-300">Hapus</button>':'')+'</div><div class="grid grid-cols-2 gap-3"><div class="text-[10px] text-slate-400">Dewasa<div class="mt-1 flex justify-between rounded-lg border border-slate-600 p-2"><button type="button" onclick="changeHotelOccupancy('+i+',\'adults\',-1)">−</button><b class="text-white">'+r.adults+'</b><button type="button" onclick="changeHotelOccupancy('+i+',\'adults\',1)">+</button></div></div><div class="text-[10px] text-slate-400">Anak<div class="mt-1 flex justify-between rounded-lg border border-slate-600 p-2"><button type="button" onclick="changeHotelOccupancy('+i+',\'children\',-1)">−</button><b class="text-white">'+r.children.length+'</b><button type="button" onclick="changeHotelOccupancy('+i+',\'children\',1)">+</button></div></div></div>'+(r.children.length?'<div class="mt-2 grid grid-cols-2 gap-2">'+r.children.map((age,j)=>'<label class="text-[10px] text-slate-400">Usia anak '+(j+1)+'<select onchange="setHotelChildAge('+i+','+j+',this.value)" class="mt-1 w-full rounded-lg border border-slate-600 bg-[#0b1424] p-2 text-white">'+Array.from({length:18},(_,a)=>'<option value="'+a+'" '+(a===age?'selected':'')+'>'+a+' tahun</option>').join('')+'</select></label>').join('')+'</div>':'')+'</div>').join('')+'<button type="button" onclick="addHotelOccupancy()" '+(hotelOccupancies.length>=3?'disabled':'')+' class="mt-2 w-full rounded-lg border border-amber-300/40 py-2 text-xs font-bold text-amber-200 disabled:opacity-40">+ Tambah kamar</button>';}
function toggleHotelOccupancyPanel(){document.getElementById('hotelGuestRoomPanel')?.classList.toggle('hidden');}
function changeHotelOccupancy(i,t,d){const r=hotelOccupancies[i];if(!r)return;if(t==='adults')r.adults=Math.max(1,Math.min(8,r.adults+d));else if(d>0&&r.children.length<4)r.children.push(5);else if(d<0)r.children.pop();renderHotelOccupancies();}
function setHotelChildAge(i,j,v){if(hotelOccupancies[i]?.children[j]!==undefined)hotelOccupancies[i].children[j]=Number(v)||0;}
function addHotelOccupancy(){if(hotelOccupancies.length<3){hotelOccupancies.push({adults:2,children:[]});renderHotelOccupancies();}}
function removeHotelOccupancy(i){if(hotelOccupancies.length>1){hotelOccupancies.splice(i,1);renderHotelOccupancies();}}
function hideHotelPlaceSuggestions(){const box=document.getElementById('hotelPlaceSuggestions');if(box){box.classList.add('hidden');box.innerHTML='';}}
function selectHotelPlace(place){hotelSelectedPlace=place;const input=document.getElementById('hotelCity');if(input)input.value=place.displayName;hideHotelPlaceSuggestions();}
async function fetchHotelPlaceSuggestions(query,requestId){const box=document.getElementById('hotelPlaceSuggestions');if(!box)return;try{const response=await fetch('/api/hotels/places?q='+encodeURIComponent(query));const result=await response.json();if(requestId!==hotelPlaceRequestId||document.getElementById('hotelCity')?.value.trim()!==query)return;if(!response.ok||!result.success)throw new Error(result.message||'Saran kota gagal dimuat.');const rows=Array.isArray(result.data)?result.data:[];if(!rows.length){box.innerHTML='<div class="px-3 py-3 text-xs text-slate-400">Kota tidak ditemukan. Coba nama kota lain.</div>';box.classList.remove('hidden');return;}box.innerHTML=rows.map((place,index)=>'<button type="button" data-place-index="'+index+'" class="block w-full border-b border-slate-700/70 px-3 py-3 text-left last:border-0 hover:bg-slate-700/50 focus:bg-slate-700/50"><span class="block text-sm font-bold text-white">'+hotelEsc(place.displayName)+'</span><span class="mt-0.5 block text-[11px] text-slate-400">'+hotelEsc(place.formattedAddress||'')+'</span></button>').join('');box.querySelectorAll('[data-place-index]').forEach(button=>button.addEventListener('mousedown',event=>{event.preventDefault();const place=rows[Number(button.dataset.placeIndex)];if(place)selectHotelPlace(place);}));box.classList.remove('hidden');}catch(error){if(requestId!==hotelPlaceRequestId)return;box.innerHTML='<div class="px-3 py-3 text-xs text-rose-300">Saran kota gagal dimuat. Silakan coba lagi.</div>';box.classList.remove('hidden');}}
function initializeHotelPlaceAutocomplete(){const input=document.getElementById('hotelCity'),box=document.getElementById('hotelPlaceSuggestions');if(!input||input.dataset.autocompleteReady)return;input.dataset.autocompleteReady='1';input.addEventListener('input',()=>{hotelSelectedPlace=null;clearTimeout(hotelPlaceSearchTimer);const query=input.value.trim(),requestId=++hotelPlaceRequestId;if(query.length<2){hideHotelPlaceSuggestions();return;}box.innerHTML='<div class="px-3 py-3 text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-2"></i>Mencari kota...</div>';box.classList.remove('hidden');hotelPlaceSearchTimer=setTimeout(()=>fetchHotelPlaceSuggestions(query,requestId),350);});input.addEventListener('focus',()=>{if(input.value.trim().length>=2&&!hotelSelectedPlace)input.dispatchEvent(new Event('input'));});input.addEventListener('keydown',event=>{if(event.key==='Escape')hideHotelPlaceSuggestions();});document.addEventListener('click',event=>{if(!event.target.closest('#hotelCity')&&!event.target.closest('#hotelPlaceSuggestions'))hideHotelPlaceSuggestions();});}

function hotelSetLoading(loading) {
    const b=document.getElementById('hotelSearchButton');
    if(b){b.disabled=loading;b.innerHTML=loading?'<i class="fas fa-circle-notch fa-spin"></i> Mencari...':'<i class="fas fa-search"></i> Cari Hotel';}
}
async function searchHotels(){const city=document.getElementById('hotelCity').value.trim(),checkin=document.getElementById('hotelCheckin').value,checkout=document.getElementById('hotelCheckout').value;if(!hotelSelectedPlace?.placeId){alert('Pilih salah satu kota dari saran yang muncul saat mengetik tujuan.');document.getElementById('hotelCity').focus();return;}if(!city||!checkin||!checkout||checkout<=checkin)return alert('Pilih tujuan dan tanggal menginap yang benar.');currentHotelStay={cityName:hotelSelectedPlace.displayName,placeId:hotelSelectedPlace.placeId,checkin,checkout,occupancies:hotelOccupancies.map(r=>({adults:r.adults,children:r.children.slice()})),rooms:hotelOccupancies.length,adults:hotelOccupancies.reduce((n,r)=>n+r.adults,0)};hideHotelPlaceSuggestions();document.getElementById('hotelGuestRoomPanel')?.classList.add('hidden');['hotelDetailSection','hotelOrderSection','hotelResultsSection'].forEach(id=>document.getElementById(id).classList.add('hidden'));document.getElementById('hotelEmptyState').classList.add('hidden');document.getElementById('hotelSearchState').classList.remove('hidden');hotelSetLoading(true);try{const response=await fetch('/api/hotels/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(currentHotelStay)});const result=await response.json();if(!response.ok||!result.success)throw new Error(result.message||'Pencarian hotel gagal.');hotelSearchResults=Array.isArray(result.data)?result.data:[];currentHotelStay=result.stay||currentHotelStay;document.getElementById('hotelResultsTitle').textContent='Hotel di '+city;document.getElementById('hotelResultsMeta').textContent=(currentHotelStay.nights||1)+' malam · '+hotelOccupancySummary()+' · '+checkin+' – '+checkout;document.getElementById('hotelResultsSection').classList.remove('hidden');renderHotelResults();}catch(e){alert(e.message||'Pencarian hotel gagal.');document.getElementById('hotelEmptyState').classList.remove('hidden');}finally{document.getElementById('hotelSearchState').classList.add('hidden');hotelSetLoading(false);}}
function renderHotelResults() {
    const grid=document.getElementById('hotelResultsGrid');if(!grid)return;
    const stars=Number(document.getElementById('hotelStarFilter').value||0),sort=document.getElementById('hotelSort').value;
    const items=hotelSearchResults.filter(x=>!stars||Number(x.stars||0)>=stars);
    items.sort((a,b)=>sort==='rating'?Number(b.rating||0)-Number(a.rating||0):sort==='stars'?Number(b.stars||0)-Number(a.stars||0):Number(a.minPrice||0)-Number(b.minPrice||0));
    if(!items.length){grid.innerHTML='<div class="col-span-full rounded-xl border border-borderDim bg-bgCard p-8 text-center text-sm text-textMuted">Tidak ada hotel yang cocok atau kamar tidak tersedia. Coba ubah tanggal atau filter.</div>';return;}
    let html='';
    items.forEach(h=>{
        const amenities=h.facilities||[];
        html+='<article class="group overflow-hidden rounded-2xl border border-borderDim bg-bgCard shadow-lg transition hover:border-amber-300/50"><div class="relative h-48 overflow-hidden bg-[#0d1728] md:h-52"><img src="'+hotelEsc(h.image)+'" alt="'+hotelEsc(h.name)+'" loading="lazy" class="h-full w-full object-cover transition duration-700 group-hover:scale-105" onerror="this.style.display=\'none\'">';
        html+='<span class="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-[10px] font-bold text-white">'+(h.stars?'★'.repeat(Math.min(5,Number(h.stars)))+' · '+hotelEsc(h.stars)+' bintang':'HOTEL')+'</span><span class="absolute bottom-3 right-3 rounded-lg bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-white">'+Number(h.offerCount||0)+' paket tersedia</span></div><div class="p-4"><h3 class="line-clamp-2 text-base font-extrabold text-white">'+hotelEsc(h.name)+'</h3><p class="mt-1 line-clamp-2 text-[11px] text-slate-400"><i class="fas fa-location-dot mr-1 text-amber-300"></i>'+hotelEsc([h.address,h.city].filter(Boolean).join(', '))+'</p>';
        html+='<div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">'+(h.rating?'<span class="font-extrabold text-amber-300"><i class="fas fa-star mr-1"></i>'+Number(h.rating).toFixed(1)+'/10</span>':'')+(h.reviewCount?'<span class="text-slate-400">'+Number(h.reviewCount).toLocaleString('id-ID')+' ulasan</span>':'<span class="text-slate-500">Belum ada ulasan</span>')+'</div>';
        if(amenities.length)html+='<div class="mt-3"><p class="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Fasilitas tersedia · '+amenities.length+'</p><div class="flex gap-1.5 overflow-x-auto pb-1">'+amenities.map(x=>'<span class="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-slate-300">'+hotelEsc(x)+'</span>').join('')+'</div></div>';
        html+='<div class="mt-4 flex items-end justify-between border-t border-borderDim pt-3"><div><p class="text-[10px] text-slate-400">Total menginap</p><p class="mt-0.5 text-lg font-black text-amber-300">'+hotelFormatMoney(h.minPrice,h.currency)+'</p><p class="text-[9px] text-slate-500">Harga total sesuai penawaran Nuitee</p></div><button type="button" onclick="openHotelDetails(&quot;'+hotelEsc(h.id)+'&quot;)" class="rounded-xl bg-amber-300 px-4 py-2.5 text-xs font-extrabold text-slate-950">Lihat Detail <i class="fas fa-arrow-right ml-1"></i></button></div></div></article>';
    });
    grid.innerHTML=html;
}
async function openHotelDetails(hotelId) {
    if(!currentHotelStay)return;
    document.getElementById('hotelResultsSection').classList.add('hidden');document.getElementById('hotelSearchState').classList.remove('hidden');
    try{
        const response=await fetch('/api/hotels/detail',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hotelId,checkin:currentHotelStay.checkin,checkout:currentHotelStay.checkout,occupancies:currentHotelStay.occupancies,sessionId:currentHotelStay.sessionId})});
        const result=await response.json();if(!response.ok||!result.success)throw new Error(result.message||'Detail hotel gagal dimuat.');
        currentHotelDetails=result.data;selectedHotelRate=null;
        try{const rr=await fetch('/api/hotels/reviews/'+encodeURIComponent(hotelId));const rd=await rr.json();currentHotelDetails.reviews=Array.isArray(rd.data)?rd.data:[];}catch(_){currentHotelDetails.reviews=[];}
        renderHotelDetails();
        document.getElementById('hotelDetailSection').classList.remove('hidden');document.getElementById('hotelDetailSection').scrollIntoView({behavior:'smooth',block:'start'});
    }catch(e){alert(e.message||'Gagal memuat detail hotel.');document.getElementById('hotelResultsSection').classList.remove('hidden');}
    finally{document.getElementById('hotelSearchState').classList.add('hidden');}
}
function renderHotelDetails() {
    const h=currentHotelDetails||{},images=Array.isArray(h.hotelImages)?h.hotelImages:[],cover=(images.find(x=>x.defaultImage)||images[0]||{}).url||h.main_photo||'';
    const description=String(h.hotelDescription||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim(),rates=Array.isArray(h.rates)?h.rates:[];
    const facilities=Array.isArray(h.hotelFacilities)?h.hotelFacilities:Array.isArray(h.facilities)?h.facilities.map(x=>typeof x==='string'?x:x?.name).filter(Boolean):[];
    const loc=h.location||{},lat=Number(loc.latitude||h.latitude||0),lng=Number(loc.longitude||h.longitude||0),reviews=Array.isArray(h.reviews)?h.reviews:[];
    const rating=Number(h.rating||0),reviewCount=Number(h.reviewCount||h.review_count||0),stars=Number(h.starRating||h.stars||0),times=h.checkinCheckoutTimes||{};
    let html='<section class="overflow-hidden rounded-2xl border border-borderDim bg-bgCard"><div class="relative"><div class="grid grid-cols-2 gap-1 bg-[#0b1424] md:grid-cols-4">'+(cover?'<div class="col-span-2 row-span-2 h-56 md:h-80"><img src="'+hotelEsc(cover)+'" alt="'+hotelEsc(h.name)+'" class="h-full w-full object-cover"></div>':'')+images.filter(x=>x.url&&x.url!==cover).slice(0,8).map(x=>'<div class="h-28 md:h-[158px]"><img src="'+hotelEsc(x.url)+'" alt="'+hotelEsc(x.caption||'Foto hotel')+'" loading="lazy" class="h-full w-full object-cover"></div>').join('')+'</div><span class="absolute bottom-3 right-3 rounded-lg bg-black/70 px-3 py-1 text-[10px] font-bold text-white">'+images.length+' foto hotel</span></div><div class="p-4 md:p-6">';
    html+='<div class="flex flex-wrap items-center gap-2">'+(stars?'<span class="rounded-full bg-amber-300/10 px-3 py-1 text-[10px] font-bold text-amber-200">'+'★'.repeat(Math.min(5,stars))+' Hotel '+stars+' bintang</span>':'')+(rating?'<span class="rounded-full bg-blue-500/15 px-3 py-1 text-[10px] font-bold text-blue-200"><i class="fas fa-star mr-1"></i>'+rating.toFixed(1)+'/10 · '+reviewCount.toLocaleString('id-ID')+' ulasan</span>':'')+'</div><h2 class="mt-3 text-2xl font-black text-white">'+hotelEsc(h.name||'Detail Hotel')+'</h2><p class="mt-2 text-xs leading-5 text-slate-400"><i class="fas fa-location-dot mr-1 text-amber-300"></i>'+hotelEsc([h.address,h.city,h.country].filter(Boolean).join(', '))+'</p>';
    if(description)html+='<p class="mt-4 text-xs leading-6 text-slate-300">'+hotelEsc(description.slice(0,2600))+'</p>';
    if(times.checkin||times.checkout)html+='<div class="mt-4 grid grid-cols-2 gap-2"><div class="rounded-xl bg-white/5 p-3"><p class="text-[9px] uppercase tracking-wider text-slate-500">Check-in</p><b class="mt-1 block text-sm text-white">'+hotelEsc(times.checkin||'Sesuai kebijakan hotel')+'</b></div><div class="rounded-xl bg-white/5 p-3"><p class="text-[9px] uppercase tracking-wider text-slate-500">Check-out</p><b class="mt-1 block text-sm text-white">'+hotelEsc(times.checkout||'Sesuai kebijakan hotel')+'</b></div></div>';
    if(h.hotelImportantInformation)html+='<div class="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/5 p-3"><p class="text-[10px] font-bold text-amber-200">Informasi penting</p><p class="mt-1 text-xs leading-5 text-slate-300">'+hotelEsc(String(h.hotelImportantInformation).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,1800))+'</p></div>';
    html+='</div></section>';
    if(facilities.length)html+='<section class="rounded-2xl border border-borderDim bg-bgCard p-4 md:p-5"><div class="flex items-center justify-between"><h3 class="text-base font-extrabold text-white">Fasilitas hotel</h3><span class="text-[10px] text-slate-500">'+facilities.length+' fasilitas</span></div><div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">'+facilities.map(x=>'<div class="flex items-start gap-2 rounded-lg bg-white/5 p-2.5 text-[11px] text-slate-300"><i class="fas fa-check mt-0.5 text-emerald-300"></i><span>'+hotelEsc(x)+'</span></div>').join('')+'</div></section>';
    if(lat&&lng)html+='<section class="overflow-hidden rounded-2xl border border-borderDim bg-bgCard"><div class="flex items-center justify-between p-4"><div><h3 class="font-extrabold text-white">Lokasi hotel</h3><p class="mt-1 text-[10px] text-slate-400">'+hotelEsc([h.address,h.city].filter(Boolean).join(', '))+'</p></div><a href="https://www.google.com/maps?q='+encodeURIComponent(lat+','+lng)+'" target="_blank" rel="noopener" class="rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold text-amber-200">Buka Maps</a></div><iframe title="Peta lokasi hotel" loading="lazy" class="h-56 w-full border-0 md:h-72" src="https://www.google.com/maps?q='+encodeURIComponent(lat+','+lng)+'&output=embed"></iframe></section>';
    html+='<section class="space-y-3"><div><p class="text-[10px] font-bold uppercase tracking-widest text-amber-300">Ketersediaan langsung</p><h3 class="mt-1 text-xl font-extrabold text-white">Pilih tipe kamar & paket harga</h3><p class="mt-1 text-[11px] text-slate-400">'+currentHotelStay.adults+' tamu · '+currentHotelStay.rooms+' kamar · '+currentHotelStay.checkin+' sampai '+currentHotelStay.checkout+'</p></div>';
    if(!rates.length)html+='<div class="rounded-xl border border-borderDim bg-bgCard p-8 text-center text-sm text-slate-400">Kamar tidak tersedia untuk tanggal tersebut. Silakan ubah tanggal.</div>';
    rates.forEach((offer,i)=>{
        const total=offer.retailRate?.total?.[0]||{},roomRates=Array.isArray(offer.rates)?offer.rates:[],tags=roomRates.map(x=>String(x.cancellationPolicies?.refundableTag||'').toUpperCase()),refundable=tags.length>0&&tags.every(x=>x==='RFN'),nonRefundable=tags.length>0&&tags.every(x=>x==='NRFN'),refundLabel=refundable?'Refundable sesuai kebijakan':nonRefundable?'NRFN · cek penalti refund':'Kebijakan per kamar',chosen=selectedHotelRate&&selectedHotelRate.offerId===offer.offerId;
        html+='<article class="overflow-hidden rounded-2xl border '+(chosen?'border-amber-300 bg-amber-300/5':'border-borderDim bg-bgCard')+'">';
        roomRates.forEach((rate,roomIndex)=>{
            const rd=rate.roomDetails||{},photos=Array.isArray(rd.photos)?rd.photos.filter(x=>x.url||x.failoverPhoto).slice(0,12):[],roomPhoto=photos[0]?.url||photos[0]?.failoverPhoto||'',beds=Array.isArray(rd.bedTypes)?rd.bedTypes.map(x=>(x.quantity?x.quantity+' × ':'')+(x.bedType||'')+(x.bedSize?' ('+x.bedSize+')':'')).filter(Boolean):[],amenities=Array.isArray(rd.roomAmenities)?rd.roomAmenities.map(x=>typeof x==='string'?x:x?.name).filter(Boolean):[];
            const max=rd.maxOccupancy||rate.maxOccupancy||0,roomDescription=String(rd.description||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
            html+='<div class="border-b border-borderDim p-4 last:border-0"><div class="flex items-start gap-3"><div class="h-24 w-28 shrink-0 overflow-hidden rounded-xl bg-[#0b1424] sm:h-28 sm:w-36">'+(roomPhoto?'<img src="'+hotelEsc(roomPhoto)+'" alt="'+hotelEsc(rd.roomName||rate.name||'Foto kamar')+'" class="h-full w-full object-cover">':'<div class="flex h-full items-center justify-center text-2xl text-slate-700"><i class="fas fa-bed"></i></div>')+'</div><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><span class="rounded-full bg-white/5 px-2 py-1 text-[9px] font-bold text-amber-200">Kamar '+(roomIndex+1)+'</span>'+(max?'<span class="text-[9px] text-slate-400">Maks. '+max+' tamu</span>':'')+'</div><h4 class="mt-1 font-bold text-white">'+hotelEsc(rate.name||rd.roomName||offer.name||'Kamar')+'</h4><p class="mt-1 text-[10px] text-slate-400">'+hotelEsc(rate.boardName||'Paket kamar')+'</p><p class="mt-1 text-[11px] font-bold text-amber-200">'+hotelFormatMoney(rate.retailRate?.total?.[0]?.amount,rate.retailRate?.total?.[0]?.currency||'IDR')+' untuk kamar ini</p>'+(rd.roomSizeSquare?'<p class="mt-1 text-[10px] text-slate-400"><i class="fas fa-expand-arrows-alt mr-1"></i>'+hotelEsc(rd.roomSizeSquare)+' '+hotelEsc(rd.roomSizeUnit||'m²')+'</p>':'')+'</div></div>';
            if(photos.length>1)html+='<div class="mt-2 flex gap-2 overflow-x-auto">'+photos.slice(1).map(x=>'<img src="'+hotelEsc(x.url||x.failoverPhoto)+'" alt="Foto kamar" loading="lazy" class="h-16 w-20 shrink-0 rounded-lg object-cover">').join('')+'</div>';
            if(roomDescription)html+='<p class="mt-3 text-[11px] leading-5 text-slate-300">'+hotelEsc(roomDescription.slice(0,900))+'</p>';
            if(beds.length)html+='<p class="mt-2 text-[10px] text-slate-400"><i class="fas fa-bed mr-1 text-amber-300"></i>'+hotelEsc(beds.join(' · '))+'</p>';
            if(amenities.length)html+='<div class="mt-2 flex flex-wrap gap-1.5">'+amenities.map(x=>'<span class="rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] text-emerald-200">'+hotelEsc(x)+'</span>').join('')+'</div>';
            if(rate.remarks)html+='<p class="mt-2 text-[10px] leading-4 text-slate-500">'+hotelEsc(String(rate.remarks).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,500))+'</p>';
            const cancelInfos=rate.cancellationPolicies?.cancelPolicyInfos||[];
            if(cancelInfos.length)html+='<div class="mt-2 rounded-lg border border-white/5 bg-black/10 p-2"><p class="text-[9px] font-bold uppercase text-slate-500">Ketentuan pembatalan</p>'+cancelInfos.slice(0,4).map(policy=>'<p class="mt-1 text-[10px] text-slate-400">'+hotelEsc(policy.cancelTime||'Waktu sesuai ketentuan')+' · '+(Number(policy.amount)===0?'Tanpa penalti':'Biaya '+hotelFormatMoney(policy.amount,policy.currency||rate.retailRate?.total?.[0]?.currency||'IDR'))+' · '+hotelEsc(policy.timezone||'GMT')+'</p>').join('')+'</div>';
            html+='</div>';
        });
        html+='<div class="flex flex-col gap-3 bg-[#0b1424] p-4 sm:flex-row sm:items-center sm:justify-between"><div class="flex flex-wrap gap-2 text-[10px]"><span class="rounded-md bg-white/5 px-2 py-1 text-slate-300">'+hotelEsc(roomRates.map(x=>x.boardName||'Room only').filter((x,j,a)=>a.indexOf(x)===j).join(' / '))+'</span><span class="rounded-md '+(refundable?'bg-emerald-500/10 text-emerald-300':nonRefundable?'bg-amber-500/10 text-amber-200':'bg-blue-500/10 text-blue-200')+' px-2 py-1">'+refundLabel+'</span></div><div class="flex items-center justify-between gap-4 sm:justify-end"><div class="sm:text-right"><p class="text-[9px] text-slate-500">Total '+roomRates.length+' kamar · '+currentHotelStay.nights+' malam</p><p class="text-xl font-black text-amber-300">'+hotelFormatMoney(total.amount,total.currency||'IDR')+'</p></div><button type="button" onclick="selectHotelRoom('+i+')" class="rounded-lg '+(chosen?'bg-emerald-600 text-white':'bg-amber-300 text-slate-950')+' px-4 py-2.5 text-xs font-extrabold">'+(chosen?'Dipilih':'Pilih Paket')+'</button></div></div></article>';
    });
    html+='</section>';
    html+='<section class="rounded-2xl border border-borderDim bg-bgCard p-4 md:p-5"><div class="flex items-center justify-between"><div><h3 class="font-extrabold text-white">Ulasan tamu</h3><p class="mt-1 text-[10px] text-slate-400">'+(rating?rating.toFixed(1)+'/10 · ':'')+reviewCount.toLocaleString('id-ID')+' ulasan dari Nuitee</p></div><i class="fas fa-comments text-xl text-amber-300"></i></div>';
    if(reviews.length)html+='<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">'+reviews.map(review=>{const score=Number(review.averageScore||review.rating||review.score||0),author=review.name||review.reviewerName||'Tamu',headline=review.headline||'',pros=review.pros||'',cons=review.cons||'';return '<article class="rounded-xl bg-white/5 p-3"><div class="flex items-center justify-between gap-2"><b class="text-xs text-white">'+hotelEsc(author)+'</b>'+(score?'<span class="text-[10px] font-bold text-amber-300"><i class="fas fa-star mr-1"></i>'+score.toFixed(1)+'/10</span>':'')+'</div>'+(headline?'<p class="mt-2 text-xs font-bold text-slate-200">'+hotelEsc(headline)+'</p>':'')+(pros?'<p class="mt-2 text-[11px] leading-5 text-emerald-200"><b>+</b> '+hotelEsc(String(pros).slice(0,450))+'</p>':'')+(cons?'<p class="mt-1 text-[11px] leading-5 text-rose-200"><b>−</b> '+hotelEsc(String(cons).slice(0,450))+'</p>':'')+'<p class="mt-2 text-[9px] text-slate-500">'+hotelEsc([review.type,review.date,review.source].filter(Boolean).join(' · '))+'</p></article>';}).join('')+'</div>';
    else html+='<p class="mt-3 rounded-xl bg-white/5 p-4 text-xs text-slate-400">'+(reviewCount?'Rating dan jumlah ulasan tersedia. Ulasan tertulis belum disediakan untuk hotel ini.':'Belum ada ulasan yang tersedia.')+'</p>';
    html+='</section>';
    html+='<style>.hotel-guest-input,.hotel-guest-input:focus{background-color:#0b101e!important;color:#fff!important;color-scheme:dark}.hotel-guest-input:-webkit-autofill,.hotel-guest-input:-webkit-autofill:hover,.hotel-guest-input:-webkit-autofill:focus{-webkit-box-shadow:0 0 0 1000px #0b101e inset!important;-webkit-text-fill-color:#fff!important;caret-color:#fff!important;transition:background-color 9999s ease-out 0s}</style><form id="hotelGuestForm" autocomplete="off" onsubmit="return false" class="hidden rounded-2xl border border-amber-300/30 bg-bgCard p-4 md:p-6"><p class="text-[10px] font-bold uppercase tracking-widest text-amber-300">Langkah terakhir</p><h3 class="mt-1 text-xl font-extrabold text-white">Data pemesan</h3><p class="mt-1 text-xs text-slate-400">Nama, email, dan nomor HP digunakan untuk keperluan konfirmasi reservasi hotel.</p><div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"><label><span class="mb-1 block text-[10px] font-semibold text-slate-400">Nama depan</span><input id="hotelGuestFirst" name="hotel-guest-first" required maxlength="80" autocomplete="off" data-lpignore="true" data-1p-ignore="true" class="hotel-guest-input w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label><label><span class="mb-1 block text-[10px] font-semibold text-slate-400">Nama belakang</span><input id="hotelGuestLast" name="hotel-guest-last" required maxlength="80" autocomplete="off" data-lpignore="true" data-1p-ignore="true" class="hotel-guest-input w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label><label class="sm:col-span-2"><span class="mb-1 block text-[10px] font-semibold text-slate-400">Email aktif</span><input id="hotelGuestEmail" name="hotel-guest-email" type="email" required maxlength="160" autocomplete="off" data-lpignore="true" data-1p-ignore="true" placeholder="nama@email.com" class="hotel-guest-input w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"></label><label class="sm:col-span-2"><span class="mb-1 block text-[10px] font-semibold text-slate-400">Nomor HP / WhatsApp</span><input id="hotelGuestPhone" name="hotel-guest-contact-number" type="text" required maxlength="20" inputmode="tel" autocomplete="off" data-lpignore="true" data-1p-ignore="true" placeholder="08xxxxxxxxxx" class="hotel-guest-input w-full rounded-lg border border-borderDim bg-[#0b101e] p-3 text-sm text-white"><span class="mt-1 block text-[10px] text-slate-500">Gunakan nomor aktif yang bisa dihubungi pihak hotel.</span></label></div><div class="mt-5 flex flex-col gap-3 border-t border-borderDim pt-4 sm:flex-row sm:items-center sm:justify-between"><p class="text-[10px] text-slate-400">Periksa kebijakan pembatalan dan ketentuan kamar sebelum membayar.</p><button type="button" onclick="startHotelCheckout()" class="rounded-xl bg-amber-300 px-6 py-3 text-sm font-extrabold text-slate-950"><i class="fas fa-lock mr-2"></i>Lanjut ke Pembayaran</button></div></div>';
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
    const firstName=document.getElementById('hotelGuestFirst').value.trim(),lastName=document.getElementById('hotelGuestLast').value.trim(),email=document.getElementById('hotelGuestEmail').value.trim(),phoneRaw=document.getElementById('hotelGuestPhone').value.trim();
    const phoneDigits=phoneRaw.replace(/\D/g,'');
    const phone=phoneDigits.startsWith('0')?'+62'+phoneDigits.slice(1):phoneDigits.startsWith('62')?'+'+phoneDigits:'';
    if(!firstName||!lastName||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^\+628[0-9]{8,11}$/.test(phone))return alert('Lengkapi nama, email aktif, dan nomor HP Indonesia yang valid (08xxxxxxxxxx atau +628xxxxxxxxxx).');
    const button=document.querySelector('#hotelGuestForm button[onclick="startHotelCheckout()"]');if(button){button.disabled=true;button.textContent='Memeriksa harga & ketersediaan...';}
    try{
        const response=await fetch('/api/hotels/prebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId:selectedHotelRate.offerId,holder:{firstName,lastName,email,phone},hotel:{id:currentHotelDetails.id,name:currentHotelDetails.name,image:currentHotelDetails.main_photo||currentHotelDetails.hotelImages?.[0]?.url||'',address:currentHotelDetails.address||''},stay:currentHotelStay,room:{name:selectedHotelRate.name,boardName:selectedHotelRate.boardName,refundableTag:selectedHotelRate.cancellationPolicies?.refundableTag||'',cancellationPolicies:selectedHotelRate.cancellationPolicies||null,rooms:(selectedHotelRate.rates||[]).map((rate,index)=>({name:rate.name||'Kamar',boardName:rate.boardName||'',refundableTag:rate.cancellationPolicies?.refundableTag||'',cancellationPolicies:rate.cancellationPolicies||null,amount:Number(rate.retailRate?.total?.[0]?.amount||0),currency:rate.retailRate?.total?.[0]?.currency||'IDR',adults:currentHotelStay.occupancies[index]?.adults||2,children:currentHotelStay.occupancies[index]?.children||[]}))}})});
        const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Gagal membuat sesi pembayaran.');
        document.getElementById('hotelPaymentSummary').innerHTML='<div class="flex justify-between gap-3"><span class="text-slate-400">Hotel</span><strong class="text-right text-white">'+hotelEsc(currentHotelDetails.name)+'</strong></div><div class="mt-2 flex justify-between gap-3"><span class="text-slate-400">Kamar</span><strong class="text-right text-white">'+hotelEsc((selectedHotelRate.rates?.length||1)+' kamar · '+selectedHotelRate.name)+'</strong></div><div class="mt-2 flex justify-between gap-3"><span class="text-slate-400">Total</span><strong class="text-right text-xl text-amber-300">'+hotelFormatMoney(data.amount,data.currency)+'</strong></div><p class="mt-2 text-[10px] text-slate-500">Harga dikonfirmasi ulang oleh Nuitee. Tidak ada markup tambahan dari TwidyShop.</p>';
        document.getElementById('hotelPaymentModal').classList.remove('hidden');document.getElementById('hotelPaymentElement').innerHTML='<div class="py-12 text-center text-sm text-slate-500"><i class="fas fa-circle-notch fa-spin mr-2"></i>Menyiapkan formulir pembayaran aman...</div>';
        await loadNuiteePaymentSdk();document.getElementById('hotelPaymentElement').innerHTML='';
        const config={publicKey:data.publicKey,secretKey:data.secretKey,returnUrl:window.location.origin+data.returnUrl,targetElement:'#hotelPaymentElement',appearance:{theme:'flat'},options:{business:{name:'TwidyShop Hotel'}}};
        const sdk=new window.LiteAPIPayment(config);sdk.handlePayment();
    }catch(error){alert(error.message||'Tidak dapat memulai pembayaran hotel.');document.getElementById('hotelPaymentModal').classList.add('hidden');}
    finally{if(button){button.disabled=false;button.innerHTML='<i class="fas fa-lock mr-2"></i>Lanjut ke Pembayaran';}}
}
function closeHotelPayment(){document.getElementById('hotelPaymentModal').classList.add('hidden');}
function ensureHotelConfirmationPage(){
    let page=document.getElementById('hotelConfirmationPage');
    if(!page){
        page=document.createElement('main');
        page.id='hotelConfirmationPage';
        page.className='hidden';
        page.style.cssText='position:fixed;inset:0;z-index:250;overflow-y:auto;background:#080d18;color:#fff;';
        page.setAttribute('role','main');
        page.setAttribute('aria-live','polite');
        document.body.appendChild(page);
    }
    return page;
}
function showHotelConfirmationLoading(message){
    const page=ensureHotelConfirmationPage();
    page.classList.remove('hidden');
    page.innerHTML='<div class="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-5 py-12 text-center"><div class="flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-300/10 text-4xl text-amber-300"><i class="fas fa-circle-notch fa-spin"></i></div><h1 class="mt-6 text-2xl font-black text-white">Memproses reservasi hotel</h1><p class="mt-3 max-w-md text-sm leading-relaxed text-slate-400">'+hotelEsc(message||'Sedang meminta konfirmasi booking dari Nuitee. Mohon jangan tutup halaman ini.')+'</p><div class="mt-8 h-1.5 w-48 overflow-hidden rounded-full bg-slate-800"><div class="h-full w-1/2 animate-pulse rounded-full bg-amber-300"></div></div></div>';
    return page;
}
function closeHotelConfirmation(){
    const page=document.getElementById('hotelConfirmationPage');
    if(page)page.classList.add('hidden');
    localStorage.removeItem('twidyHotelLastOrderToken');
    const url=new URL(window.location.href);url.search='';url.hash='';
    history.replaceState({},'',url.pathname);
}

function hotelRefundStatusLabel(status){
 const labels={REFUNDED:'Sudah dikembalikan',PROCESSING:'Sedang diproses',NO_REFUND:'Tidak ada refund',PENDING_VERIFICATION:'Menunggu konfirmasi provider',PENDING:'Menunggu sinkronisasi provider'};
 return labels[String(status||'').toUpperCase()]||'Belum terverifikasi';
}
function renderHotelOrder(order){
 currentHotelOrderForVoucher=order;
 const booking=order.booking||{},status=String(order.status||'').toUpperCase(),confirmed=status==='CONFIRMED',cancelled=['CANCELLED','CANCELLED_WITH_CHARGES'].includes(status);
 const cancellationTags=[String(order.room?.refundableTag||'').toUpperCase(),...(Array.isArray(order.room?.rooms)?order.room.rooms.map(x=>String(x.refundableTag||x.cancellationPolicies?.refundableTag||'').toUpperCase()):[]),String(booking.tag||'').toUpperCase()].filter(Boolean);
 const hasCancellationPolicy=(Array.isArray(booking.cancellationPolicies?.cancelPolicyInfos)&&booking.cancellationPolicies.cancelPolicyInfos.length>0)||(Array.isArray(order.room?.cancellationPolicies?.cancelPolicyInfos)&&order.room.cancellationPolicies.cancelPolicyInfos.length>0)||(Array.isArray(order.room?.rooms)&&order.room.rooms.some(x=>Array.isArray(x.cancellationPolicies?.cancelPolicyInfos)&&x.cancellationPolicies.cancelPolicyInfos.length>0))||Boolean(booking.lastFreeCancellationDate);
 const canRequestCancellation=confirmed&&!cancellationTags.includes('NRFN')&&((cancellationTags.length>0&&cancellationTags.every(x=>x==='RFN'))||hasCancellationPolicy);
 const title=confirmed?'Reservasi terkonfirmasi':cancelled?'Reservasi dibatalkan':status==='PENDING'||status==='PENDING_CONFIRMATION'?'Menunggu konfirmasi hotel':status==='BOOKING_CHECK_REQUIRED'?'Perlu pemeriksaan reservasi':'Pesanan sedang diproses';
 const color=confirmed?'emerald':cancelled?'rose':'amber',icon=confirmed?'fa-check':cancelled?'fa-ban':'fa-clock',c=order.cancellation||{},refundStatus=String(c.refundStatus||order.refundStatus||'').toUpperCase();
 const page=ensureHotelConfirmationPage();page.classList.remove('hidden');localStorage.setItem('twidyHotelLastOrderToken',order.token||'');
 let html='<div class="mx-auto min-h-screen w-full max-w-5xl px-4 py-6 md:px-8 md:py-10"><div class="mb-6 flex items-center justify-between gap-3"><a href="/" onclick="closeHotelConfirmation();return false" class="inline-flex items-center gap-2 text-xs font-bold text-slate-300"><i class="fas fa-arrow-left"></i> Kembali ke TwidyShop</a><span class="rounded-full border border-'+color+'-400/20 bg-'+color+'-400/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-'+color+'-300">Hotel booking</span></div><div class="overflow-hidden rounded-3xl border border-slate-700 bg-[#111a2a] shadow-2xl"><div class="bg-gradient-to-r from-[#123b34] to-[#142b43] px-6 py-9 text-center md:px-10"><div class="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-'+color+'-400/15 text-4xl text-'+color+'-300"><i class="fas '+icon+'"></i></div><p class="mt-5 text-[10px] font-bold uppercase tracking-[0.2em] text-'+color+'-200">Status reservasi</p><h1 class="mt-2 text-2xl font-black text-white md:text-3xl">'+title+'</h1><p class="mx-auto mt-3 max-w-lg text-xs leading-relaxed text-slate-300">'+(confirmed?'Pembayaran telah diproses dan reservasi diterima dari Nuitee.':cancelled?'Nuitee telah mengonfirmasi pembatalan reservasi. Rincian biaya dan refund tercantum di bawah.':'Pesanan sedang diverifikasi. Simpan referensi ini dan periksa status secara berkala.')+'</p></div>';
 html+='<div class="grid grid-cols-1 gap-6 p-5 md:grid-cols-[1.15fr_.85fr] md:p-8"><div class="space-y-5"><div class="flex gap-4"><img src="'+hotelEsc(order.hotel?.image||'')+'" alt="Foto '+hotelEsc(order.hotel?.name||'hotel')+'" class="h-24 w-28 shrink-0 rounded-xl bg-slate-800 object-cover md:h-28 md:w-36"><div class="min-w-0"><h2 class="text-lg font-extrabold text-white">'+hotelEsc(order.hotel?.name||'Hotel')+'</h2><p class="mt-2 text-xs leading-relaxed text-slate-400">'+hotelEsc(order.hotel?.address||'')+'</p><p class="mt-2 text-xs font-semibold text-slate-300">'+hotelEsc(order.stay?.checkin||'')+' – '+hotelEsc(order.stay?.checkout||'')+'</p></div></div><div class="rounded-2xl border border-slate-700 bg-[#0b1220] p-4"><h3 class="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Detail pemesanan</h3><div class="grid grid-cols-2 gap-4"><div><p class="text-[10px] text-slate-500">Nama pemesan</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc((order.holder?.firstName||'')+' '+(order.holder?.lastName||''))+'</p></div><div><p class="text-[10px] text-slate-500">Nomor HP</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc(order.holder?.phone||'-')+'</p></div><div><p class="text-[10px] text-slate-500">Email</p><p class="mt-1 break-all text-xs font-semibold text-white">'+hotelEsc(order.holder?.email||'-')+'</p></div><div><p class="text-[10px] text-slate-500">Jumlah tamu</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc(order.stay?.adults||1)+' orang</p></div><div><p class="text-[10px] text-slate-500">Check-in</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc(order.stay?.checkin||'-')+'</p></div><div><p class="text-[10px] text-slate-500">Check-out</p><p class="mt-1 text-xs font-semibold text-white">'+hotelEsc(order.stay?.checkout||'-')+'</p></div></div></div>';
 if(cancelled){const fee=c.cancellationFee==null?null:Number(c.cancellationFee),refund=c.refundAmount==null?(booking.amountRefunded==null?null:Number(booking.amountRefunded)):Number(c.refundAmount),currency=c.currency||order.currency||'IDR',label=hotelRefundStatusLabel(refundStatus);
 html+='<div class="rounded-2xl border border-rose-400/20 bg-rose-400/5 p-4"><h3 class="text-xs font-extrabold uppercase tracking-wider text-rose-200">Rincian pembatalan</h3><div class="mt-3 space-y-2 text-xs"><div class="flex justify-between gap-3"><span class="text-slate-400">Status</span><b class="text-white">'+hotelEsc(status)+'</b></div><div class="flex justify-between gap-3"><span class="text-slate-400">Biaya pembatalan</span><b class="text-white">'+hotelEsc(fee==null?'Belum tersedia':hotelFormatMoney(fee,currency))+'</b></div><div class="flex justify-between gap-3"><span class="text-slate-400">Refund dari Nuitee</span><b class="text-emerald-300">'+hotelEsc(refund==null?'Belum tersedia':hotelFormatMoney(refund,currency))+'</b></div><div class="border-t border-white/10 pt-2"><b class="text-amber-200">'+label+'</b></div></div><p class="mt-3 text-[10px] leading-5 text-slate-400">Nominal refund berasal dari Nuitee. Waktu dana terlihat pada metode pembayaran asal mengikuti proses Stripe dan bank/penerbit pembayaran.</p></div>';}
 html+='</div><aside class="h-max rounded-2xl border border-slate-700 bg-[#0b1220] p-5"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-500">TwidyShop Order ID</p><p class="mt-2 break-all font-mono text-base font-black text-amber-300">'+hotelEsc(order.orderId||'-')+'</p><div class="my-3 border-t border-slate-700"></div><p class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Booking ID Nuitee</p><p class="mt-1 break-all font-mono text-sm font-bold text-white">'+hotelEsc(booking.bookingId||booking.hotelConfirmationCode||'-')+'</p><div class="my-4 border-t border-slate-700"></div><p class="text-[10px] text-slate-500">Total pembayaran</p><p class="mt-1 text-2xl font-black text-white">'+hotelFormatMoney(order.amount,order.currency)+'</p><div class="mt-4 rounded-xl bg-'+color+'-400/10 p-3 text-xs font-bold text-'+color+'-200"><i class="fas '+icon+' mr-2"></i>'+hotelEsc(status)+'</div><p class="mt-3 text-[10px] leading-relaxed text-slate-500">Simpan kode reservasi ini untuk keperluan bantuan dan pengecekan pesanan.</p></aside></div>';
 if(order.errorMessage)html+='<div class="mx-5 mb-5 rounded-xl bg-amber-400/10 p-4 text-xs text-amber-100 md:mx-8">'+hotelEsc(order.errorMessage)+'</div>';
 html+='<div class="flex flex-col gap-3 border-t border-slate-700 bg-[#0b1220] p-5 sm:flex-row md:px-8">'+(confirmed?'<button type="button" onclick="showHotelVoucher()" class="flex-1 rounded-xl bg-emerald-400 px-5 py-4 text-sm font-extrabold text-slate-950"><i class="fas fa-ticket-alt mr-2"></i>Lihat Invoice</button>'+(canRequestCancellation?'<button type="button" onclick="previewHotelCancellation(&#39;'+hotelEsc(order.token)+'&#39;)" class="flex-1 rounded-xl border border-rose-400/40 bg-rose-400/10 px-5 py-4 text-sm font-extrabold text-rose-200"><i class="fas fa-calendar-xmark mr-2"></i>Ajukan Pembatalan</button>':'<div class="flex-1 rounded-xl border border-slate-700 bg-slate-800/60 px-5 py-4 text-center text-xs font-semibold text-slate-400">'+(cancellationTags.includes('NRFN')?'Non-refundable · Tidak dapat direfund':'Kebijakan pembatalan tidak tersedia')+'</div>'):'')+'<button type="button" onclick="copyHotelOrderId()" class="flex-1 rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-xs font-bold text-amber-200"><i class="fas fa-copy mr-2"></i>Salin Order ID</button><button type="button" onclick="copyHotelBookingCode()" class="flex-1 rounded-xl border border-slate-600 px-4 py-3 text-xs font-bold text-slate-200"><i class="fas fa-copy mr-2"></i>Salin kode booking</button><button type="button" onclick="checkHotelOrder(&#39;'+hotelEsc(order.token)+'&#39;)" class="flex-1 rounded-xl bg-amber-300 px-4 py-3 text-xs font-extrabold text-slate-950"><i class="fas fa-rotate mr-2"></i>Periksa status</button><button type="button" onclick="closeHotelConfirmation();switchCategory(&#39;hotel&#39;)" class="flex-1 rounded-xl border border-slate-600 px-4 py-3 text-xs font-bold text-slate-200">Cari hotel lain</button></div></div><p class="mt-5 text-center text-[10px] text-slate-500">TwidyShop · Pemesanan hotel diproses melalui Nuitee</p></div>';
 page.innerHTML=html;const oldSection=document.getElementById('hotelOrderSection');if(oldSection)oldSection.classList.add('hidden');window.scrollTo({top:0,behavior:'instant'});
}

function closeHotelCancellationModal(){document.getElementById('hotelCancellationModal')?.remove();}
function hotelFormatDateTime(value,timezone){
 if(!value)return 'Waktu sesuai ketentuan hotel';
 return String(value).replace('T',' ')+' '+String(timezone||'timezone dari kebijakan hotel');
}
async function previewHotelCancellation(token){
 try{
  const response=await fetch('/api/hotels/cancel-preview/'+encodeURIComponent(token),{cache:'no-store'}),data=await response.json();
  if(!response.ok||!data.success){if(data.order)renderHotelOrder(data.order);throw new Error(data.message||'Pratinjau pembatalan gagal dimuat.');}
  const p=data.preview||{},policies=Array.isArray(p.policies)?p.policies:[],modal=document.createElement('div');modal.id='hotelCancellationModal';
  modal.style.cssText='position:fixed;inset:0;z-index:500;background:rgba(3,8,18,.88);overflow-y:auto;padding:18px 12px;display:flex;align-items:center;justify-content:center;';
  const row=(label,value,cls='text-white')=>'<div class="flex justify-between gap-3 py-2 text-xs"><span class="text-slate-400">'+label+'</span><b class="'+cls+'">'+value+'</b></div>';
  const policyHtml=policies.length?policies.map(x=>'<div class="flex justify-between gap-3 border-t border-white/5 py-2 text-[10px]"><span class="text-slate-300">'+hotelEsc(hotelFormatDateTime(x.cancelTime,x.timezone))+'</span><b class="text-slate-200">'+(Number(x.amount)===0?'Tanpa penalti':hotelEsc(hotelFormatMoney(x.amount,x.currency||p.currency)))+'</b></div>').join(''):'<p class="text-[10px] leading-5 text-slate-400">Rincian penalti per tanggal tidak tersedia pada data booking ini.</p>';
  modal.innerHTML='<div class="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#111a2a] p-5 shadow-2xl"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] font-bold uppercase tracking-widest text-rose-300">Konfirmasi pembatalan</p><h2 class="mt-1 text-xl font-black text-white">Batalkan reservasi hotel?</h2></div><button type="button" onclick="closeHotelCancellationModal()" class="rounded-lg border border-slate-600 px-3 py-2 text-slate-300">✕</button></div><p class="mt-3 text-xs leading-5 text-slate-400">Periksa rincian di bawah. Permintaan dikirim ke Nuitee; reservasi yang sudah dibatalkan tidak dapat dipulihkan dari TwidyShop.</p><div class="mt-4 rounded-xl border border-slate-700 bg-[#0b1220] px-4">'+row('Total pembayaran',hotelFormatMoney(p.totalAmount,p.currency))+(p.estimateAvailable?row('Estimasi biaya pembatalan',hotelFormatMoney(p.estimatedCancellationFee,p.currency),'text-amber-200')+row('Estimasi refund',hotelFormatMoney(p.estimatedRefundAmount,p.currency),'text-emerald-300'):'<div class="border-t border-white/5 py-3 text-xs text-amber-200">Estimasi refund belum dapat dihitung. Nominal final ditentukan Nuitee setelah permintaan pembatalan.</div>')+'</div><div class="mt-4 rounded-xl border border-slate-700 bg-white/[.03] p-3"><div class="flex justify-between gap-2"><b class="text-[10px] uppercase tracking-wider text-slate-300">Kebijakan pembatalan</b><span class="text-[10px] text-slate-500">'+hotelEsc(p.refundableTag||'Tag tidak tersedia')+'</span></div><div class="mt-2">'+policyHtml+'</div></div><p class="mt-3 text-[10px] leading-5 text-slate-400">'+hotelEsc(p.notice||'Biaya final mengikuti respons Nuitee.')+'</p><p class="mt-2 text-[10px] leading-5 text-slate-500">Jika ada refund, Nuitee memprosesnya melalui metode pembayaran awal. Waktu dana terlihat mengikuti Stripe dan bank/penerbit metode pembayaran.</p><div class="mt-5 flex flex-col-reverse gap-2 sm:flex-row"><button type="button" onclick="closeHotelCancellationModal()" class="flex-1 rounded-xl border border-slate-600 px-4 py-3 text-xs font-bold text-slate-200">Jangan Batalkan</button><button type="button" id="confirmHotelCancelButton" onclick="confirmHotelCancellation(\''+hotelEsc(token)+'\',\''+hotelEsc(data.quoteId)+'\')" class="flex-1 rounded-xl bg-rose-500 px-4 py-3 text-xs font-extrabold text-white">Ya, Batalkan Reservasi</button></div><p class="mt-2 text-center text-[9px] text-slate-500">Pratinjau berlaku 5 menit. Kebijakan dicek ulang sebelum pembatalan dikirim.</p></div>';
  document.body.appendChild(modal);
 }catch(error){alert(error.message||'Tidak dapat memuat kebijakan pembatalan.');}
}
async function confirmHotelCancellation(token,quoteId){
 const button=document.getElementById('confirmHotelCancelButton');if(button){button.disabled=true;button.textContent='Mengirim permintaan ke Nuitee...';}
 try{
  const response=await fetch('/api/hotels/cancel/'+encodeURIComponent(token),{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({quoteId})}),data=await response.json();
  if(!response.ok||!data.success){closeHotelCancellationModal();if(data.quoteChanged){alert(data.message||'Kebijakan berubah. Silakan periksa estimasi terbaru.');return previewHotelCancellation(token);}if(data.order)renderHotelOrder(data.order);throw new Error(data.message||'Pembatalan belum berhasil.');}
  closeHotelCancellationModal();renderHotelOrder(data.order);const c=data.order?.cancellation||{};
  alert(data.alreadyCancelled?'Reservasi ini sebelumnya sudah dibatalkan.':'Pembatalan dikonfirmasi Nuitee. Biaya: '+hotelFormatMoney(c.cancellationFee||0,c.currency||data.order?.currency)+' · Refund: '+hotelFormatMoney(c.refundAmount||0,c.currency||data.order?.currency)+'. Status refund: '+(data.order?.refundStatus||'menunggu sinkronisasi')+'.');
 }catch(error){alert(error.message||'Pembatalan belum dapat dikonfirmasi.');}
 finally{const b=document.getElementById('confirmHotelCancelButton');if(b){b.disabled=false;b.textContent='Ya, Batalkan Reservasi';}}
}

async function checkHotelOrder(token){
    try{const response=await fetch('/api/hotels/order/'+encodeURIComponent(token));const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Status pesanan tidak dapat dimuat.');renderHotelOrder(data.order);}
    catch(e){alert(e.message||'Gagal memeriksa status pesanan.');}
}
function copyHotelOrderId(){
 const code=String(currentHotelOrderForVoucher?.orderId||'');
 if(!code)return alert('Order ID belum tersedia.');
 if(navigator.clipboard?.writeText)navigator.clipboard.writeText(code).then(()=>alert('Order ID berhasil disalin.')).catch(()=>prompt('Salin Order ID:',code));else prompt('Salin Order ID:',code);
}
function copyHotelBookingCode(){
 const o=currentHotelOrderForVoucher||{},b=o.booking||{},code=String(b.hotelConfirmationCode||b.bookingId||o.token||'');
 if(!code)return alert('Kode booking belum tersedia.');
 if(navigator.clipboard?.writeText)navigator.clipboard.writeText(code).then(()=>alert('Kode booking berhasil disalin.')).catch(()=>prompt('Salin kode booking:',code));else prompt('Salin kode booking:',code);
}
function closeHotelVoucher(){
 const el=document.getElementById('hotelVoucherOverlay');
 if(el)el.remove();
}
function showHotelVoucher(){
 const o=currentHotelOrderForVoucher;
 if(!o||String(o.status||'').toUpperCase()!=='CONFIRMED')return alert('Invoice tersedia setelah reservasi terkonfirmasi.');
 const b=o.booking||{},s=o.stay||{},r=o.room||{},h=o.hotel||{},g=o.holder||{};
 const code=String(b.hotelConfirmationCode||b.bookingId||'-');
 const invoiceNo='TSH-'+String(o.token||'').slice(0,12).toUpperCase();
 const tag=String(r.refundableTag||'').toUpperCase();
 const policy=tag==='RFN'?'Dapat dibatalkan sesuai kebijakan dan tenggat hotel.':tag==='NRFN'?'Memiliki ketentuan/penalti khusus; refund sebagian mungkin berlaku sesuai kebijakan Nuitee.':'Ikuti ketentuan pembatalan pada penawaran dan hasil pemeriksaan Nuitee.';
 const nights=Math.max(1,Math.round((new Date(s.checkout)-new Date(s.checkin))/86400000));
 const created=o.createdAt?new Date(o.createdAt):null;
 const invoiceDate=created&&!Number.isNaN(created.getTime())?created.toLocaleDateString('id-ID',{day:'2-digit',month:'long',year:'numeric'}):'-';
 const rows=[
  ['Nama tamu utama',(g.firstName||'')+' '+(g.lastName||'')],
  ['Email pemesan',g.email||'-'],
  ['Nomor HP',g.phone||'-'],
  ['Jumlah tamu',((s.occupancies||[]).reduce((n,x)=>n+(Number(x.adults)||0)+(Array.isArray(x.children)?x.children.length:0),0)||s.adults||1)+' orang'],
  ['Jumlah kamar',(s.rooms||1)+' kamar'],
  ['Check-in',s.checkin||'-'],
  ['Check-out',s.checkout||'-'],
  ['Durasi menginap',nights+' malam'],
  ['Tipe kamar',r.name||'Tidak tersedia'],
  ['Detail kamar',(r.rooms||[]).map((x,i)=>'Kamar '+(i+1)+': '+(x.name||'Kamar')+' ('+(x.adults||1)+' dewasa'+(x.children?.length?' + '+x.children.length+' anak':'')+')').join(' · ')||'Detail kamar tersedia saat pemesanan'],
  ['Paket kamar',r.boardName||'Tidak tersedia'],
  ['Kebijakan pembatalan',policy],
  ['TwidyShop Order ID',o.orderId||'-'],
  ['Booking ID Nuitee',b.bookingId||'-']
 ];
 closeHotelVoucher();
 const overlay=document.createElement('section');overlay.id='hotelVoucherOverlay';
 overlay.style.cssText='position:fixed;inset:0;z-index:400;background:rgba(3,8,18,.96);overflow-y:auto;padding:20px 14px;color:#172033;';
 overlay.innerHTML='<div data-hotel-voucher-card style="max-width:820px;margin:12px auto 35px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;box-shadow:0 24px 80px #0008;font-family:Arial,Helvetica,sans-serif">'+
 '<header style="padding:30px 34px 24px;background:#101c2e;color:#fff"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap"><div><div style="font-size:19px;font-weight:900;letter-spacing:1.5px;color:#fff">TWIDY SHOP</div><div style="margin-top:5px;color:#cbd5e1;font-size:11px">Hotel reservation invoice</div></div><div style="text-align:right"><div style="font-size:27px;font-weight:900;letter-spacing:2px">INVOICE</div><div style="margin-top:5px;color:#cbd5e1;font-size:11px">Invoice No. <strong style="color:#fff">'+hotelEsc(invoiceNo)+'</strong></div><div style="margin-top:4px;color:#cbd5e1;font-size:11px">Invoice Date: '+hotelEsc(invoiceDate)+'</div></div></div></header>'+
 '<main style="padding:30px 34px">'+
 '<div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding-bottom:20px;border-bottom:1px solid #e2e8f0"><div><div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;font-weight:800">Billed for hotel reservation</div><h2 style="font-size:22px;line-height:1.3;font-weight:900;color:#111827;margin:8px 0 5px">'+hotelEsc(h.name||'Hotel')+'</h2><div style="font-size:12px;line-height:1.6;color:#64748b">'+hotelEsc(h.address||'')+'</div></div><div style="padding:8px 13px;border-radius:4px;background:#dcfce7;color:#166534;font-size:11px;font-weight:900;letter-spacing:.8px">✓ PAYMENT CONFIRMED</div></div>'+
 '<section style="padding:22px 0 18px"><div style="font-size:11px;font-weight:900;letter-spacing:1px;color:#64748b;text-transform:uppercase;margin-bottom:12px">Reservation details</div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:0 28px;border-top:1px solid #e2e8f0">'+rows.map(x=>'<div style="padding:13px 0;border-bottom:1px solid #e2e8f0"><div style="font-size:10px;color:#64748b;text-transform:uppercase;letter-spacing:.5px">'+hotelEsc(x[0])+'</div><div style="font-size:14px;font-weight:700;color:#172033;margin-top:5px;overflow-wrap:anywhere">'+hotelEsc(x[1])+'</div></div>').join('')+'</div></section>'+
 '<section style="padding:18px 20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px"><div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;color:#475569"><span>Hotel reservation payment</span><span>'+hotelEsc(hotelFormatMoney(o.amount,o.currency))+'</span></div><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:14px;padding-top:14px;border-top:1px solid #dbe2ea"><strong style="font-size:15px;color:#111827">TOTAL PAID</strong><strong style="font-size:23px;color:#111827">'+hotelEsc(hotelFormatMoney(o.amount,o.currency))+'</strong></div></section>'+
 '<div style="display:flex;justify-content:center;padding:30px 0 8px"><div style="border:3px double #15803d;color:#15803d;padding:12px 24px;text-align:center;transform:rotate(-3deg);min-width:180px"><div style="font-size:15px;font-weight:900;letter-spacing:2px">TWIDY SHOP</div><div style="font-size:27px;line-height:1.15;font-weight:1000;letter-spacing:3px">PAID</div><div style="font-size:11px;font-weight:900;letter-spacing:2px">RECEIPT · LUNAS</div></div></div>'+
 '<div style="margin-top:18px;padding-top:16px;border-top:1px dashed #cbd5e1"><div style="font-size:10px;color:#64748b;text-transform:uppercase;letter-spacing:.7px">Hotel confirmation code</div><div style="margin-top:5px;font:800 15px/1.5 monospace;color:#172033;overflow-wrap:anywhere">'+hotelEsc(code)+'</div></div>'+
 '</main><footer style="padding:22px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#475569;font-size:12px;line-height:1.8;text-align:center"><div style="font-weight:700;color:#172033">If you have any questions, please contact us</div><div style="display:flex;justify-content:center;align-items:center;gap:8px 18px;flex-wrap:wrap"><span>Email: twidy@outlook.jp</span><span>Phone: 628970108026</span></div><div style="margin-top:5px;font-weight:800;color:#172033">twidyshop.my.id</div></footer>'+
 '<div data-html2canvas-ignore="true" style="display:flex;gap:12px;justify-content:flex-end;padding:18px 24px;background:#fff;border-top:1px solid #e2e8f0;flex-wrap:wrap"><button type="button" onclick="shareHotelVoucherImage()" style="padding:13px 20px;border:0;border-radius:8px;background:#dbeafe;color:#1e40af;font-weight:900"><i class="fas fa-share-nodes" style="margin-right:8px"></i>Bagikan Gambar</button><button type="button" onclick="closeHotelVoucher()" style="padding:13px 20px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#334155;font-weight:800">Tutup</button><button type="button" onclick="saveHotelVoucherPdf()" style="padding:13px 22px;border:0;border-radius:8px;background:#f6c94a;color:#111827;font-weight:900"><i class="fas fa-file-pdf" style="margin-right:8px"></i>Simpan PDF</button></div></div>';
 document.body.appendChild(overlay);
 window.currentHotelVoucherRows=rows;
}
async function loadHotelPdfLibraries(){
 if(window.html2canvas&&window.jspdf?.jsPDF)return;
 if(window.__hotelVoucherLibLoading)return window.__hotelVoucherLibLoading;
 window.__hotelVoucherLibLoading=Promise.all([
  new Promise((resolve,reject)=>{if(window.html2canvas)return resolve();const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';s.onload=resolve;s.onerror=()=>reject(new Error('Gagal memuat renderer voucher.'));document.head.appendChild(s);}),
  new Promise((resolve,reject)=>{if(window.jspdf?.jsPDF)return resolve();const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js';s.onload=resolve;s.onerror=()=>reject(new Error('Gagal memuat pembuat PDF.'));document.head.appendChild(s);})
 ]);
 try{await window.__hotelVoucherLibLoading;}finally{window.__hotelVoucherLibLoading=null;}
}
async function captureHotelVoucherCanvas(){
 const card=document.querySelector('#hotelVoucherOverlay [data-hotel-voucher-card]');
 if(!card)throw new Error('Preview invoice tidak ditemukan.');
 await loadHotelPdfLibraries();
 const image=card.querySelector('img');
 if(image){
  image.crossOrigin='anonymous';
  if(!image.complete){await new Promise(resolve=>{image.onload=resolve;image.onerror=resolve;setTimeout(resolve,8000);});}
  if(image.decode){try{await image.decode();}catch(e){}}
 }
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 return await window.html2canvas(card,{scale:2,useCORS:true,allowTaint:false,backgroundColor:'#ffffff',logging:false,windowWidth:Math.max(card.scrollWidth,920),imageTimeout:15000,ignoreElements:el=>el.hasAttribute&&el.hasAttribute('data-html2canvas-ignore')});
}
function hotelVoucherFileName(ext){
 const name=String((currentHotelOrderForVoucher?.hotel||{}).name||'Hotel').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'').slice(0,40)||'Hotel';
 return 'Invoice-TwidyShop-'+name+'.'+ext;
}
async function saveHotelVoucherPdf(){
 const button=document.querySelector('#hotelVoucherOverlay button[onclick="saveHotelVoucherPdf()"]');
 if(button){button.disabled=true;button.textContent='Menyiapkan PDF...';}
 try{
  const canvas=await captureHotelVoucherCanvas(),image=canvas.toDataURL('image/jpeg',0.98);
  const doc=new window.jspdf.jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});
  const margin=8,ratio=Math.min((210-margin*2)/canvas.width,(297-margin*2)/canvas.height),w=canvas.width*ratio,h=canvas.height*ratio;
  doc.addImage(image,'JPEG',(210-w)/2,(297-h)/2,w,h,undefined,'FAST');
  doc.save(hotelVoucherFileName('pdf'));
 }catch(e){console.error('Hotel voucher PDF:',e);alert(e.message||'PDF gagal dibuat. Jika foto hotel tidak muncul, coba muat ulang voucher.');}
 finally{if(button){button.disabled=false;button.innerHTML='<i class="fas fa-file-pdf" style="margin-right:8px"></i>Simpan PDF';}}
}
async function shareHotelVoucherImage(){const button=document.querySelector('#hotelVoucherOverlay button[onclick="shareHotelVoucherImage()"]');if(button){button.disabled=true;button.textContent='Menyiapkan gambar...';}try{const canvas=await captureHotelVoucherCanvas(),blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Gagal membuat PNG invoice.')),'image/png')),file=new File([blob],hotelVoucherFileName('png'),{type:'image/png'});if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'Invoice Hotel TwidyShop',text:'Invoice hotel TwidyShop - PAID.'});return;}catch(e){if(e.name==='AbortError')return;console.warn('Share gagal, fallback unduhan:',e);}}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=hotelVoucherFileName('png');document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);alert('PNG invoice diunduh. Silakan bagikan dari folder Download atau galeri.');}catch(e){console.error('Share invoice:',e);alert(e.message||'Gambar invoice gagal dibuat.');}finally{if(button){button.disabled=false;button.innerHTML='<i class="fas fa-share-nodes" style="margin-right:8px"></i>Bagikan Gambar';}}}
async function handleHotelPaymentReturn(){
    const params=new URLSearchParams(window.location.search);
    if(params.get('hotel_payment')!=='success')return;
    const token=params.get('ref')||'';
    const transactionId=params.get('tid')||'';
    const prebookId=params.get('pid')||'';
    history.replaceState({},'',window.location.pathname);
    const page=showHotelConfirmationLoading('Pembayaran berhasil kembali dari Nuitee. Kami sedang menyelesaikan reservasi hotelmu. Mohon tunggu beberapa saat.');
    if(!/^[a-f0-9]{48}$/.test(token)){
        page.innerHTML='<div class="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 text-center"><i class="fas fa-triangle-exclamation text-4xl text-amber-300"></i><h1 class="mt-5 text-2xl font-black text-white">Referensi pembayaran tidak valid</h1><p class="mt-3 text-sm text-slate-400">Silakan hubungi bantuan TwidyShop agar transaksi dapat diperiksa.</p><button onclick="closeHotelConfirmation()" class="mt-6 rounded-xl bg-amber-300 px-5 py-3 text-sm font-bold text-slate-950">Kembali ke TwidyShop</button></div>';
        return;
    }
    localStorage.setItem('twidyHotelLastOrderToken',token);
    try{
        const response=await fetch('/api/hotels/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderToken:token,transactionId,prebookId})});
        const data=await response.json();
        if(data.order){renderHotelOrder(data.order);return;}
        throw new Error(data.message||'Konfirmasi booking belum berhasil.');
    }catch(e){
        page.innerHTML='<div class="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 text-center"><i class="fas fa-circle-exclamation text-4xl text-amber-300"></i><h1 class="mt-5 text-2xl font-black text-white">Pembayaran sedang diverifikasi</h1><p class="mt-3 text-sm leading-relaxed text-slate-400">'+hotelEsc(e.message||'Reservasi belum dapat dikonfirmasi otomatis.')+'</p><button type="button" onclick="checkHotelOrder(\''+hotelEsc(token)+'\')" class="mt-6 rounded-xl bg-amber-300 px-5 py-3 text-sm font-extrabold text-slate-950">Coba periksa status lagi</button><button type="button" onclick="closeHotelConfirmation()" class="mt-3 rounded-xl border border-slate-600 px-5 py-3 text-xs font-bold text-slate-200">Kembali ke TwidyShop</button></div>';
    }
}
window.addEventListener('DOMContentLoaded',function(){
    initializeHotelDates();
    if(new URLSearchParams(window.location.search).get('hotel_payment')==='success') {
        handleHotelPaymentReturn();
    } else {
        localStorage.removeItem('twidyHotelLastOrderToken');
    }
});
