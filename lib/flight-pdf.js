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

module.exports = { createFlightTicketPdf };
