/* Reader (web): Android'deki yerel üst/alt çubukların, arama kutusunun, içindekiler ve hücre düzenleme
   pencerelerinin HTML karşılığı. Sayfa "PC görünümünde" (geniş) açıldığından ve kullanıcı iki parmakla
   yakınlaştırdığından bu katman görünür alanı (visualViewport) izler ve hep telefon boyunda kalır. */
(function () {
  var UI = window.ReaderUI, A = window.Android;
  var $ = function (id) { return document.getElementById(id); };
  var vv = window.visualViewport;
  var present = /present=1/.test(location.search);
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var ICON = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    more: '<circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/>',
    up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function svg(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[n] + '</svg>'; }

  /* ---------- Katman ---------- */
  var ui = document.createElement('div');
  ui.id = 'webui';
  ui.innerHTML =
    '<header class="wbar" id="wbar">' +
      '<button class="wi" id="wBack" aria-label="Geri">' + svg('back') + '</button>' +
      '<div class="wtitle" id="wTitle"></div>' +
      '<button id="wEdit" hidden>Düzenle</button>' +
      '<button class="wi" id="wFind" aria-label="Ara">' + svg('search') + '</button>' +
      '<button class="wi" id="wOutline" aria-label="İçindekiler" hidden>' + svg('list') + '</button>' +
      '<button class="wi" id="wMore" aria-label="Diğer">' + svg('more') + '</button>' +
    '</header>' +
    '<div id="editTools" hidden></div>' +
    '<div class="wsearch" id="wSearch" hidden>' +
      '<input id="wQ" type="search" placeholder="Belgede ara" autocomplete="off" enterkeyhint="search">' +
      '<span class="wcnt" id="wCnt"></span>' +
      '<button class="wi" id="wPrev" aria-label="Önceki">' + svg('up') + '</button>' +
      '<button class="wi" id="wNext" aria-label="Sonraki">' + svg('down') + '</button>' +
      '<button class="wi" id="wClose" aria-label="Kapat">' + svg('close') + '</button>' +
    '</div>' +
    '<div class="wpill" id="wPage" hidden></div>' +
    '<button class="wsave" id="wSave" hidden>Kaydet</button>' +
    '<button class="wexit" id="wExit" hidden aria-label="Sunumdan çık">' + svg('close') + '</button>' +
    '<div class="wshade" id="wShade" hidden></div>' +
    '<div class="wsheet" id="wSheet" hidden></div>' +
    '<div class="wmodal" id="wModal" hidden></div>' +
    '<div class="wtoast" id="wToast" hidden></div>';
  document.body.appendChild(ui);
  var load = $('loading'); if (load) ui.appendChild(load);
  $('wTitle').textContent = A.getName();
  document.title = A.getName() + ' · Reader';

  var barH = present ? 0 : 52;
  function place() {
    var s = vv ? vv.scale : 1;
    var w = vv ? vv.width * s : window.innerWidth, h = vv ? vv.height * s : window.innerHeight;
    ui.style.width = w + 'px'; ui.style.height = h + 'px';
    ui.style.transform = 'translate(' + (vv ? vv.offsetLeft : 0) + 'px,' + (vv ? vv.offsetTop : 0) + 'px) scale(' + (1 / s) + ')';
  }
  place();
  if (vv) { vv.addEventListener('resize', place); vv.addEventListener('scroll', place); }
  window.addEventListener('resize', place);
  // belgenin üstü çubuğun altında kalmasın (açılış ölçeğine göre)
  // (iOS sayfayı ekrana sığdırma ölçeğini yüklemeden sonra uygular; onu baştan hesapla)
  // Ekran döndürülünce ölçek değişir; boşluk yeniden hesaplanır (yakınlaştırmada değil).
  var s0 = 1, lastW = 0;
  function pad() {
    var cw = document.documentElement.clientWidth || 1;
    var land = window.matchMedia ? matchMedia('(orientation: landscape)').matches : window.innerWidth > window.innerHeight;
    var sw = screen.width && screen.height ? (land ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)) : cw;
    s0 = Math.min(vv ? vv.scale : 1, sw / cw, 1);
    var tools = $('editTools'), th = tools && !tools.hidden ? tools.offsetHeight : 0;
    var div = th && (UI.kind === 'docx' || UI.kind === 'doc') ? 1 : s0;
    document.body.style.paddingTop = Math.round((barH + th) / div) + 'px';
    lastW = window.innerWidth;
  }
  pad();
  var padT = 0;
  function repad() { clearTimeout(padT); padT = setTimeout(pad, 350); }
  window.addEventListener('orientationchange', repad);
  // klavye açılınca yalnız yükseklik değişir; o durumda dokunma
  window.addEventListener('resize', function () { if (window.innerWidth !== lastW) repad(); });
  if (present) { $('wbar').hidden = true; $('wExit').hidden = false; }

  /* ---------- Yardımcılar ---------- */
  var toastT = 0;
  function toast(msg) {
    var t = $('wToast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function closeLayers() { $('wShade').hidden = true; $('wSheet').hidden = true; $('wModal').hidden = true; }
  $('wShade').onclick = closeLayers;
  function sheet(title, items) { // items: [{t, l, sub, fn, on}]
    var el = $('wSheet');
    el.innerHTML = '<div class="wsh">' + esc(title) + '</div><div class="wlist"></div>';
    var list = el.querySelector('.wlist');
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.className = 'witem' + (it.on ? ' on' : '');
      b.style.paddingLeft = (16 + ((it.l || 1) - 1) * 16) + 'px';
      b.innerHTML = '<span>' + esc(it.t) + '</span>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '');
      b.onclick = function () { closeLayers(); if(it.direct)it.fn();else setTimeout(it.fn, 10); };
      list.appendChild(b);
    });
    $('wShade').hidden = false; el.hidden = false; el.scrollTop = 0;
  }
  function viewerUrl(extra) {
    var u = new URL(location.href);
    u.searchParams.delete('present');
    if (extra) u.searchParams.set(extra, '1');
    return u.pathname + u.search;
  }

  /* ---------- Üst çubuk ---------- */
  $('wBack').onclick = function () {
    if (ST.dirty && !confirm('Kaydedilmemiş değişiklikler var. Yine de çıkılsın mı?')) return;
    ST.dirty = false;
    location.href = './';
  };
  var ST = { editable: false, editing: false, dirty: false, present: false, outline: false };
  $('wOutline').onclick = function () {
    var list = [];
    try { list = JSON.parse(window.getOutline ? window.getOutline() : '[]'); } catch (e) { }
    if (!list.length) return toast('Bu belgede başlık bulunamadı');
    sheet('İçindekiler', list.map(function (o, i) { return { t: o.t, l: o.l, fn: function () { window.goOutline(i); } }; }));
  };
  function startEdit() {
    if (UI.kind === 'doc' && !confirm('Eski .doc belgesinin yalnızca metni yeni bir .docx dosyasına aktarılacak. Devam edilsin mi?')) return;
    ST.editing = true;
    $('wEdit').hidden = false;
    $('wEdit').textContent = 'Vazgeç';
    $('wFind').hidden = $('wOutline').hidden = true;
    window.setEditMode(true);
  }
  $('wEdit').onclick = function () {
    if (!ST.editing) return startEdit();
    if (ST.dirty && !confirm('Kaydedilmemiş değişiklikler silinsin mi?')) return;
    UI.setDirty(false);
    location.reload();
  };
  UI.tools = function (html) {
    var tools = $('editTools');
    tools.innerHTML = html;
    tools.hidden = false;
    pad();
    return tools;
  };
  $('wMore').onclick = function () {
    var items = [];
    if (ST.present) items.push({ t: 'Sunum modu', sub: 'Tam ekran, kaydırarak slayt geçişi', fn: function () { location.href = viewerUrl('present'); } });
    if (ST.editable && !ST.editing) items.push({ t: 'Düzenle', sub: UI.kind === 'pdf' ? 'Metin, imza ve vurgu ekle' : 'Metne ya da hücreye dokunarak değiştir', fn: startEdit });
    if (ST.editable && ST.dirty) items.push({ t: 'Kaydet', sub: 'Değişiklikleri dosya olarak indir', fn: save });
    items.push({ t: 'Yazdır / PDF olarak kaydet', fn: function () { window.preparePrint ? window.preparePrint() : window.print(); } });
    items.push({ t: 'Paylaş / indir', sub: 'Özgün dosyayı', fn: shareOriginal });
    var night = document.documentElement.classList.contains('night');
    items.push({ t: night ? 'Gündüz modu' : 'Gece modu', fn: function () { setNight(!night); } });
    sheet('Diğer', items);
  };
  function setNight(on) {
    localStorage.setItem('night', on ? '1' : '0');
    window.setNight && window.setNight(on);
    document.querySelector('meta[name=theme-color]') && document.querySelector('meta[name=theme-color]').setAttribute('content', on ? '#1E2329' : '#1F3A5F');
  }
  $('wExit').onclick = function () { location.replace(viewerUrl()); };
  function save() { window.saveWorkbook && window.saveWorkbook(); }
  $('wSave').onclick = save;

  /* ---------- Arama ---------- */
  var SQ = { q: '', t: 0 };
  $('wFind').onclick = function () { $('wbar').hidden = true; $('wSearch').hidden = false; $('wQ').focus(); };
  $('wClose').onclick = function () {
    $('wSearch').hidden = true; $('wbar').hidden = present; $('wQ').value = ''; $('wCnt').textContent = '';
    runSearch('', 0); $('wQ').blur();
  };
  $('wQ').oninput = function () { clearTimeout(SQ.t); SQ.t = setTimeout(function () { runSearch($('wQ').value.trim(), 0); }, 250); };
  $('wQ').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); runSearch($('wQ').value.trim(), e.shiftKey ? -1 : 1); } };
  $('wNext').onclick = function () { runSearch($('wQ').value.trim(), 1); };
  $('wPrev').onclick = function () { runSearch($('wQ').value.trim(), -1); };
  function runSearch(q, dir) {
    var r = window.appSearch ? window.appSearch(q, q === SQ.q ? dir : 0) : null;
    if (r === null || r === undefined) r = textSearch(q, q === SQ.q ? dir : 0);
    SQ.q = q;
    $('wCnt').textContent = q ? (r === '0' ? 'yok' : r) : '';
  }
  // Word (yedek görünüm), PowerPoint ve düz metin: sayfadaki yazıda ara
  var TS = { q: '', ranges: [], i: 0 };
  var canHL = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
  function textSearch(q, dir) {
    if (canHL) { CSS.highlights.delete('hit'); CSS.highlights.delete('hitcur'); }
    if (!q) { TS.q = ''; TS.ranges = []; return ''; }
    if (q !== TS.q) {
      TS.q = q; TS.ranges = []; TS.i = 0;
      var lq = q.toLocaleLowerCase('tr-TR');
      var w = document.createTreeWalker($('content'), NodeFilter.SHOW_TEXT);
      var n;
      while ((n = w.nextNode())) {
        var t = n.nodeValue.toLocaleLowerCase('tr-TR'), k = 0;
        if (t.length !== n.nodeValue.length) continue; // büyük/küçük harf dönüşümü uzunluğu değiştirdiyse atla
        while ((k = t.indexOf(lq, k)) >= 0) {
          var rg = document.createRange(); rg.setStart(n, k); rg.setEnd(n, k + lq.length);
          TS.ranges.push(rg); k += lq.length;
          if (TS.ranges.length > 5000) break;
        }
      }
    } else if (TS.ranges.length) {
      TS.i = (TS.i + dir + TS.ranges.length) % TS.ranges.length;
    }
    if (!TS.ranges.length) return '0';
    var cur = TS.ranges[TS.i];
    if (canHL) {
      CSS.highlights.set('hit', new Highlight(...TS.ranges));
      CSS.highlights.set('hitcur', new Highlight(cur));
    }
    var b = cur.getBoundingClientRect();
    var vh = vv ? vv.height : window.innerHeight;
    window.scrollTo({ top: window.scrollY + b.top - vh * 0.35, left: window.scrollX + b.left - 40 });
    return (TS.i + 1) + '/' + TS.ranges.length;
  }

  /* ---------- Hücre düzenleme ---------- */
  function editCell(ref, val) {
    var m = $('wModal');
    m.innerHTML = '<div class="wmh">Hücre ' + esc(ref) + '</div>' +
      '<input id="wCell" autocomplete="off" autocapitalize="off" spellcheck="false">' +
      '<p class="wmn">Sayı (13,5), metin ya da = ile başlayan formül (=SUM(A1:A5)) yazabilirsiniz.</p>' +
      '<div class="wmb"><button id="wCellClear" class="wtext">Temizle</button><span></span>' +
      '<button id="wCellNo" class="wtext">İptal</button><button id="wCellOk" class="wok">Tamam</button></div>';
    var inp = $('wCell'); inp.value = val == null ? '' : val;
    function done(v) { closeLayers(); if (v !== null) window.onCellEdited && window.onCellEdited(ref, v); }
    $('wCellOk').onclick = function () { done(inp.value); };
    $('wCellNo').onclick = function () { done(null); };
    $('wCellClear').onclick = function () { done(''); };
    inp.onkeydown = function (e) { if (e.key === 'Enter') done(inp.value); if (e.key === 'Escape') done(null); };
    $('wShade').hidden = false; m.hidden = false;
    setTimeout(function () { inp.focus(); inp.select(); }, 30);
  }

  /* ---------- Kaydetme / paylaşma ---------- */
  function b64ToBytes(b64) {
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  function deliver(file) {
    if (navigator.canShare && navigator.share) {
      try {
        if (navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], title: file.name }).catch(function (e) {
            if (e && e.name === 'AbortError') return;
            download(file);
          });
        }
      } catch (e) { }
    }
    download(file);
    return Promise.resolve();
  }
  function download(file) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function saveFile(b64, suggested, mime) {
    var name = suggested || A.getName();
    var file = new File([b64ToBytes(b64)], name, { type: mime || 'application/octet-stream' });
    var id = A.getUri().slice(4);
    // Özgün kayıt korunur: ilk kayıtta "(düzenlendi)" adıyla yeni bir kopya açılır,
    // sonraki kayıtlar aynı kopyanın üzerine yazar (Word ve PDF ile aynı davranış).
    var same = name === A.getName();
    var target = same ? id : (window.ReaderStore ? ReaderStore.idFor(file) + '-' + Date.now().toString(36) : '');
    var keep = window.ReaderStore && target ? ReaderStore.put(target, name, file) : Promise.resolve();
    keep.then(function () { return true; }, function () { return false; }).then(function (stored) {
      if (stored && !same) {
        var url = new URL(location.href);
        url.searchParams.set('id', target); url.searchParams.set('n', name);
        history.replaceState(null, '', url);
        $('wTitle').textContent = name;
        document.title = name + ' · Reader';
        window.onSaved && window.onSaved('web:' + target, name);
      } else window.onSaved && window.onSaved();
      UI.setDirty(false);
      toast('Kaydedildi: ' + name);
    });
    deliver(file);
  }
  function shareOriginal() {
    var id = A.getUri().slice(4);
    ReaderStore.get(id).then(function (r) {
      if (!r) return toast('Dosya bulunamadı');
      deliver(new File([r.blob], r.name, { type: r.blob.type || 'application/octet-stream' }));
    });
  }

  /* ---------- Köprü çağrıları ---------- */
  UI.setEditable = function (on) { ST.editable = on; $('wEdit').hidden = !on || !['doc','docx','pdf'].includes(UI.kind); };
  UI.isDirty = function () { return !!ST.dirty; };
  UI.setDirty = function (on) { ui.classList.toggle('hasChanges',!!on); ST.dirty = on; $('wSave').textContent = ST.editing && ['doc','docx','pdf'].includes(UI.kind) ? 'Kopyayı kaydet' : 'Kaydet'; $('wSave').hidden = !on; };
  UI.editCell = editCell;
  UI.endEdit = function () {
    ST.editing = false; UI.setDirty(false);
    UI.setEditable(ST.editable);
    $('wEdit').textContent = 'Düzenle';
    $('wFind').hidden = false;
    $('wOutline').hidden = !ST.outline;
    $('editTools').hidden = true;
    $('editTools').textContent = '';
    pad();
  };
  UI.saveFile = saveFile;
  UI.saveCopy = async function (file) {
    var copyId = ReaderStore.idFor(file) + '-' + Date.now().toString(36);
    const ios=/iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    if(!ios)download(file);
    await ReaderStore.put(copyId,file.name,file);
    var url = new URL(location.href);
    url.searchParams.set('id', copyId); url.searchParams.set('n', file.name);
    history.replaceState(null, '', url);
    $('wTitle').textContent = file.name;
    document.title = file.name + ' · Reader';
    window.onSaved('web:' + copyId, file.name);
    if(ios)sheet('Kopya son dosyalara kaydedildi',[
      {t:'Paylaş / Dosyalara Kaydet',direct:true,fn:function(){deliver(file);}},
      {t:'İndir',direct:true,fn:function(){download(file);}}
    ]);
    else toast('Kopya son dosyalara kaydedildi');
  };
  window.addEventListener('keydown', function (e) {
    if (ST.editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (ST.dirty) save();
    }
  });
  UI.setSearchCount = function (txt) { $('wCnt').textContent = txt === '0' ? 'yok' : txt; };
  var pageT = 0;
  UI.setPage = function (txt) {
    var p = $('wPage');
    p.textContent = txt; p.hidden = !txt;
    p.classList.remove('dim'); clearTimeout(pageT);
    pageT = setTimeout(function () { p.classList.add('dim'); }, 2500);
  };
  UI.setFeatures = function (canPresent, hasOutline) { ST.present = canPresent; ST.outline = hasOutline; $('wOutline').hidden = !hasOutline; };
  UI.rendered = function () { };
  UI.exitPresentation = function () { location.replace(viewerUrl()); };
  (UI._queue || []).forEach(function (c) { UI[c[0]].apply(null, c[1]); });
  UI._queue = [];

  window.addEventListener('beforeunload', function (e) { if (ST.dirty) { e.preventDefault(); e.returnValue = ''; } });
  // service worker ve güncelleme bildirimi: update.js
})();
