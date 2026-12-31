(() => {
'use strict';
let trip='oneway', results=[], context=null, flightSessionId='', selectedLegOffers={go:null,back:null}, legResults={go:null,back:null}, legSessionIds={go:'',back:''}, roundTripJourneys=[], roundTripSources={}, roundTripOutboundKey='';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateVal=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const airports=[
 ['Jakarta - Soekarno-Hatta','CGK'],['Jakarta - Halim Perdanakusuma','HLP'],['Yogyakarta International','YIA'],['Yogyakarta - Adisutjipto','JOG'],['Bali - Ngurah Rai','DPS'],['Surabaya - Juanda','SUB'],['Semarang - Ahmad Yani','SRG'],['Solo - Adi Soemarmo','SOC'],['Bandung - Kertajati','KJT'],['Medan - Kualanamu','KNO'],['Makassar - Sultan Hasanuddin','UPG'],['Balikpapan - Sepinggan','BPN'],['Lombok International','LOP'],['Batam - Hang Nadim','BTH'],['Palembang - Sultan Mahmud Badaruddin II','PLM'],['Pontianak - Supadio','PNK'],['Singapore Changi','SIN'],['Kuala Lumpur International','KUL'],['Bangkok - Suvarnabhumi','BKK'],['Tokyo - Haneda','HND']
];
const iata=value=>{const v=String(value||'').trim().toUpperCase(),m=v.match(/\(([A-Z]{3})\)\s*$/);return m?m[1]:v;};
const setupAirportAutocomplete=(inputId,listId)=>{
 const input=$(inputId),list=$(listId);if(!input||!list)return;
 const draw=()=>{const q=input.value.trim().toLowerCase();const found=airports.filter(([name,code])=>!q||name.toLowerCase().includes(q)||code.toLowerCase().includes(q)).slice(0,8);
 list.innerHTML=found.map(([name,code])=>'<button type="button" data-code="'+code+'" data-name="'+esc(name)+'" class="block w-full border-b border-slate-700 px-3 py-2.5 text-left text-xs text-slate-200 hover:bg-sky-400/10"><strong>'+esc(name)+'</strong><span class="float-right font-bold text-sky-300">'+code+'</span></button>').join('');
 list.classList.toggle('hidden',!found.length);
 };
 input.addEventListener('focus',draw);input.addEventListener('input',draw);
 list.addEventListener('mousedown',event=>{const button=event.target.closest('button[data-code]');if(!button)return;input.value=button.dataset.name+' ('+button.dataset.code+')';list.classList.add('hidden');});
 input.addEventListener('blur',()=>setTimeout(()=>list.classList.add('hidden'),120));
};
const money=(v,c='IDR')=>{try{return new Intl.NumberFormat('id-ID',{style:'currency',currency:c,maximumFractionDigits:0}).format(Number(v||0));}catch(_){return c+' '+Number(v||0).toLocaleString('id-ID');}};
const seatLabel=v=>{if(v==null||v==='')return 'Ketersediaan mengikuti provider';if(typeof v==='number'&&Number.isFinite(v))return v+' kursi tersisa';if(typeof v==='string'){const n=v.match(/\d+/);return n?n[0]+' kursi tersisa':'Ketersediaan mengikuti provider';}if(typeof v==='object'){const n=v.remaining??v.available??v.count??v.quantity??v.seatsRemaining??v.total;if(n!=null&&Number.isFinite(Number(n)))return Number(n)+' kursi tersisa';}return 'Ketersediaan mengikuti provider';};
const conditionText=value=>String(value??'').replace(/\bRefundable with penalty\b/gi,'Bisa refund dengan biaya').replace(/\bNon-refundable\b/gi,'Tidak bisa refund').replace(/\bRefundable\b/gi,'Bisa refund').replace(/\bChanges allowed with penalty\b/gi,'Bisa ubah jadwal dengan biaya').replace(/\bChanges not allowed\b/gi,'Tidak bisa ubah jadwal').replace(/\bChange allowed\b/gi,'Bisa ubah jadwal').replace(/\bNo changes\b/gi,'Tidak bisa ubah jadwal').replace(/\bwith penalty\b/gi,'dengan biaya').replace(/\bwithout penalty\b/gi,'tanpa biaya').replace(/\bpenalty\b/gi,'biaya perubahan').replace(/\bfee(s)?\b/gi,'biaya').replace(/\bcharge(s)?\b/gi,'biaya').replace(/\bfrom\s+(\d+(?:[.,]\d+)?)\s*([A-Z]{3})\b/gi,(_,amount,currency)=>'Biaya mulai '+amount.replace('.',',')+' '+currency).replace(/\bChange biaya\s*:\s*Biaya mulai\s*/gi,'Biaya ubah jadwal: mulai ').replace(/\s+/g,' ').trim();
const collectConditions=(value,out=[],depth=0)=>{if(value==null||depth>5||out.length>=8)return out;if(typeof value==='string'||typeof value==='number'){const t=conditionText(value);if(t&&!out.includes(t))out.push(t);return out;}if(Array.isArray(value)){for(const item of value)collectConditions(item,out,depth+1);return out;}if(typeof value==='object'){for(const [key,v] of Object.entries(value)){if(/^(level|mixedCabin|mixedFareFamily|seatsRemaining|seat|cabin|fareFamily|offerId|searchId|id|token|code|type)$/i.test(key))continue;if(/^(message|description|text|summary|refund|refundable|cancellation|cancel|change|changes|penalty|fee|fees|charge|charges|condition|conditions|rule|rules)$/i.test(key)||typeof v==='object')collectConditions(v,out,depth+1);if(out.length>=8)break;}}return out;};
const ticketConditions=value=>{const lines=collectConditions(value);if(!lines.length)return '<p class="text-[11px] text-slate-400">Ketentuan refund dan perubahan mengikuti aturan maskapai.</p>';return '<ul class="space-y-1 text-[11px] text-slate-200">'+lines.map(x=>'<li>• '+esc(x)+'</li>').join('')+'</ul>';};
const baggageText=value=>{
 if(!value)return 'Detail bagasi belum tersedia sebelum verifikasi';
 const unique=items=>[...new Set(items.map(x=>String(x||'').trim()).filter(Boolean))].join(' · ');
 if(typeof value==='string')return conditionText(value);
 if(Array.isArray(value))return unique(value.map(baggageText));
 if(typeof value==='object'){
  const included=Array.isArray(value.included)?value.included:[];
  if(included.length)return unique(included.map(b=>{const kind=String(b.bagType||'').toLowerCase()==='checked'?'Bagasi tercatat':String(b.bagType||'').toLowerCase()==='cabin'?'Bagasi kabin':'Bagasi';const pieces=Number(b.pieces||1),weight=b.weightKg??b.weight??null,free=Number(b.pricing?.display?.amount)===0;return kind+' '+pieces+'×'+(weight!=null?weight+' kg':'jatah tersedia')+(free?' (termasuk)':'');}));
  const kg=value.weightKg??value.weight??value.kg??value.allowance;if(kg!=null)return String(kg)+' kg bagasi';
  if(value.hasCheckedBag===false&&value.hasCarryOnBag===false)return 'Tidak ada bagasi termasuk';
  if(value.hasCheckedBag===true||value.hasCarryOnBag===true)return (value.hasCheckedBag?'Bagasi tercatat tersedia':'')+(value.hasCheckedBag&&value.hasCarryOnBag?' · ':'')+(value.hasCarryOnBag?'Bagasi kabin tersedia':'');
  const text=value.description??value.message??value.label;if(typeof text==='string'&&text)return conditionText(text);
 }
 return 'Detail bagasi belum tersedia';
};
const cabinText=j=>{
 const fares=Array.isArray(j?.segmentFares)?j.segmentFares:[];
 const values=[...new Set(fares.map(x=>String(x?.cabin||x?.cabinClass||'').trim()).filter(Boolean))];
 if(values.length)return values.join(' / ');
 const raw=String(j?.fare?.cabin||j?.fare?.cabinClass||j?.fare?.family||'').trim();
 if(raw)return raw;
 return 'Kelas sesuai pilihan pencarian';
};
const fareName=value=>typeof value==='string'?value:(value?.family||value?.name||value?.brand||'Pilihan tarif');
const time=v=>{if(!v)return '--:--';const d=new Date(v);return Number.isNaN(d.getTime())?String(v).slice(11,16):d.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',hour12:false});};
const dateText=v=>{if(!v)return '';const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'});};
const duration=segments=>{const n=(segments||[]).reduce((s,x)=>s+Number(x.duration?.minutes||0),0);return n?Math.floor(n/60)+'j '+(n%60)+'m':'';};
const showMessage=(msg,bad)=>{const el=$('flightSearchMessage');el.textContent=msg;el.className='rounded-xl border p-4 text-sm '+(bad?'border-rose-400/30 bg-rose-400/10 text-rose-200':'border-slate-600 bg-bgCard text-slate-300');el.classList.remove('hidden');};
window.initializeFlightDates=()=>{const today=dateVal(new Date()),dep=$('flightDepartDate'),ret=$('flightReturnDate');if(dep)dep.min=today;if(ret&&dep?.value)ret.min=dep.value;const depHint=$('flightDepartDateHint'),retHint=$('flightReturnDateHint');if(depHint)depHint.classList.toggle('hidden',Boolean(dep?.value)||document.activeElement===dep);if(retHint)retHint.classList.toggle('hidden',Boolean(ret?.value)||document.activeElement===ret);};
window.setFlightTripType=type=>{trip=type==='roundtrip'?'roundtrip':'oneway';$('flightReturnWrap').classList.toggle('hidden',trip!=='roundtrip');$('flightReturnDate').required=trip==='roundtrip';$('flightOneWay').className=trip==='oneway'?'rounded-xl border border-sky-300 bg-sky-300/15 px-3 py-2.5 text-xs font-bold text-sky-100':'rounded-xl border border-slate-600 bg-[#111e32] px-3 py-2.5 text-xs font-bold text-slate-300';$('flightRoundTrip').className=trip==='roundtrip'?'rounded-xl border border-sky-300 bg-sky-300/15 px-3 py-2.5 text-xs font-bold text-sky-100':'rounded-xl border border-slate-600 bg-[#111e32] px-3 py-2.5 text-xs font-bold text-slate-300';initializeFlightDates();};
let activeStop='all',activeTime='all',activeAirlines=new Set(),maxFlightPrice=Infinity,selectedFares={},verifiedOffers={},roundTripStep='go';
const chip=(label,value,active,attrs='')=>'<button type="button" '+attrs+' data-value="'+esc(value)+'" class="shrink-0 rounded-full border px-3 py-2 text-[10px] font-bold '+(active?'border-sky-300 bg-sky-300/15 text-sky-100':'border-slate-600 bg-[#111e32] text-slate-300')+'">'+esc(label)+'</button>';
const flightStartHour=j=>{const v=j.segments?.[0]?.departureTime;const d=new Date(v);return Number.isNaN(d.getTime())?Number(String(v||'').slice(11,13)):d.getHours();};
const airlineName=j=>j.segments?.[0]?.carrier?.marketingName||j.segments?.[0]?.carrier?.operatingName||'Maskapai';
const fareKey=(j)=>String(j?.journeyKey||j?.id||j?.segments?.map(s=>[s?.carrier?.marketingCode||s?.carrier?.operatingCode||'',s?.flight?.marketingNumber||'',s?.departureTime||'',s?.arrivalTime||'',s?.originCode||'',s?.destinationCode||''].join(':')).join('|')||j?.offers?.map(o=>o?.offerId||'').filter(Boolean).join('|')||JSON.stringify(j||{}));
const paxTotal=()=>Math.max(1,Number(context?.adults||1)+Number(context?.children||0)+Number(context?.infants||0));
const displayFlightPrice=o=>context?.trip==='roundtrip'?Number(o?.displayPrices?.[roundTripStep])||null:(Number(o?.adultPrice)||Number(o?.price)||null);
const displayFlightPriceText=o=>{const p=displayFlightPrice(o);return p?money(p,o?.currency):'Harga sekali jalan tidak tersedia';};
const flightSegmentKey=segments=>(segments||[]).map(s=>[s?.carrier?.marketingCode||s?.carrier?.operatingCode||'',s?.flight?.marketingNumber||'',s?.departureTime||'',s?.arrivalTime||'',s?.originCode||'',s?.destinationCode||''].join(':')).join('|');
const flightLegSegments=(journey,direction)=>{
 const all=Array.isArray(journey?.segments)?journey.segments:[];
 const marked=all.filter(s=>String(s?.direction||'').toUpperCase()===(direction==='go'?'OUTBOUND':'INBOUND'));
 if(marked.length)return marked;
 const from=direction==='go'?context?.origin:context?.destination,to=direction==='go'?context?.destination:context?.origin;
 return all.filter(s=>String(s?.originCode||'').toUpperCase()===from&&String(s?.destinationCode||'').toUpperCase()===to);
};
const buildRoundTripLegResults=(journeys,direction)=>{
 const grouped=new Map();roundTripSources={};
 for(const journey of journeys||[]){
  const segments=flightLegSegments(journey,direction);if(!segments.length)continue;
  const key=flightSegmentKey(segments);let group=grouped.get(key);
  if(!group){group={segments,offers:[],totalDuration:null,_roundTripKey:key};grouped.set(key,group);}
  for(const offer of Array.isArray(journey.offers)?journey.offers:[]){
   if(!offer?.offerId)continue;const id=String(offer.offerId);
   if(!group.offers.some(x=>String(x.offerId)===id))group.offers.push(offer);
   roundTripSources[id]={journey,offer,sessionId:flightSessionId};
  }
 }
 return [...grouped.values()].filter(x=>x.offers.length);
};
window.searchFlights=async e=>{
 if(e)e.preventDefault();
 const origin=iata($('flightOrigin').value),destination=iata($('flightDestination').value),depart=$('flightDepartDate').value,ret=$('flightReturnDate').value,
 adults=Number($('flightAdults').value),children=Number($('flightChildren')?.value||0),infants=Number($('flightInfants')?.value||0),cabin=$('flightCabin')?.value||'economy';
 if(!/^[A-Z]{3}$/.test(origin)||!/^[A-Z]{3}$/.test(destination)||origin===destination)return showMessage('Masukkan kode bandara IATA 3 huruf yang berbeda, misalnya CGK dan DPS.',true);
 if(!depart||(trip==='roundtrip'&&(!ret||ret<depart)))return showMessage('Periksa tanggal keberangkatan dan kepulangan.',true);
 if(infants>adults)return showMessage('Jumlah bayi tidak boleh melebihi jumlah penumpang dewasa.',true);
 context={origin,destination,depart,ret,adults,children,infants,cabin,trip};selectedLegOffers={go:null,back:null};legResults={go:null,back:null};legSessionIds={go:'',back:''};roundTripJourneys=[];roundTripSources={};roundTripOutboundKey='';roundTripStep='go';selectedFares={};verifiedOffers={};
 await loadFlightLeg('go');
};
async function loadFlightLeg(direction){
 const back=direction==='back';
 if(back&&context?.trip==='roundtrip'&&Array.isArray(legResults.back)&&legResults.back.length){
  results=legResults.back;flightSessionId=legSessionIds.back||flightSessionId;roundTripStep='back';selectedFares={};renderFlightResults();$('flightResultsSection').classList.remove('hidden');$('flightResultsTitle').textContent='Pilih penerbangan pulang';$('flightResultsMeta').textContent=context.destination+' → '+context.origin+' · '+dateText(context.ret)+' · '+paxTotal()+' penumpang';return;
 }
 const legs=context.trip==='roundtrip'?[{origin:context.origin,destination:context.destination,date:context.depart,direction:'OUTBOUND'},{origin:context.destination,destination:context.origin,date:context.ret,direction:'INBOUND'}]:[{origin:context.origin,destination:context.destination,date:context.depart}];
 const leg=back?legs[1]:legs[0],button=$('flightSearchButton');
 if(button){button.disabled=true;button.textContent='Mencari penerbangan...';}
 $('flightSearchState').classList.remove('hidden');$('flightResultsSection').classList.add('hidden');$('flightEmptyState').classList.add('hidden');$('flightSearchMessage').classList.add('hidden');
 try{
  const response=await fetch('/api/flights/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({legs,adults:context.adults,children:context.children,infants:context.infants,cabinClass:String(context.cabin).toUpperCase(),currency:'IDR'})});
  const payload=await response.json();if(!response.ok||!payload.success)throw new Error(payload.message||'Pencarian penerbangan gagal.');
  const returned=Array.isArray(payload.data)?payload.data:[];flightSessionId=String(payload.sessionId||'');roundTripStep=direction;selectedFares={};activeStop='all';activeTime='all';activeAirlines.clear();maxFlightPrice=Infinity;
  if(context.trip==='roundtrip'){roundTripJourneys=returned;results=buildRoundTripLegResults(roundTripJourneys,'go');legResults.go=results;legSessionIds.go=flightSessionId;}
  else{results=returned.filter(j=>{const segments=Array.isArray(j?.segments)?j.segments:[],first=segments[0],last=segments[segments.length-1],from=String(first?.originCode||'').toUpperCase(),to=String(last?.destinationCode||'').toUpperCase();return !from||!to||(from===leg.origin&&to===leg.destination);});legResults.go=results;legSessionIds.go=flightSessionId;}
  renderFlightResults();if(results.length){$('flightResultsSection').classList.remove('hidden');$('flightResultsTitle').textContent=context.trip==='roundtrip'?'Pilih penerbangan pergi':'Pilih penerbangan';$('flightResultsMeta').textContent=leg.origin+' → '+leg.destination+' · '+dateText(leg.date)+' · '+paxTotal()+' penumpang';}
  else showMessage(context.trip==='roundtrip'?'Tidak ditemukan kombinasi penerbangan pergi-pulang yang tersedia untuk tanggal tersebut.':'Penerbangan tidak ditemukan.',false);
 }catch(error){showMessage(error.message||'Pencarian penerbangan gagal.',true);}
 finally{$('flightSearchState').classList.add('hidden');if(button){button.disabled=false;button.innerHTML='<i class="fas fa-search mr-2"></i>Cari Penerbangan';}}
}
function selectFlightByKey(key,offerId){
 const journey=results.find(x=>fareKey(x)===key),offer=journey?.offers?.find(x=>String(x.offerId)===String(offerId))||journey?.offers?.[0];if(!journey||!offer)return;
 selectedFares={[key]:String(offer.offerId)};
 if(context?.trip==='roundtrip'&&roundTripStep==='go'){
  selectedLegOffers.go={journey,offer,sessionId:flightSessionId,direction:'go',segmentKey:key};selectedLegOffers.back=null;verifiedOffers={};
  const candidates=roundTripJourneys.filter(j=>fareKey({segments:flightLegSegments(j,'go')})===key);
  legResults.back=buildRoundTripLegResults(candidates,'back');legSessionIds.back=flightSessionId;
  if(!legResults.back.length){showMessage('Penerbangan pulang yang cocok dengan pilihan pergi ini tidak tersedia. Pilih penerbangan pergi lain.',true);return;}
  roundTripStep='back';results=legResults.back;selectedFares={};activeStop='all';activeTime='all';activeAirlines.clear();maxFlightPrice=Infinity;renderFlightResults();$('flightResultsSection').classList.remove('hidden');$('flightResultsTitle').textContent='Pilih penerbangan pulang';$('flightResultsMeta').textContent=context.destination+' → '+context.origin+' · '+dateText(context.ret)+' · '+paxTotal()+' penumpang';$('flightResultsSection').scrollIntoView({behavior:'smooth',block:'start'});return;
 }
 if(context?.trip==='roundtrip'&&roundTripStep==='back'){const source=roundTripSources[String(offer.offerId)]||{};selectedLegOffers.back={journey,offer:source.offer||offer,sourceJourney:source.journey||null,sessionId:flightSessionId,direction:'back',segmentKey:key};}
 else selectedLegOffers.go={journey,offer,sessionId:flightSessionId,direction:'go'};
 renderFlightResults();const summary=$('flightFareSummary');if(summary&&!summary.classList.contains('hidden'))summary.scrollIntoView({behavior:'smooth',block:'center'});
}
window.renderFlightResults=()=>{const grid=$('flightResultsGrid');if(!grid)return;
const airlines=[...new Set(results.map(airlineName))].sort(),prices=results.flatMap(j=>(j.offers||[]).map(o=>displayFlightPrice(o)||0)).filter(n=>n>0),highest=Math.max(0,...prices);
if(!Number.isFinite(maxFlightPrice))maxFlightPrice=highest||10000000;
const stopHost=$('flightStopChips'),airHost=$('flightAirlineChips'),timeHost=$('flightTimeChips');
if(stopHost)stopHost.innerHTML=[['Semua','all'],['Langsung','direct'],['1 Transit','one']].map(([l,v])=>chip(l,v,activeStop===v,'data-filter="stop"')).join('');
if(airHost)airHost.innerHTML=airlines.map(a=>chip(a,a,activeAirlines.has(a),'data-filter="airline"')).join('')||'<span class="text-[10px] text-slate-500">Maskapai belum tersedia</span>';
if(timeHost)timeHost.innerHTML=[['Semua','all'],['Pagi','morning'],['Siang','noon'],['Sore','afternoon'],['Malam','night']].map(([l,v])=>chip(l,v,activeTime===v,'data-filter="time"')).join('');
const slider=$('flightMaxPrice');if(slider){slider.max=String(Math.max(highest,1));slider.step=String(Math.max(1000,Math.round(Math.max(highest,1)/100)));slider.value=String(Math.min(maxFlightPrice,Math.max(highest,1)));$('flightMaxPriceLabel').textContent=money(Math.min(maxFlightPrice,Math.max(highest,1)),'IDR');}
const filtered=results.filter(j=>{const stops=Math.max(0,(j.segments||[]).length-1),hour=flightStartHour(j),air=airlineName(j),lowest=Math.min(...(j.offers||[]).map(o=>displayFlightPrice(o)||Infinity));const timeOk=activeTime==='all'||(activeTime==='morning'?hour>=5&&hour<11:activeTime==='noon'?hour>=11&&hour<15:activeTime==='afternoon'?hour>=15&&hour<19:hour>=19||hour<5);return(activeStop==='all'||(activeStop==='direct'?stops===0:stops===1))&&(!activeAirlines.size||activeAirlines.has(air))&&timeOk&&lowest<=maxFlightPrice;});
const sorted=[...filtered].sort((a,b)=>$('flightSort').value==='duration'?Number(a.totalDuration?.minutes||999999)-Number(b.totalDuration?.minutes||999999):Math.min(...a.offers.map(x=>displayFlightPrice(x)||Infinity))-Math.min(...b.offers.map(x=>displayFlightPrice(x)||Infinity)));
$('flightResultsTitle').textContent=(context?.trip==='roundtrip'?(roundTripStep==='back'?'Penerbangan pulang · ':'Penerbangan pergi · '):'')+sorted.length+' pilihan penerbangan';const activeLeg=context?.trip==='roundtrip'&&roundTripStep==='back'?{origin:context.destination,destination:context.origin,date:context.ret}:{origin:context?.origin,destination:context?.destination,date:context?.depart};$('flightResultsMeta').textContent=context?activeLeg.origin+' → '+activeLeg.destination+' · '+dateText(activeLeg.date)+' · '+context.adults+' dewasa'+(context.children?' · '+context.children+' anak':'')+(context.infants?' · '+context.infants+' bayi':'')+' · '+({economy:'Ekonomi',business:'Bisnis',first:'First'}[context.cabin]||'Ekonomi'):'';
const cards=sorted.map(j=>{const seg=j.segments||[],first=seg[0]||{},last=seg[seg.length-1]||{},carrier=first.carrier||{},airline=airlineName(j),offers=[...j.offers].sort((a,b)=>(displayFlightPrice(a)||Infinity)-(displayFlightPrice(b)||Infinity)),best=offers[0],stops=Math.max(0,seg.length-1),flightNo=(carrier.marketingCode||'')+(first.flight?.marketingNumber||''),key=fareKey(j),chosen=selectedFares[key]||String(best?.offerId||''),chosenOffer=offers.find(o=>String(o.offerId)===chosen)||best;
const details=seg.map(s=>'<div class="mt-3 rounded-xl border border-slate-700 bg-[#0b1424] p-3"><div class="flex flex-wrap justify-between gap-2 text-[11px]"><strong class="text-slate-200">'+esc(s.carrier?.marketingName||airline)+' · '+esc((s.carrier?.marketingCode||'')+(s.flight?.marketingNumber||''))+'</strong><span class="text-slate-300">'+esc(time(s.departureTime))+' → '+esc(time(s.arrivalTime))+'</span></div><p class="mt-1 text-[10px] text-slate-400">'+esc(s.originCode||'')+' → '+esc(s.destinationCode||'')+(s.aircraft?.name?' · '+esc(s.aircraft.name):'')+'</p></div>').join('');
const verified=verifiedOffers[chosen]||null;const verifiedBag=verified?.baggage?baggageText(verified.baggage):'';const fareButtons=offers.slice(0,6).map((o,i)=>'<button type="button" data-fare-key="'+esc(key)+'" data-offer-id="'+esc(o.offerId)+'" class="flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left '+(String(o.offerId)===chosen?'border-sky-300 bg-sky-300/10':'border-slate-700 bg-[#0b1424]')+'"><span><span class="block text-[11px] font-bold text-slate-100">'+esc(fareName(o.fare)||('Pilihan tarif '+(i+1)))+'</span><span class="text-[10px] text-slate-400">'+(String(o.offerId)===chosen?'Terpilih':'Pilih tarif ini')+'</span></span><strong class="text-xs text-sky-200">'+displayFlightPriceText(o)+'</strong></button>').join('');
return '<article data-flight-card-key="'+esc(key)+'" class="cursor-pointer rounded-2xl border border-slate-700 bg-[#111c2d] p-4 md:p-5 transition hover:border-sky-300/60"><div class="flex flex-wrap items-center justify-between gap-3"><div class="flex min-w-0 items-center gap-3"><div class="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-300/10 text-xl text-sky-300"><i class="fas fa-plane"></i></div><div><h4 class="text-sm font-extrabold text-white">'+esc(airline)+'</h4><p class="text-[10px] text-slate-400">'+esc(flightNo)+' · '+esc(first.originCode||'')+' → '+esc(last.destinationCode||'')+'</p></div></div><div class="text-right"><div class="text-base font-black text-sky-200">'+displayFlightPriceText(chosenOffer)+'</div><div class="text-[10px] text-amber-300">'+(chosenOffer?.adultPrice?'Harga per dewasa · indikatif':'Total sesuai pencarian · harga per dewasa tidak tersedia')+'</div></div></div>'+
'<div class="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2"><div><div class="text-xl font-black text-white">'+esc(time(first.departureTime))+'</div><div class="text-xs font-bold text-slate-300">'+esc(first.originCode||'')+'</div><div class="text-[10px] text-slate-500">'+esc(dateText(first.departureTime))+'</div></div><div class="text-center"><div class="text-[10px] text-slate-400">'+esc(duration(seg))+'</div><div class="my-1 h-px w-16 bg-slate-600"></div><div class="text-[10px] font-semibold text-sky-300">'+(stops?stops+' transit':'Langsung')+'</div></div><div class="text-right"><div class="text-xl font-black text-white">'+esc(time(last.arrivalTime))+'</div><div class="text-xs font-bold text-slate-300">'+esc(last.destinationCode||'')+'</div><div class="text-[10px] text-slate-500">'+esc(dateText(last.arrivalTime))+'</div></div></div>'+
'<div class="mt-3 flex flex-wrap gap-2 text-[10px]"><span class="rounded-full bg-slate-700/70 px-2.5 py-1 text-slate-300">'+(chosenOffer?.baggage?esc(baggageText(chosenOffer.baggage)):'Verifikasi untuk detail bagasi')+'</span><span class="rounded-full bg-slate-700/70 px-2.5 py-1 text-slate-300">'+esc(cabinText({segmentFares:chosenOffer?.segmentFares,fare:chosenOffer?.fare}))+'</span><span class="rounded-full bg-slate-700/70 px-2.5 py-1 text-slate-300">'+esc(seatLabel(chosenOffer?.seats))+'</span></div><button type="button" data-select-flight="'+esc(key)+'" data-offer-id="'+esc(chosen)+'" class="mt-4 w-full rounded-xl '+(selectedFares[key]?'border border-emerald-300 bg-emerald-400/15 text-emerald-100':'bg-sky-300 text-slate-950')+' px-4 py-3 text-xs font-extrabold hover:bg-sky-200">'+(selectedFares[key]?'✓ Penerbangan dipilih':'Pilih penerbangan ini')+' · '+displayFlightPriceText(chosenOffer)+'</button><details class="mt-3"><summary class="cursor-pointer text-xs font-bold text-sky-300">Detail penerbangan & ketentuan tiket</summary>'+details+'<div class="mt-3 rounded-xl border border-slate-700 bg-[#0b1424] p-3"><h5 class="mb-2 text-[11px] font-bold uppercase tracking-wide text-sky-300">Ketentuan tiket</h5>'+ticketConditions(chosenOffer?.terms)+'</div><div class="mt-3 space-y-2"><h5 class="text-[11px] font-bold uppercase tracking-wide text-sky-300">Pilih tarif</h5>'+fareButtons+'</div><button type="button" data-verify-offer="'+esc(chosen)+'" class="mt-3 w-full rounded-xl border border-sky-300/50 bg-sky-300/10 px-3 py-3 text-xs font-extrabold text-sky-100 hover:bg-sky-300/20">'+(verified?'Perbarui verifikasi harga & bagasi':'Verifikasi harga & detail bagasi')+'</button>'+(verified?'<div class="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/5 p-3"><div class="text-[10px] font-bold uppercase tracking-wide text-emerald-300">Terverifikasi dari Nuitee</div><div class="mt-1 text-sm font-black text-white">'+money(verified.price,verified.currency)+'</div><p class="mt-1 text-[11px] text-slate-200">'+esc(verifiedBag||'Detail bagasi belum tersedia dari provider')+'</p></div>':'')+'</div></details><p class="mt-3 text-[10px] text-slate-500">Harga pencarian bersifat indikatif. Verifikasi mengambil harga dan jatah bagasi terbaru; harga final tetap dikonfirmasi sebelum pembayaran.</p></article>';}).join('');
grid.innerHTML=cards||'<div class="rounded-xl border border-slate-700 p-5 text-center text-xs text-slate-400">Tidak ada penerbangan yang sesuai filter. Coba ubah atau reset filter.</div>';
// Bind selection directly to each freshly rendered button. This avoids relying only on
// delegated bubbling when the results panel is re-rendered after every selection.
grid.querySelectorAll('button[data-select-flight]').forEach(button=>{
 button.addEventListener('click',event=>{
  event.preventDefault();
  event.stopPropagation();
  selectFlightByKey(button.dataset.selectFlight,button.dataset.offerId);
 });
});
if(context?.trip==='roundtrip'){$('flightRoundTripSteps').classList.remove('hidden');$('flightRoundTripSteps').innerHTML='<div class="flex flex-wrap items-center gap-2"><button type="button" data-flight-step="go" class="rounded-full px-3 py-2 '+(roundTripStep==='go'?'bg-sky-300/15 text-sky-100':'bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/20')+'">1. Pilih Pergi '+(selectedLegOffers.go?'✓':'')+'</button><span class="text-slate-500">→</span><button type="button" data-flight-step="back" class="rounded-full px-3 py-2 '+(roundTripStep==='back'?'bg-sky-300/15 text-sky-100':(selectedLegOffers.go?'bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/20':'bg-slate-700 text-slate-500'))+'" '+(!selectedLegOffers.go?'disabled':'')+'>2. Pilih Pulang '+(selectedLegOffers.back?'✓':'')+'</button><span class="text-slate-500">→</span><button type="button" data-flight-step="summary" class="rounded-full bg-slate-700 px-3 py-2 text-slate-200 hover:bg-sky-300/15 hover:text-sky-100">3. Ringkasan</button></div><p class="mt-2 text-[10px] font-normal text-slate-400">Pilih tiket pada setiap tahap. Kamu bisa kembali ke tahap sebelumnya untuk mengganti pilihan.</p>';}else $('flightRoundTripSteps').classList.add('hidden');
const selected=Object.entries(selectedFares).map(([k,id])=>{const j=results.find(x=>fareKey(x)===k);return {journey:j,offer:j?.offers?.find(o=>String(o.offerId)===id)};}).filter(x=>x.offer);
const summary=$('flightFareSummary');
if(selected.length){const current=selected[0];selectedLegOffers[roundTripStep]={journey:current.journey,offer:current.offer,sessionId:flightSessionId,direction:roundTripStep};}
const legs=[selectedLegOffers.go,...(selectedLegOffers.back?[selectedLegOffers.back]:[])].filter(Boolean);
const roundTripComplete=context?.trip==='roundtrip'&&Boolean(selectedLegOffers.go&&selectedLegOffers.back);
const finalLeg=context?.trip==='roundtrip'?selectedLegOffers.back:selectedLegOffers.go;
const finalOfferId=finalLeg?.offer?.offerId;
const total=Number(verifiedOffers[finalOfferId]?.price||finalLeg?.offer?.price||0);
if(legs.length){
 summary.classList.remove('hidden');
 const visibleLegs=context?.trip==='roundtrip'&&!roundTripComplete?[selectedLegOffers.go]:legs;
 const legRows=visibleLegs.map(x=>'<div class="mt-2 flex items-center justify-between gap-3 text-xs"><span class="text-slate-300">'+(x.direction==='back'?'Pulang':'Pergi')+' · '+esc(x.journey?.segments?.[0]?.originCode||'')+' → '+esc(x.journey?.segments?.slice(-1)[0]?.destinationCode||'')+'</span>'+(context?.trip==='roundtrip'?'<span class="text-[10px] text-slate-500">Bagian dari satu tiket pulang-pergi</span>':'<span class="text-[10px] text-slate-500">Penerbangan terpilih</span>')+'</div>').join('');
 const allVerified=Boolean(finalOfferId&&verifiedOffers[finalOfferId]);
 const action=context?.trip==='roundtrip'&&!roundTripComplete?'<button type="button" id="flightContinueReturn" class="mt-4 w-full rounded-xl bg-sky-300 px-4 py-3 text-xs font-extrabold text-slate-950">Lanjut cari penerbangan pulang <i class="fas fa-arrow-right ml-1"></i></button>':allVerified?'<button type="button" id="flightBookingDetails" class="mt-4 w-full rounded-xl bg-sky-300 px-4 py-3 text-xs font-extrabold text-slate-950">Isi data penumpang & lanjut pembayaran</button>':'<button type="button" id="flightVerifySelected" class="mt-4 w-full rounded-xl border border-sky-300 bg-sky-300/10 px-4 py-3 text-xs font-extrabold text-sky-100">Verifikasi harga & bagasi '+(context?.trip==='roundtrip'?'tiket pergi-pulang':'penerbangan ini')+'</button>';
 const totalBlock=context?.trip==='roundtrip'&&!roundTripComplete?'<div class="mt-3 border-t border-slate-700 pt-3"><p class="text-xs font-bold text-slate-300">Total pergi-pulang</p><p class="mt-1 text-xs text-amber-200">Pilih penerbangan pulang untuk melihat total akhir. Harga tidak dijumlahkan dua kali.</p></div>':'<div class="mt-3 flex items-center justify-between border-t border-slate-700 pt-3"><span class="text-xs font-bold text-slate-300">'+(context?.trip==='roundtrip'?'Total pergi-pulang':'Total tiket')+'</span><strong class="text-xl font-black text-sky-200">'+money(total,'IDR')+'</strong></div>';
 summary.innerHTML='<h4 class="text-sm font-extrabold text-white">Ringkasan penerbangan terpilih</h4>'+legRows+totalBlock+'<p class="mt-1 text-[10px] text-slate-400">'+paxTotal()+' penumpang · '+(context?.trip==='roundtrip'?'satu offer resmi Nuitee untuk pergi-pulang':'harga indikatif, verifikasi sebelum bayar')+'</p>'+action;
}else summary.classList.add('hidden');
};
$('flightFilters')?.addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(!b)return;const type=b.dataset.filter,v=b.dataset.value;if(type==='stop')activeStop=v;if(type==='time')activeTime=v;if(type==='airline'){activeAirlines.has(v)?activeAirlines.delete(v):activeAirlines.add(v);}renderFlightResults();});
$('flightFilters')?.addEventListener('change',e=>{if(e.target.id==='flightMaxPrice'){maxFlightPrice=Number(e.target.value);renderFlightResults();}});
$('flightResetFilters')?.addEventListener('click',()=>{activeStop='all';activeTime='all';activeAirlines.clear();maxFlightPrice=Math.max(0,...results.flatMap(j=>(j.offers||[]).map(o=>Number(o.price)||0)));renderFlightResults();});

async function loadFlightPaymentSdk(){
 if(window.LiteAPIPayment)return;
 await new Promise((resolve,reject)=>{
  const existing=document.querySelector('script[data-nuitee-payment-sdk]');
  if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});return;}
  const script=document.createElement('script');script.src='https://payment-wrapper.liteapi.travel/dist/liteAPIPayment.js?v=a1';script.async=true;script.dataset.nuiteePaymentSdk='true';script.onload=resolve;script.onerror=()=>reject(new Error('Payment SDK Nuitee gagal dimuat.'));document.head.appendChild(script);
 });
 if(!window.LiteAPIPayment)throw new Error('Payment SDK Nuitee tidak tersedia.');
}
function showFlightPassengerForm(){
 if(context.trip==='roundtrip'&&(!selectedLegOffers.go||!selectedLegOffers.back))return alert('Pilih tiket pergi dan pulang terlebih dahulu.');
 const legs=[context.trip==='roundtrip'?selectedLegOffers.back:selectedLegOffers.go].filter(Boolean);
 if(legs.length!==1)return alert('Pilih penerbangan terlebih dahulu.');
 if(!legs.every(x=>verifiedOffers[x.offer.offerId]))return alert('Verifikasi harga setiap penerbangan terlebih dahulu.');
 const requirements=legs.map(x=>verifiedOffers[x.offer.offerId]?.bookingRequirements||{});
 const needsDocument=requirements.some(x=>String(x.document||'').toLowerCase()==='required');
 const documentTypes=[...new Set(requirements.flatMap(x=>Array.isArray(x.documentTypes)?x.documentTypes:[]))];if(!documentTypes.length)documentTypes.push('passport');
 const types=[...Array(context.adults).fill(0),...Array(context.children).fill(1),...Array(context.infants).fill(2)];
 const modal=document.createElement('div');modal.id='flightPassengerModal';modal.className='fixed inset-0 z-[170] overflow-y-auto bg-black/85 px-3 py-6';let paxHtml='';
 types.forEach((type,i)=>{paxHtml+='<div class="rounded-xl border border-slate-700 bg-[#0b1424] p-3"><p class="mb-2 text-xs font-bold text-sky-200">Penumpang '+(i+1)+' · '+(['Dewasa','Anak','Bayi'][type])+'</p><div class="grid grid-cols-2 gap-2"><label class="text-[10px] text-slate-400">Nama depan<input name="p'+i+'_first" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="text-[10px] text-slate-400">Nama belakang<input name="p'+i+'_last" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="text-[10px] text-slate-400">Tanggal lahir<input name="p'+i+'_birth" type="date" required class="mt-1 w-full min-w-0 rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="text-[10px] text-slate-400">Jenis kelamin<select name="p'+i+'_gender" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"><option value="">Pilih</option><option value="M">Laki-laki</option><option value="F">Perempuan</option></select></label><label class="col-span-2 text-[10px] text-slate-400">Kewarganegaraan (kode negara)<input name="p'+i+'_nation" value="ID" maxlength="2" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs uppercase text-white"></label><label class="col-span-2 text-[10px] text-slate-400">Nomor Induk Kependudukan (NIK)<input name="p'+i+'_nik" inputmode="numeric" maxlength="16" pattern="[0-9]{16}" placeholder="16 digit NIK" class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label>'+(needsDocument?'<div class="col-span-2 mt-1 rounded-lg border border-slate-700 p-3"><p class="mb-2 text-[10px] font-bold text-amber-200">Dokumen perjalanan wajib untuk penerbangan ini</p><label class="block text-[10px] text-slate-400">Jenis dokumen<select name="p'+i+'_doctype" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white">'+documentTypes.map(x=>'<option value="'+esc(x)+'">'+esc(x==='passport'?'Paspor':x==='id_card'?'KTP':x)+'</option>').join('')+'</select></label><label class="mt-2 block text-[10px] text-slate-400">Nomor dokumen<input name="p'+i+'_doc" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><div class="mt-2 grid grid-cols-2 gap-2"><label class="text-[10px] text-slate-400">Negara penerbit<input name="p'+i+'_issue" value="ID" maxlength="2" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs uppercase text-white"></label><label class="text-[10px] text-slate-400">Berlaku sampai<input name="p'+i+'_expiry" type="date" required class="mt-1 w-full min-w-0 rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label></div></div>':'')+'</div></div>';});
 modal.innerHTML='<div class="mx-auto my-4 w-full max-w-2xl rounded-2xl border border-slate-600 bg-[#101827] p-4 md:p-6"><div class="flex items-center justify-between"><h3 class="text-lg font-extrabold text-white">Data penumpang</h3><button type="button" id="flightPassengerClose" class="rounded-lg border border-slate-600 px-3 py-2 text-slate-300">Tutup</button></div><p class="mt-1 text-xs text-slate-400">Isi data sesuai identitas. Dokumen perjalanan hanya diminta jika diwajibkan maskapai pada salah satu penerbangan.</p><form id="flightPassengerForm" class="mt-4 space-y-3"><div class="rounded-xl border border-slate-700 bg-[#0b1424] p-3"><p class="mb-2 text-xs font-bold text-sky-200">Kontak pemesan</p><div class="grid grid-cols-2 gap-2"><label class="col-span-2 text-[10px] text-slate-400">Nama lengkap<input name="contactName" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="col-span-2 text-[10px] text-slate-400">Email<input name="email" type="email" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="text-[10px] text-slate-400">Kode negara<input name="phoneCode" value="62" required class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label><label class="text-[10px] text-slate-400">Nomor HP<input name="phone" required inputmode="numeric" class="mt-1 w-full rounded-lg border border-slate-600 bg-[#111e32] p-2 text-xs text-white"></label></div></div>'+paxHtml+'<button type="submit" class="w-full rounded-xl bg-sky-300 px-4 py-3 text-xs font-extrabold text-slate-950">Lanjut ke pembayaran Nuitee</button></form></div>';
 document.body.appendChild(modal);$('flightPassengerClose').onclick=()=>modal.remove();
 $('flightPassengerForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;const fd=new FormData(form),passengers=[];
 const invalidNikIndex=types.findIndex((_,i)=>String(fd.get('p'+i+'_nation')||'').toUpperCase()==='ID'&&String(fd.get('p'+i+'_nik')||'').replace(/\D/g,'').length!==16);if(invalidNikIndex>=0){alert('NIK penumpang '+(invalidNikIndex+1)+' harus 16 digit.');return;}
 types.forEach((type,i)=>{const p={passengerType:type,firstName:fd.get('p'+i+'_first').trim(),lastName:fd.get('p'+i+'_last').trim(),birthday:fd.get('p'+i+'_birth'),gender:fd.get('p'+i+'_gender'),nationality:String(fd.get('p'+i+'_nation')).toUpperCase(),nik:String(fd.get('p'+i+'_nik')||'').replace(/\D/g,'')};if(needsDocument){p.documentType=fd.get('p'+i+'_doctype');p.documentNumber=fd.get('p'+i+'_doc').trim();p.documentIssueCountry=String(fd.get('p'+i+'_issue')).toUpperCase();p.documentExpiry=fd.get('p'+i+'_expiry');}passengers.push(p);});
 const contactParts=String(fd.get('contactName')||'').trim().split(/\s+/),passengerData={contact:{firstName:contactParts.shift()||'',lastName:contactParts.join(' ')||'-',email:fd.get('email').trim(),phoneCountryCode:String(fd.get('phoneCode')).replace(/\D/g,''),phoneNumber:String(fd.get('phone')).replace(/\D/g,'')},passengers};
 const payable=context.trip==='roundtrip'?selectedLegOffers.back:selectedLegOffers.go;const queue=payable?[{offerId:payable.offer.offerId,sessionId:payable.sessionId,direction:context.trip==='roundtrip'?'roundtrip':'go',baggage:payable.offer.baggage??null,segmentFares:payable.offer.segmentFares??[],fare:payable.offer.fare??null}]:[];if(!queue.length)throw new Error('Pilihan tiket final belum tersedia.');sessionStorage.setItem('twidyFlightQueue',JSON.stringify(queue));sessionStorage.setItem('twidyFlightPassengers',JSON.stringify(passengerData));sessionStorage.removeItem('twidyFlightDone');
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Menyiapkan pembayaran...';try{await startNextFlightPayment(queue[0],passengerData);modal.remove();}catch(error){button.disabled=false;button.textContent='Lanjut ke pembayaran Nuitee';alert(error.message||'Gagal menyiapkan pembayaran.');}
 };
}
function flightServicePrice(service,currency){
 const p=service?.pricing?.display||service?.price?.display||service?.pricing||{};
 const amount=Number(p.amount??p.total??service?.amount??service?.price??0),cur=String(p.currency||service?.currency||currency||'IDR');
 return amount>0?money(amount,cur):'Harga mengikuti Nuitee';
}
function showFlightExtras(data,passengerData){
 const groups=Array.isArray(data.servicesAttachable?.groups)?data.servicesAttachable.groups:[];
 const available=groups.filter(g=>Array.isArray(g.services)&&g.services.length);
 if(!available.length)return Promise.resolve([]);
 return new Promise(resolve=>{
  const modal=document.createElement('div');modal.id='flightExtrasModal';modal.className='fixed inset-0 z-[185] overflow-y-auto bg-black/85 p-3';
  const pax=Array.isArray(passengerData?.passengers)?passengerData.passengers:[];
  const paxNames=pax.map((p,i)=>(p.firstName+' '+p.lastName).trim()||('Penumpang '+(i+1)));
  const cards=available.map((group,gi)=>{
   const groupLabel=group.label||group.name||((String(group.category||group.type||'').toLowerCase().includes('bag')?'Bagasi tambahan':'Pilihan kursi'));
   const services=group.services.map((service,si)=>{
    const id=String(service.serviceId||'');if(!id)return '';
    const name=service.name||service.label||groupLabel;
    const detail=service.description||service.metadata?.baggage?.description||service.metadata?.seat?.seatNumber||'';
    const paxType=String(service.passengerType||'').toUpperCase();
    const defaultPax=pax.findIndex(p=>paxType==='ALL'||(paxType==='ADT'&&p.passengerType===0)||(paxType==='CHD'&&p.passengerType===1)||(paxType==='INF'&&p.passengerType===2));
    const max=Math.max(1,Math.min(20,Number(service.metadata?.baggage?.maxQuantity||service.maxQuantity||1)));
    return '<label class="flex gap-3 rounded-xl border border-slate-700 bg-[#0b1424] p-3"><input type="checkbox" class="flight-extra-check mt-1 h-4 w-4 accent-sky-300" data-service-id="'+esc(id)+'" data-max="'+max+'" data-group="'+gi+'" data-service="'+si+'"><span class="min-w-0 flex-1"><span class="block text-xs font-bold text-white">'+esc(name)+'</span><span class="mt-1 block text-[10px] text-slate-400">'+esc(detail||groupLabel)+'</span><span class="mt-2 block text-xs font-bold text-sky-200">'+esc(flightServicePrice(service,data.currency))+'</span><span class="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">Untuk <select class="flight-extra-pax rounded-lg border border-slate-600 bg-[#111e32] px-2 py-1 text-white">'+paxNames.map((n,i)=>'<option value="'+i+'" '+(i===Math.max(0,defaultPax)?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select>'+(max>1?' Jumlah <select class="flight-extra-qty rounded-lg border border-slate-600 bg-[#111e32] px-2 py-1 text-white">'+Array.from({length:max},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'</option>').join('')+'</select>':'')+'</span></span></label>';
   }).join('');
   return '<section class="mt-4"><h4 class="mb-2 text-xs font-extrabold uppercase tracking-wide text-sky-200">'+esc(groupLabel)+'</h4><div class="space-y-2">'+services+'</div></section>';
  }).join('');
  modal.innerHTML='<div class="mx-auto my-5 w-full max-w-xl rounded-2xl border border-slate-600 bg-[#101827] p-5"><div class="flex items-center justify-between gap-3"><div><p class="text-[10px] font-bold uppercase tracking-widest text-sky-300">Layanan tambahan Nuitee</p><h3 class="mt-1 text-lg font-extrabold text-white">Lengkapi perjalananmu</h3></div><span class="rounded-full bg-slate-700 px-3 py-1 text-[10px] text-slate-300">Opsional</span></div><p class="mt-2 text-xs text-slate-400">Pilih bagasi atau kursi yang tersedia. Harga berasal dari Nuitee dan akan ditambahkan ke total pembayaran.</p>'+cards+'<div class="mt-5 rounded-xl border border-slate-700 bg-[#0b1424] p-3 text-[10px] text-slate-400">Layanan hanya tersedia jika ditawarkan oleh maskapai untuk penerbangan ini. Kamu bisa melewati langkah ini.</div><div class="mt-4 grid grid-cols-2 gap-2"><button type="button" id="flightExtrasSkip" class="rounded-xl border border-slate-600 px-3 py-3 text-xs font-bold text-slate-300">Lewati</button><button type="button" id="flightExtrasApply" class="rounded-xl bg-sky-300 px-3 py-3 text-xs font-extrabold text-slate-950">Terapkan pilihan</button></div></div>';
  document.body.appendChild(modal);
  const finish=selected=>{modal.remove();resolve(selected);};
  modal.querySelector('#flightExtrasSkip').onclick=()=>finish([]);
  modal.querySelector('#flightExtrasApply').onclick=()=>{
   const selected=[];
   modal.querySelectorAll('.flight-extra-check:checked').forEach(check=>{
    const group=available[Number(check.dataset.group)],service=group?.services?.[Number(check.dataset.service)];
    if(!service)return;
    selected.push({serviceId:check.dataset.serviceId,passengerIndex:Number(check.parentElement.querySelector('.flight-extra-pax')?.value||0),quantity:Number(check.parentElement.querySelector('.flight-extra-qty')?.value||1),...(service.segmentKey?{segmentKey:service.segmentKey}:{})});
   });
   finish(selected);
  };
 });
}
async function startNextFlightPayment(item,passengerData){
 const response=await fetch('/api/flights/prebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId:item.offerId,sessionId:item.sessionId,contact:passengerData.contact,passengers:passengerData.passengers,baggage:item.baggage??null,segmentFares:item.segmentFares??[],fare:item.fare??null})});
 const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Prebook tiket gagal.');
 let payment={...data};
 const selected=await showFlightExtras(data,passengerData);
 if(selected.length){
  const attach=await fetch('/api/flights/services',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderToken:data.orderToken,selectedServices:selected})});
  const updated=await attach.json();if(!attach.ok||!updated.success)throw new Error(updated.message||'Gagal menerapkan layanan tambahan.');
  payment={...payment,...updated};
 }
 let modal=document.getElementById('flightPaymentModal');if(modal)modal.remove();
 modal=document.createElement('div');modal.id='flightPaymentModal';modal.className='fixed inset-0 z-[180] flex items-center justify-center overflow-y-auto bg-black/85 p-3';
 modal.innerHTML='<div class="w-full max-w-xl rounded-2xl border border-slate-600 bg-[#101827] p-5"><p class="text-[10px] font-bold uppercase tracking-widest text-sky-300">Pembayaran aman · '+(item.direction==='roundtrip'?'Tiket pergi-pulang':item.direction==='back'?'Tiket pulang':'Tiket pergi')+'</p><h3 class="mt-1 text-lg font-extrabold text-white">Selesaikan pembayaran tiket</h3><div class="my-4 rounded-xl border border-slate-700 bg-[#0b1424] p-3"><div class="flex justify-between gap-3 text-xs"><span class="text-slate-400">Total final Nuitee'+(selected.length?' · termasuk layanan tambahan':'')+'</span><strong class="text-lg text-sky-200">'+money(payment.amount,payment.currency)+'</strong></div></div><div id="flightPaymentElement" class="min-h-[180px] rounded-xl bg-white p-3 text-slate-900"></div><p class="mt-3 text-center text-[10px] text-slate-400">Pembayaran melalui Payment SDK resmi Nuitee.</p></div>';
 document.body.appendChild(modal);$('flightPaymentElement').innerHTML='<p class="py-10 text-center text-sm text-slate-500">Menyiapkan pembayaran aman...</p>';
 await loadFlightPaymentSdk();$('flightPaymentElement').innerHTML='';
 const paymentReturnUrl=new URL(data.returnUrl,location.origin);paymentReturnUrl.searchParams.set('tid',payment.transactionId);\n new window.LiteAPIPayment({publicKey:payment.publicKey,secretKey:payment.secretKey,returnUrl:paymentReturnUrl.toString(),targetElement:'#flightPaymentElement',appearance:{theme:'flat'},options:{business:{name:'TwidyShop Flight'}}}).handlePayment();
}
async function handleFlightPaymentReturn(){
 const params=new URLSearchParams(location.search);if(params.get('flight_payment')!=='success')return;
 const token=params.get('ref')||'',transactionId=params.get('tid')||'',prebookId=params.get('pid')||'';history.replaceState({},'',location.pathname);
 const page=document.createElement('main');page.style.cssText='position:fixed;inset:0;z-index:260;overflow-y:auto;background:#080d18;color:white;padding:24px;display:flex;align-items:center;justify-content:center;text-align:center';page.innerHTML='<div><i class="fas fa-circle-notch fa-spin text-4xl text-sky-300"></i><h1 class="mt-4 text-xl font-black">Memverifikasi pembayaran tiket...</h1><p class="mt-2 text-sm text-slate-400">Mohon tunggu.</p></div>';document.body.appendChild(page);
 try{
  const response=await fetch('/api/flights/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderToken:token,transactionId,prebookId})}),data=await response.json();if(!response.ok&&!data.order)throw new Error(data.message||'Konfirmasi booking belum berhasil.');
  const done=JSON.parse(sessionStorage.getItem('twidyFlightDone')||'[]');done.push(data.order||{});sessionStorage.setItem('twidyFlightDone',JSON.stringify(done));
  const queue=JSON.parse(sessionStorage.getItem('twidyFlightQueue')||'[]');queue.shift();sessionStorage.setItem('twidyFlightQueue',JSON.stringify(queue));
  if(queue.length){const passengers=JSON.parse(sessionStorage.getItem('twidyFlightPassengers')||'{}');page.innerHTML='<div><i class="fas fa-check-circle text-4xl text-emerald-300"></i><h1 class="mt-4 text-xl font-black">Pembayaran tiket '+done.length+' diterima</h1><p class="mt-2 text-sm text-slate-400">Menyiapkan pembayaran tiket berikutnya.</p></div>';await startNextFlightPayment(queue[0],passengers);page.remove();return;}
  for(let attempt=0;attempt<2;attempt++){let pending=false;for(let i=0;i<done.length;i++){const o=done[i],tickets=Array.isArray(o.bookings)&&o.bookings.length?o.bookings:(o.bookingId?[{bookingId:o.bookingId,status:o.status,bookingRef:o.bookingRef,airlineLocators:o.airlineLocators,ticketData:o.ticketData}]:[]);if(o.orderToken&&tickets.some(ticket=>ticket.bookingId&&['PENDING_CONFIRMATION','CREATED','BOOKING_CHECK_REQUIRED','PENDING'].includes(String(ticket.status||o.status||'').toUpperCase()))){pending=true;try{const check=await fetch('/api/flights/order/'+encodeURIComponent(o.orderToken));if(check.ok){const latest=await check.json();if(latest.order)done[i]=latest.order;}}catch(_){}}}if(!pending||done.every(o=>o.status==='CONFIRMED'||o.status==='CANCELLED'||o.status==='CANCELLED_WITH_CHARGES'))break;await new Promise(resolve=>setTimeout(resolve,5000));}
  const renderFlightDone=()=>{
   const rows=done.flatMap((o,orderIndex)=>{
    const tickets=Array.isArray(o.bookings)&&o.bookings.length?o.bookings:(o.bookingId?[{bookingId:o.bookingId,bookingRef:o.bookingRef,status:o.status,airlineLocators:o.airlineLocators}]:[]);
    return tickets.map((ticket,i)=>{
     const status=String(ticket.status||o.status||'').toUpperCase();
     const label=status==='CONFIRMED'?'TIKET TERKONFIRMASI':status==='PENDING_CONFIRMATION'||status==='CREATED'||status==='PENDING'?'MENUNGGU KONFIRMASI MASKAPAI':status==='BOOKING_CHECK_REQUIRED'?'PERLU PENGECEKAN NUITEE':status||'DIPROSES';
     const direction=tickets.length===1?'Pemesanan':ticket.leg==='go'||i===0?'Pergi':ticket.leg==='back'||i===1?'Pulang':'Tiket '+(i+1);
     const ticketData=ticket.ticketData||o.ticketData||null;
      const issuedAt=ticketData?.ticketedAt||ticketData?.ticketed_at||ticketData?.issuedAt||null;
      const confirmationId=ticketData?.confirmationId||ticketData?.confirmation_id||ticketData?.ticketNumber||null;
      const canRefresh=!!o.orderToken&&(!['CONFIRMED','CANCELLED','CANCELLED_WITH_CHARGES','FAILED'].includes(status)||(status==='CONFIRMED'&&!ticketData));
     return '<div class="mt-3 rounded-xl border border-slate-700 bg-[#111c2d] p-4 text-left"><p class="text-xs font-bold text-sky-200">'+direction+' · '+esc(label)+'</p><p class="mt-1 text-xs text-slate-300">Order ID TwidyShop: '+esc(o.orderId||'-')+'</p><p class="mt-1 text-xs text-slate-300">Booking ID Nuitee: '+esc(ticket.bookingId||'-')+'</p><p class="mt-1 text-xs text-slate-300">Booking reference: '+esc(ticket.bookingRef||'-')+'</p>'+((ticket.airlineLocators||[]).map(x=>'<p class="mt-1 text-xs text-emerald-200">PNR maskapai: '+esc(x.airlinePnr||'-')+'</p>').join(''))+(confirmationId?'<p class="mt-2 text-xs text-emerald-200">ID penerbitan tiket: '+esc(confirmationId)+'</p>':'')+(issuedAt?'<p class="mt-1 text-xs text-slate-300">Waktu penerbitan: '+esc(new Date(issuedAt).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'}))+'</p>':'')+'<p class="mt-2 text-[10px] text-slate-400">'+esc(status==='CONFIRMED'?'Tiket telah dikonfirmasi maskapai.':status==='PENDING_CONFIRMATION'||status==='CREATED'||status==='PENDING'?'Tiket masih menunggu konfirmasi maskapai.':'Status terakhir dari Nuitee.')+'</p>'+(canRefresh?'<button type="button" data-refresh-flight="'+esc(o.orderToken)+'" data-order-index="'+orderIndex+'" class="mt-3 rounded-lg border border-sky-400/60 px-4 py-2 text-xs font-bold text-sky-200">Perbarui status</button>':'')+'</div>';
    });
   }).join('');
   page.innerHTML='<div class="mx-auto max-w-xl"><i class="fas fa-circle-check text-5xl text-emerald-300"></i><h1 class="mt-5 text-2xl font-black">Pembayaran telah diproses</h1><p class="mt-2 text-sm text-slate-400">Status pemesanan terbaru dari Nuitee:</p>'+rows+'<button onclick="location.href=location.pathname" class="mt-6 w-full rounded-xl bg-sky-300 px-5 py-3 text-sm font-extrabold text-slate-950">Kembali ke TwidyShop</button></div>';
   page.querySelectorAll('[data-refresh-flight]').forEach(button=>button.addEventListener('click',async()=>{
    const orderIndex=Number(button.dataset.orderIndex),orderToken=button.dataset.refreshFlight;
    button.disabled=true;button.textContent='Memeriksa status...';
    try{
     const check=await fetch('/api/flights/order/'+encodeURIComponent(orderToken),{cache:'no-store'});
     const latest=await check.json();
     if(!check.ok||!latest.order)throw new Error(latest.message||'Status terbaru belum dapat diambil.');
     done[orderIndex]=latest.order;renderFlightDone();
    }catch(error){button.disabled=false;button.textContent='Coba perbarui lagi';showMessage(error.message||'Gagal memperbarui status.',true);}
   }));
  };
  renderFlightDone();
 }catch(error){page.innerHTML='<div><i class="fas fa-circle-exclamation text-4xl text-amber-300"></i><h1 class="mt-4 text-xl font-black">Booking sedang diverifikasi</h1><p class="mt-2 text-sm text-slate-400">'+esc(error.message||'Status booking belum dapat dipastikan.')+'</p><button onclick="location.href=location.pathname" class="mt-6 rounded-xl bg-sky-300 px-5 py-3 text-sm font-bold text-slate-950">Kembali</button></div>';}
}
$('flightRoundTripSteps')?.addEventListener('click',e=>{const button=e.target.closest('button[data-flight-step]');if(!button||button.disabled)return;const step=button.dataset.flightStep;if(step==='summary'){$('flightFareSummary')?.scrollIntoView({behavior:'smooth',block:'center'});return;}if(step==='back'&&!selectedLegOffers.go)return;const cached=legResults[step];if(!cached){if(step==='back')loadFlightLeg('back');return;}roundTripStep=step;results=cached;flightSessionId=legSessionIds[step]||'';const chosen=selectedLegOffers[step];selectedFares=chosen?{[fareKey(chosen.journey)]:String(chosen.offer.offerId)}:{};activeStop='all';activeTime='all';activeAirlines.clear();maxFlightPrice=Infinity;$('flightResultsSection').classList.remove('hidden');$('flightResultsTitle').textContent=step==='back'?'Pilih penerbangan pulang':'Pilih penerbangan pergi';$('flightResultsMeta').textContent=(step==='back'?context.destination+' → '+context.origin+' · '+dateText(context.ret):context.origin+' → '+context.destination+' · '+dateText(context.depart))+' · '+paxTotal()+' penumpang';renderFlightResults();$('flightResultsSection').scrollIntoView({behavior:'smooth',block:'start'});});
$('flightFareSummary')?.addEventListener('click',async e=>{
 if(e.target.closest('#flightContinueReturn')){if(!selectedLegOffers.go)return;await loadFlightLeg('back');$('flightResultsSection').scrollIntoView({behavior:'smooth',block:'start'});return;}
 if(e.target.closest('#flightVerifySelected')){
  const button=e.target.closest('#flightVerifySelected'),legsToVerify=[context?.trip==='roundtrip'?selectedLegOffers.back:selectedLegOffers.go].filter(Boolean);
  if(context?.trip==='roundtrip'&&(!selectedLegOffers.go||!selectedLegOffers.back)){showMessage('Pilih penerbangan pergi dan pulang terlebih dahulu.',false);return;}
  if(legsToVerify.length!==1)return;
  button.disabled=true;button.textContent='Memverifikasi harga & bagasi...';
  try{
   for(const leg of [...new Map(legsToVerify.map(x=>[String(x.offer.offerId),x])).values()]){
    if(verifiedOffers[leg.offer.offerId])continue;
    const response=await fetch('/api/flights/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId:leg.offer.offerId,sessionId:leg.sessionId||''})});
    const payload=await response.json();if(!response.ok||!payload.success)throw new Error(payload.message||'Verifikasi tiket gagal.');
    const j=payload.journey||{},price=Number(j.pricing?.display?.total??j.pricing?.total??0),currency=String(j.pricing?.display?.currency||'IDR');
    if(!(price>0))throw new Error('Harga final dari Nuitee tidak valid. Silakan cari ulang.');
    verifiedOffers[leg.offer.offerId]={price,currency,baggage:j.baggage||null,journey:j,changes:payload.changes||null};
   }
   renderFlightResults();
   $('flightFareSummary')?.scrollIntoView({behavior:'smooth',block:'center'});
  }catch(error){button.disabled=false;button.textContent='Coba verifikasi lagi';showMessage(error.message||'Verifikasi harga gagal.',true);}
  return;
 }
 if(e.target.closest('#flightBookingDetails')){showFlightPassengerForm();return;}
});
$('flightResultsGrid')?.addEventListener('click',async e=>{
 const select=e.target.closest('button[data-select-flight]');if(select){selectFlightByKey(select.dataset.selectFlight,select.dataset.offerId);return;}
 const card=e.target.closest('article[data-flight-card-key]');if(card&&!e.target.closest('button,summary,a,input,select,textarea,label')){const journey=results.find(x=>fareKey(x)===card.dataset.flightCardKey);selectFlightByKey(card.dataset.flightCardKey,journey?.offers?.[0]?.offerId);return;}
 const verify=e.target.closest('button[data-verify-offer]');
 if(verify){
  const offerId=verify.dataset.verifyOffer;if(!offerId)return;
  const original=verify.textContent;verify.disabled=true;verify.textContent='Memverifikasi...';
  try{
   const response=await fetch('/api/flights/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId,sessionId:flightSessionId})});
   const payload=await response.json();if(!response.ok||!payload.success)throw new Error(payload.message||'Verifikasi tiket gagal.');
   const j=payload.journey||{},price=Number(j.pricing?.display?.total??j.pricing?.total??0),currency=String(j.pricing?.display?.currency||'IDR');
   verifiedOffers[offerId]={price,currency,baggage:j.baggage||null,journey:j,changes:payload.changes||null};renderFlightResults();
  }catch(err){verify.disabled=false;verify.textContent=original;showMessage(err.message||'Tidak dapat memverifikasi tiket. Silakan cari ulang.',true);}
  return;
 }
 const button=e.target.closest('button[data-fare-key]');if(!button)return;
 selectFlightByKey(button.dataset.fareKey,button.dataset.offerId);
});

$('flightSwapAirports')?.addEventListener('click',()=>{const a=$('flightOrigin'),b=$('flightDestination'),v=a.value;a.value=b.value;b.value=v;$('flightOriginSuggestions').classList.add('hidden');$('flightDestinationSuggestions').classList.add('hidden');});

setupAirportAutocomplete('flightOrigin','flightOriginSuggestions');setupAirportAutocomplete('flightDestination','flightDestinationSuggestions');$('flightSearchForm')?.addEventListener('submit',searchFlights);['flightDepartDate','flightReturnDate'].forEach(id=>{const input=$(id);input?.addEventListener('change',initializeFlightDates);input?.addEventListener('focus',initializeFlightDates);input?.addEventListener('blur',initializeFlightDates);});initializeFlightDates();
if(new URLSearchParams(location.search).get('flight_payment')==='success')handleFlightPaymentReturn();
})();