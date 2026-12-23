(() => {
  const $ = (id) => document.getElementById(id);
  const money = (n) => 'Rp ' + Math.round(Number(n || 0)).toLocaleString('id-ID');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let productPage = 1, txPage = 1, txRows = [], txFiltered = [];

  function enhanceLayout() {
    const dash = $('adminDashboardBox');
    if (!dash || $('sellerCenterNav')) return;
    const nodes = Array.from(dash.children);
    if (nodes.length < 5) return;
    const header = nodes[0], productNodes = nodes.slice(1, 4), reportNode = nodes[4];
    const nav = document.createElement('div');
    nav.id = 'sellerCenterNav';
    nav.className = 'sticky top-2 z-30 grid grid-cols-2 gap-2 rounded-xl border border-borderDim bg-bgCard/95 p-2 backdrop-blur';
    nav.innerHTML = '<button type="button" data-tab="products" class="rounded-lg bg-blue-600 px-3 py-3 text-xs font-bold text-white"><i class="fas fa-box mr-1"></i> Produk Digital</button><button type="button" data-tab="reports" class="rounded-lg bg-bgInput px-3 py-3 text-xs font-bold text-textMuted"><i class="fas fa-chart-line mr-1"></i> Transaksi & Laporan</button>';
    const productSection = document.createElement('section');
    productSection.id = 'sellerProductsView';
    productSection.className = 'space-y-4';
    productNodes.forEach(n => productSection.appendChild(n));
    const reportSection = document.createElement('section');
    reportSection.id = 'sellerReportsView';
    reportSection.className = 'space-y-4 hidden';
    reportSection.appendChild(reportNode);
    header.insertAdjacentElement('afterend', nav);
    nav.insertAdjacentElement('afterend', productSection);
    productSection.insertAdjacentElement('afterend', reportSection);
    nav.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      const reports = btn.dataset.tab === 'reports';
      productSection.classList.toggle('hidden', reports);
      reportSection.classList.toggle('hidden', !reports);
      nav.querySelectorAll('button').forEach(b => {
        b.className = b === btn ? 'rounded-lg bg-blue-600 px-3 py-3 text-xs font-bold text-white' : 'rounded-lg bg-bgInput px-3 py-3 text-xs font-bold text-textMuted';
      });
      if (reports) loadAdminTransactions();
      window.scrollTo({ top: dash.offsetTop - 12, behavior: 'smooth' });
    }));
    header.className = 'flex flex-col gap-3 border-b border-borderDim pb-4 sm:flex-row sm:items-center sm:justify-between';
    const title = header.querySelector('h2');
    if (title) title.innerHTML = '<i class="fas fa-store text-blue-400"></i> TWIDYSHOP SELLER CENTER';
    const actions = header.querySelector('div');
    if (actions) actions.classList.add('flex-wrap');
    const add = productNodes[0], bulk = productNodes[1];
    if (add && !add.querySelector('details')) {
      const details = document.createElement('details');
      details.className = 'bg-bgInput rounded-xl border border-borderDim';
      const summary = document.createElement('summary');
      summary.className = 'cursor-pointer list-none p-4 text-sm font-bold text-white';
      summary.innerHTML = '<i class="fas fa-plus-circle text-blue-400 mr-2"></i> Tambah Produk Digital Satuan <span class="float-right">＋</span>';
      details.append(summary);
      const inner = document.createElement('div'); inner.className = 'p-4 pt-0';
      while (add.firstChild) inner.appendChild(add.firstChild);
      details.appendChild(inner); add.replaceWith(details);
    }
    if (bulk && !bulk.querySelector('details')) {
      const details = document.createElement('details');
      details.className = 'bg-bgInput rounded-xl border border-borderDim';
      const summary = document.createElement('summary');
      summary.className = 'cursor-pointer list-none p-4 text-sm font-bold text-white';
      summary.innerHTML = '<i class="fas fa-file-excel text-emerald-400 mr-2"></i> Upload Massal Produk <span class="float-right">＋</span>';
      details.append(summary);
      const inner = document.createElement('div'); inner.className = 'p-4 pt-0';
      while (bulk.firstChild) inner.appendChild(bulk.firstChild);
      details.appendChild(inner); bulk.replaceWith(details);
    }
    const reportTitle = reportNode.querySelector('h3');
    if (reportTitle) reportTitle.innerHTML = '<i class="fas fa-chart-line text-blue-400"></i> Laporan & Analitik Transaksi';
    const dateRow = reportNode.querySelector('.flex.flex-col.sm\\:flex-row.gap-3');
    if (dateRow) {
      const filters = document.createElement('div');
      filters.className = 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 mb-3';
      filters.innerHTML = '<input id="adminTxSearch" type="search" placeholder="Cari Order ID, produk, tujuan..." class="w-full bg-bgCard p-2.5 rounded-lg border border-borderDim text-xs text-white"><select id="adminTxStatus" class="w-full bg-bgCard p-2.5 rounded-lg border border-borderDim text-xs text-white"><option value="">Semua status</option><option value="SUKSES">Berhasil</option><option value="DIPROSES">Diproses</option><option value="GAGAL">Gagal</option><option value="UNPAID">Belum dibayar</option></select><select id="adminTxKind" class="w-full bg-bgCard p-2.5 rounded-lg border border-borderDim text-xs text-white"><option value="">Semua jenis</option><option value="digital">Produk digital</option><option value="digiflazz">Top up / PPOB</option></select><button id="adminTxReset" class="rounded-lg bg-slate-700 px-3 py-2 text-xs text-white">Reset filter</button>';
      dateRow.insertAdjacentElement('beforebegin', filters);
      $('adminTxSearch').addEventListener('input', () => { txPage = 1; renderAdminTransactions(); });
      $('adminTxStatus').addEventListener('change', () => { txPage = 1; renderAdminTransactions(); });
      $('adminTxKind').addEventListener('change', () => { txPage = 1; renderAdminTransactions(); });
      $('adminTxReset').addEventListener('click', () => {
        ['adminTxSearch','adminTxStatus','adminTxKind','filterStart','filterEnd'].forEach(id => { if ($(id)) $(id).value = ''; });
        loadAdminTransactions();
      });
    }
    const summary = document.createElement('div');
    summary.id = 'adminTxSummary';
    summary.className = 'grid grid-cols-2 xl:grid-cols-4 gap-2 mb-3';
    summary.innerHTML = '<div class="rounded-xl border border-borderDim bg-bgCard p-3"><div class="text-[10px] text-textMuted">Omzet selesai</div><b id="txSales" class="mt-1 block text-lg text-white">Rp 0</b></div><div class="rounded-xl border border-borderDim bg-bgCard p-3"><div class="text-[10px] text-textMuted">Modal diketahui</div><b id="txCost" class="mt-1 block text-lg text-white">Rp 0</b></div><div class="rounded-xl border border-borderDim bg-bgCard p-3"><div class="text-[10px] text-textMuted">Margin kotor diketahui</div><b id="txProfit" class="mt-1 block text-lg text-emerald-400">Rp 0</b></div><div class="rounded-xl border border-borderDim bg-bgCard p-3"><div class="text-[10px] text-textMuted">Jumlah transaksi</div><b id="txCount" class="mt-1 block text-lg text-white">0</b></div>';
    if (dateRow) {
      dateRow.insertAdjacentElement('afterend', summary);
    } else {
      const reportHeading = reportNode.querySelector('h3');
      const headingBlock = reportHeading?.parentElement;
      if (headingBlock) headingBlock.insertAdjacentElement('afterend', summary);
      else reportNode.prepend(summary);
    }
    const tableWrap = reportNode.querySelector('.overflow-x-auto');
    if (tableWrap) {
      tableWrap.classList.add('hidden','md:block');
      const mobile = document.createElement('div'); mobile.id = 'adminTxMobile'; mobile.className = 'md:hidden space-y-2';
      tableWrap.insertAdjacentElement('afterend', mobile);
    }
    const table = reportNode.querySelector('table');
    if (table) {
      const head = table.querySelector('thead tr');
      if (head && head.children.length === 6) {
        ['Modal','Margin'].forEach(label => { const th=document.createElement('th'); th.className='p-2.5 text-right'; th.textContent=label; head.insertBefore(th,head.lastElementChild); });
        const action=document.createElement('th'); action.className='p-2.5'; action.textContent='Aksi'; head.appendChild(action);
      }
    }
    const pager = document.createElement('div');
    pager.id = 'adminTxPager'; pager.className = 'flex items-center justify-between gap-2 pt-3';
    reportNode.appendChild(pager);
    const count = document.createElement('span'); count.id='adminTxCount'; count.className='text-[11px] text-textMuted';
    const size = document.createElement('select'); size.id='adminTxSize'; size.className='rounded bg-bgCard border border-borderDim p-1 text-xs text-white';
    size.innerHTML='<option>10</option><option>20</option><option>50</option><option>100</option>';
    size.addEventListener('change',()=>{txPage=1;renderAdminTransactions();});
    pager.append(count,size);
  }

  function addCostInputs() {
    if ($('newPrice') && !$('newCostPrice')) {
      const wrap=document.createElement('div'); wrap.innerHTML='<label class="block text-xs text-textMuted mb-1">HPP / Modal (Rp) · opsional</label><input id="newCostPrice" type="number" min="0" placeholder="Kosong jika belum diketahui" class="w-full bg-bgCard p-2.5 rounded-lg border border-borderDim text-xs text-white">';
      $('newPrice').parentElement.insertAdjacentElement('afterend',wrap);
    }
    if ($('editProdPrice') && !$('editProdCostPrice')) {
      const wrap=document.createElement('div'); wrap.innerHTML='<label class="block text-xs text-textMuted mb-1">HPP / Modal (Rp) · opsional</label><input id="editProdCostPrice" type="number" min="0" placeholder="Kosong jika belum diketahui" class="w-full bg-bgInput p-2.5 rounded-lg border border-borderDim text-xs text-white">';
      $('editProdPrice').parentElement.insertAdjacentElement('afterend',wrap);
    }
  }

  const originalAdminProductList = window.renderAdminProductList;
  window.renderAdminProductList = function() {
    const box=$('adminProductList'); if(!box)return;
    const q=($('adminProductSearch')?.value||'').trim().toLowerCase(), cat=$('adminProductCategoryFilter')?.value||'';
    const filtered=allDigitalProducts.filter(p=>(!q||[p.name,p.description,p.downloadUrl,p.category].join(' ').toLowerCase().includes(q))&&(!cat||p.category===cat));
    const size=Number($('adminProductPageSize')?.value||12), pages=Math.max(1,Math.ceil(filtered.length/size));
    productPage=Math.min(productPage,pages); const start=(productPage-1)*size, rows=filtered.slice(start,start+size);
    $('adminProductResultCount').textContent=filtered.length?'Menampilkan '+(start+1)+'–'+Math.min(start+size,filtered.length)+' dari '+filtered.length+' produk':'0 produk ditemukan';
    box.innerHTML=rows.length?rows.map(p=>{
      const cost=p.costPrice!==null&&p.costPrice!==undefined&&p.costPrice!==''&&Number.isSafeInteger(Number(p.costPrice))&&Number(p.costPrice)>=0;
      return '<div class="flex items-center gap-3 rounded-xl border border-borderDim bg-bgInput p-3 text-xs"><input type="checkbox" class="digital-product-check accent-blue-500" value="'+esc(p.id)+'"><img src="'+esc(p.image||'')+'" class="h-11 w-11 rounded-lg object-cover" onerror="this.style.display=\'none\'"><div class="min-w-0 flex-1"><b class="block text-white">'+esc(p.name)+'</b><span class="text-[10px] uppercase text-blue-400">'+esc(p.category)+'</span><div class="mt-1 flex flex-wrap gap-3"><span class="text-blue-300">Jual '+money(p.price)+'</span><span class="'+(cost?'text-textMuted':'text-amber-400')+'">'+(cost?'HPP '+money(p.costPrice):'HPP belum diisi')+'</span></div></div><button onclick="openEditDigitalModal(\''+esc(p.id)+'\')" class="rounded-lg bg-blue-600/20 px-3 py-2 text-blue-300"><i class="fas fa-edit"></i></button><button onclick="deleteDigitalProduct(\''+esc(p.id)+'\')" class="rounded-lg bg-red-600/20 px-3 py-2 text-red-300"><i class="fas fa-trash"></i></button></div>';
    }).join(''):'<div class="py-6 text-center text-xs text-textMuted">Tidak ada produk ditemukan.</div>';
    let nav=$('adminProductPager'); if(!nav){nav=document.createElement('div');nav.id='adminProductPager';box.insertAdjacentElement('afterend',nav);}
    nav.className='flex items-center justify-between gap-2 pt-3 text-xs text-textMuted';
    nav.innerHTML='<span>Halaman '+productPage+' / '+pages+'</span><div class="flex gap-2"><button id="prodPrev" class="rounded-lg border border-borderDim bg-bgInput px-3 py-2 disabled:opacity-40">Sebelumnya</button><button id="prodNext" class="rounded-lg border border-borderDim bg-bgInput px-3 py-2 disabled:opacity-40">Berikutnya</button></div>';
    $('prodPrev').disabled=productPage<=1; $('prodNext').disabled=productPage>=pages;
    $('prodPrev').onclick=()=>{productPage--;renderAdminProductList();}; $('prodNext').onclick=()=>{productPage++;renderAdminProductList();};
    if(!$('adminProductPageSize')) {
      const label=document.createElement('label'); label.id='adminProductSizeLabel';label.className='mt-2 block text-right text-[11px] text-textMuted';label.innerHTML='Per halaman <select id="adminProductPageSize" class="rounded border border-borderDim bg-bgInput p-1 text-white"><option>12</option><option>24</option><option>48</option><option>96</option></select>';
      nav.insertAdjacentElement('afterend',label); $('adminProductPageSize').addEventListener('change',()=>{productPage=1;renderAdminProductList();});
    }
  };

  window.addNewDigitalProduct = async function() {
    const category=$('newCat').value, name=$('newName').value.trim(), price=Number($('newPrice').value), downloadUrl=$('newUrl').value.trim(), image=$('newImage').value.trim(), description=$('newDesc').value.trim(), rawCost=$('newCostPrice')?.value.trim()||'';
    if(!name||!Number.isSafeInteger(price)||price<=0||!downloadUrl)return alert('Nama, harga jual, dan link download wajib diisi.');
    if(rawCost!==''&&(!Number.isSafeInteger(Number(rawCost))||Number(rawCost)<0))return alert('HPP harus berupa angka nol atau lebih.');
    const res=await fetch('/api/admin/products',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(sessionStorage.getItem('twidyAdminToken')||'')},body:JSON.stringify({category,name,price,costPrice:rawCost===''?null:Number(rawCost),downloadUrl,image,description})});
    const data=await res.json(); if(!res.ok||!data.success)return alert(data.message||'Gagal menyimpan produk.');
    alert(data.message); ['newName','newPrice','newCostPrice','newUrl','newImage','newDesc'].forEach(id=>{if($(id))$(id).value='';});
    fetchDigitalProducts().then(loadAdminProducts);
  };
  window.openEditDigitalModal = function(id) {
    const p=allDigitalProducts.find(x=>String(x.id)===String(id));if(!p)return;
    $('editProdId').value=p.id;$('editProdCat').value=p.category;$('editProdName').value=p.name;$('editProdPrice').value=p.price;$('editProdCostPrice').value=p.costPrice??'';$('editProdImage').value=p.image||'';$('editProdUrl').value=p.downloadUrl||'';$('editProdDesc').value=p.description||'';
    $('editDigitalModal').classList.remove('hidden');
  };
  window.updateDigitalProduct = async function() {
    const id=$('editProdId').value,category=$('editProdCat').value,name=$('editProdName').value.trim(),price=Number($('editProdPrice').value),rawCost=$('editProdCostPrice')?.value.trim()||'',downloadUrl=$('editProdUrl').value.trim(),image=$('editProdImage').value.trim(),description=$('editProdDesc').value.trim();
    if(!name||!Number.isSafeInteger(price)||price<=0||!downloadUrl)return alert('Nama, harga jual, dan link download wajib diisi.');
    if(rawCost!==''&&(!Number.isSafeInteger(Number(rawCost))||Number(rawCost)<0))return alert('HPP harus berupa angka nol atau lebih.');
    const res=await fetch('/api/admin/products/'+encodeURIComponent(id),{method:'PUT',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(sessionStorage.getItem('twidyAdminToken')||'')},body:JSON.stringify({category,name,price,costPrice:rawCost===''?null:Number(rawCost),downloadUrl,image,description})});
    const data=await res.json();if(!res.ok||!data.success)return alert(data.message||'Gagal memperbarui produk.');
    $('editDigitalModal').classList.add('hidden');await fetchDigitalProducts();await loadAdminProducts();
  };

  window.loadAdminTransactions = async function() {
    const token=sessionStorage.getItem('twidyAdminToken')||'';
    try {
      const res=await fetch('/api/transactions',{headers:{'Authorization':'Bearer '+token}}), data=await res.json();
      if(!res.ok||!Array.isArray(data))throw new Error('Sesi admin tidak valid.');
      const start=$('filterStart')?.value||'',end=$('filterEnd')?.value||'';
      txRows=data.filter(t=>(!start||new Date(t.created_at)>=new Date(start+'T00:00:00'))&&(!end||new Date(t.created_at)<=new Date(end+'T23:59:59')));
      adminTxData=txRows; txPage=1;renderAdminTransactions();
    } catch(e){const body=$('adminTxBody');if(body)body.innerHTML='<tr><td colspan="9" class="p-4 text-center text-red-400">'+esc(e.message)+'</td></tr>';}
  };
  window.renderAdminTransactions = function() {
    const q=($('adminTxSearch')?.value||'').trim().toLowerCase(),status=$('adminTxStatus')?.value||'',kind=$('adminTxKind')?.value||'';
    txFiltered=txRows.filter(t=>(!q||[t.order_id,t.product_name,t.target_id,t.sn].join(' ').toLowerCase().includes(q))&&(!status||String(t.status).toUpperCase()===status)&&(!kind||(kind==='digital'?!!t.is_digital:!t.is_digital)));
    const done=txFiltered.filter(t=>['SUKSES','DIPROSES'].includes(String(t.status).toUpperCase()));
    const known=done.filter(t=>t.cost_price!==null&&t.cost_price!==undefined&&t.cost_price!==''&&Number.isSafeInteger(Number(t.cost_price))&&Number(t.cost_price)>=0);
    const sum=(arr,fn)=>arr.reduce((n,t)=>n+fn(t),0);
    const salesEl=$('txSales'), costEl=$('txCost'), profitEl=$('txProfit'), countEl=$('txCount');
    if (salesEl) salesEl.textContent=money(sum(done,t=>Number(t.amount||0)));
    if (costEl) costEl.textContent=money(sum(known,t=>Number(t.cost_price)))+(known.length<done.length?' *':'');
    if (profitEl) profitEl.textContent=money(sum(known,t=>Number(t.amount||0)-Number(t.cost_price)))+(known.length<done.length?' *':'');
    if (countEl) countEl.textContent=txFiltered.length.toLocaleString('id-ID');
    const size=Number($('adminTxSize')?.value||10),pages=Math.max(1,Math.ceil(txFiltered.length/size));txPage=Math.min(txPage,pages);
    const start=(txPage-1)*size,rows=txFiltered.slice(start,start+size);
    const txCountLabel=$('adminTxCount'); if(txCountLabel) txCountLabel.textContent=txFiltered.length?'Menampilkan '+(start+1)+'–'+Math.min(start+size,txFiltered.length)+' dari '+txFiltered.length:'0 transaksi';
    const statusColor=s=>s==='SUKSES'?'text-emerald-400':s==='GAGAL'?'text-red-400':'text-amber-400';
    const txBody=$('adminTxBody'); if(txBody) txBody.innerHTML=rows.length?rows.map((t,i)=>{
      const has=t.cost_price!==null&&t.cost_price!==undefined&&t.cost_price!==''&&Number.isSafeInteger(Number(t.cost_price))&&Number(t.cost_price)>=0,margin=has?Number(t.amount||0)-Number(t.cost_price):null;
      return '<tr class="border-b border-borderDim"><td class="p-2 whitespace-nowrap">'+new Date(t.created_at).toLocaleString('id-ID')+'</td><td class="p-2 font-mono text-[10px]">'+esc(t.order_id)+'</td><td class="p-2 font-bold text-white">'+esc(t.product_name)+'</td><td class="p-2">'+esc(t.target_id)+'</td><td class="p-2 text-right text-blue-300">'+money(t.amount)+'</td><td class="p-2 text-right">'+(has?money(t.cost_price):'—')+'</td><td class="p-2 text-right '+(margin===null?'text-textMuted':margin>=0?'text-emerald-400':'text-red-400')+'">'+(margin===null?'Belum diketahui':money(margin))+'</td><td class="p-2 text-center font-bold '+statusColor(t.status)+'">'+esc(t.status)+'</td><td class="p-2"><button onclick="printAdminReceipt('+(start+i)+')" class="rounded-lg bg-blue-600/20 px-3 py-2 text-blue-300"><i class="fas fa-print"></i></button></td></tr>';
    }).join(''):'<tr><td colspan="9" class="p-6 text-center text-textMuted">Tidak ada transaksi ditemukan.</td></tr>';
    const mobile=$('adminTxMobile');
    if(mobile)mobile.innerHTML=rows.map((t,i)=>{
      const has=t.cost_price!==null&&t.cost_price!==undefined&&t.cost_price!==''&&Number.isSafeInteger(Number(t.cost_price))&&Number(t.cost_price)>=0,margin=has?Number(t.amount||0)-Number(t.cost_price):null;
      return '<article class="rounded-xl border border-borderDim bg-[#0b101e] p-3 space-y-2"><div class="flex justify-between gap-2"><b class="text-xs text-white">'+esc(t.product_name)+'</b><b class="text-[10px] '+statusColor(t.status)+'">'+esc(t.status)+'</b></div><div class="text-[10px] text-textMuted break-all">'+esc(t.order_id)+'</div><div class="grid grid-cols-2 gap-2 text-xs"><div><small class="text-textMuted">Tanggal</small><div>'+new Date(t.created_at).toLocaleString('id-ID')+'</div></div><div><small class="text-textMuted">Tujuan</small><div class="break-all">'+esc(t.target_id)+'</div></div><div><small class="text-textMuted">Harga jual</small><div class="text-blue-300">'+money(t.amount)+'</div></div><div><small class="text-textMuted">Modal</small><div>'+(has?money(t.cost_price):'Belum diketahui')+'</div></div><div><small class="text-textMuted">Margin kotor</small><div class="font-bold text-emerald-400">'+(margin===null?'—':money(margin))+'</div></div></div><button onclick="printAdminReceipt('+(start+i)+')" class="w-full rounded-lg bg-blue-600/20 py-2.5 text-xs font-bold text-blue-300"><i class="fas fa-print mr-1"></i> Cetak struk</button></article>';
    }).join('');
    const pager=$('adminTxPager');
    if(pager) {
      pager.innerHTML='<span class="text-[11px] text-textMuted">Halaman '+txPage+' / '+pages+'</span><div class="flex gap-2"><button id="txPrev" class="rounded-lg border border-borderDim bg-bgInput px-3 py-2 text-xs disabled:opacity-40">Sebelumnya</button><button id="txNext" class="rounded-lg border border-borderDim bg-bgInput px-3 py-2 text-xs disabled:opacity-40">Berikutnya</button></div>';
      const prev=$('txPrev'), next=$('txNext');
      if(prev){prev.disabled=txPage<=1;prev.onclick=()=>{txPage--;renderAdminTransactions();};}
      if(next){next.disabled=txPage>=pages;next.onclick=()=>{txPage++;renderAdminTransactions();};}
    }
  };
  window.printAdminReceipt = function(index) {
    const t = txFiltered[index];
    if (!t) return;
    if (typeof window.openReceiptModal !== 'function') {
      return alert('Fitur preview struk belum siap. Muat ulang halaman dan coba lagi.');
    }
    const date = t.created_at ? new Date(t.created_at) : null;
    const waktu = date && !Number.isNaN(date.getTime()) ? date.toLocaleString('id-ID') : '-';
    const harga = Math.round(Number(t.amount || 0)).toLocaleString('id-ID');
    // Gunakan modal, template gambar, tombol simpan, dan Web Share yang sama
    // dengan halaman Riwayat Transaksi pelanggan.
    window.openReceiptModal(
      esc(t.order_id || '-'),
      esc(waktu),
      esc(t.product_name || 'Produk'),
      esc(t.target_id || '-'),
      harga,
      esc(t.sn || '-')
    );
  };


  window.exportToExcel = function() {
    if (!txFiltered.length) return alert('Tidak ada transaksi untuk diekspor.');
    const quote = v => '"' + String(v ?? '').replace(/"/g,'""').replace(/\r?\n/g,' ') + '"';
    const rows=[['Tanggal','Order ID','Produk','Tujuan','Jenis','Harga jual','Modal','Margin kotor','Status','SN / Keterangan']];
    txFiltered.forEach(t=>{
      const has=t.cost_price!==null&&t.cost_price!==undefined&&t.cost_price!==''&&Number.isSafeInteger(Number(t.cost_price));
      rows.push([new Date(t.created_at).toLocaleString('id-ID'),t.order_id,t.product_name,t.target_id,t.is_digital?'Produk digital':'Top up / PPOB',t.amount,has?t.cost_price:'',has?Number(t.amount||0)-Number(t.cost_price):'',t.status,t.sn||'']);
    });
    const csv='\\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\\r\\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='Laporan_TwidyShop_'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
  };

  function bind() {
  let popularIds = [];
  async function addPopularManager() {
    const host = $('sellerProductsView');
    if (!host || $('popularProductsManager')) return;
    const panel = document.createElement('section');
    panel.id = 'popularProductsManager';
    panel.className = 'rounded-xl border border-borderDim bg-bgInput p-4 space-y-3';
    panel.innerHTML = '<div class="flex flex-wrap items-center justify-between gap-2"><div><h3 class="text-sm font-bold text-white"><i class="fas fa-fire text-orange-400 mr-1"></i> Produk Digital Populer di Homepage</h3><p class="mt-1 text-[11px] text-textMuted">Centang produk yang ingin ditampilkan di homepage. Maksimal 24 produk.</p></div><span id="popularSelectedCount" class="text-xs text-blue-300">0 dipilih</span></div><input id="popularProductSearch" type="search" placeholder="Cari produk..." class="w-full rounded-lg border border-borderDim bg-bgCard p-2.5 text-xs text-white"><div id="popularProductChoices" class="max-h-80 space-y-2 overflow-y-auto"></div><button id="savePopularProducts" type="button" class="w-full rounded-lg bg-blue-600 px-4 py-3 text-xs font-bold text-white hover:bg-blue-500">Simpan Produk Populer</button>';
    host.appendChild(panel);
    const token = sessionStorage.getItem('twidyAdminToken') || '';
    try {
      const res = await fetch('/api/admin/popular-products', {headers:{Authorization:'Bearer '+token}});
      const data = await res.json();
      if (res.ok && Array.isArray(data.productIds)) popularIds = data.productIds.map(String);
    } catch (_) {}
    renderPopularChoices();
    $('popularProductSearch').addEventListener('input', renderPopularChoices);
    $('savePopularProducts').addEventListener('click', savePopularChoices);
  }
  function renderPopularChoices() {
    const box=$('popularProductChoices'); if(!box)return;
    const q=($('popularProductSearch')?.value||'').trim().toLowerCase();
    const rows=allDigitalProducts.filter(p=>!q||[p.name,p.category,p.description].join(' ').toLowerCase().includes(q));
    $('popularSelectedCount').textContent=popularIds.length+' dipilih';
    box.innerHTML=rows.length?rows.map(p=>'<label class="flex items-center gap-3 rounded-lg border border-borderDim bg-bgCard p-2.5 text-xs"><input type="checkbox" class="popular-product-check h-4 w-4 accent-blue-500" value="'+esc(p.id)+'" '+(popularIds.includes(String(p.id))?'checked':'')+'><img src="'+esc(p.image||'')+'" class="h-10 w-10 rounded-lg object-cover" onerror="this.style.display=\'none\'"><span class="min-w-0 flex-1"><b class="block truncate text-white">'+esc(p.name)+'</b><span class="text-[10px] uppercase text-textMuted">'+esc(p.category)+'</span></span><span class="whitespace-nowrap text-blue-300">'+money(p.price)+'</span></label>').join(''):'<p class="py-5 text-center text-xs text-textMuted">Belum ada produk digital.</p>';
    box.querySelectorAll('.popular-product-check').forEach(ch=>ch.addEventListener('change',()=>{
      const id=String(ch.value);
      if(ch.checked){if(popularIds.length>=24){ch.checked=false;alert('Maksimal 24 produk populer.');return;}if(!popularIds.includes(id))popularIds.push(id);}
      else popularIds=popularIds.filter(x=>x!==id);
      $('popularSelectedCount').textContent=popularIds.length+' dipilih';
    }));
  }
  async function savePopularChoices() {
    const btn=$('savePopularProducts'); if(!btn)return;
    btn.disabled=true;btn.textContent='Menyimpan...';
    try {
      const res=await fetch('/api/admin/popular-products',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(sessionStorage.getItem('twidyAdminToken')||'')},body:JSON.stringify({productIds:popularIds})});
      const data=await res.json();if(!res.ok||!data.success)throw new Error(data.message||'Gagal menyimpan.');
      popularIds=data.productIds||popularIds;alert('Produk populer berhasil disimpan.'); 
    } catch(e){alert(e.message||'Gagal menyimpan produk populer.');}
    finally{btn.disabled=false;btn.textContent='Simpan Produk Populer';}
  }
    enhanceLayout(); addCostInputs(); addPopularManager();
    $('adminProductSearch')?.addEventListener('input',()=>{productPage=1;renderAdminProductList();});
    $('adminProductCategoryFilter')?.addEventListener('change',()=>{productPage=1;renderAdminProductList();});
    $('adminTxSearch')?.addEventListener('input',()=>{txPage=1;renderAdminTransactions();});
    $('adminTxStatus')?.addEventListener('change',()=>{txPage=1;renderAdminTransactions();});
    $('adminTxKind')?.addEventListener('change',()=>{txPage=1;renderAdminTransactions();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);else bind();
  const oldLoadAdminProducts=window.loadAdminProducts;
  if(typeof oldLoadAdminProducts==='function')window.loadAdminProducts=async function(){await oldLoadAdminProducts();renderPopularChoices();};
  const oldLogin=window.adminLogin;
  if(typeof oldLogin==='function')window.adminLogin=async function(){await oldLogin();setTimeout(()=>{enhanceLayout();addCostInputs();addPopularManager();},50);};
})();
