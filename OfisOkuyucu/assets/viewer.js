(function () {
  var $ = function (id) { return document.getElementById(id); };
  var isAndroid = typeof window.Android !== 'undefined';
  var content = $('content'), tabs = $('tabs');

  if (isAndroid && !Android.web) {
    const css=document.createElement('link');css.rel='stylesheet';css.href='web.css';document.head.appendChild(css);
    const ui=document.createElement('div');ui.id='webui';
    const bar=document.createElement('div');bar.id='editTools';bar.hidden=true;bar.style.top='0';
    ui.appendChild(bar);document.body.appendChild(ui);
    function positionTools(){
      const v=window.visualViewport, scale=v?v.scale:1;
      ui.style.width=(v?v.width:innerWidth)+'px';
      ui.style.transform='translate('+(v?v.offsetLeft:0)+'px,'+(v?v.offsetTop:0)+'px) scale('+(1/scale)+')';
      ui.style.width=((v?v.width:innerWidth)*scale)+'px';
      document.body.style.paddingTop=bar.hidden?'':Math.ceil(bar.offsetHeight/scale)+'px';
    }
    if(window.visualViewport){
      visualViewport.addEventListener('resize',positionTools);
      visualViewport.addEventListener('scroll',positionTools);
    }
    window.ReaderUI={tools(html){bar.innerHTML=html;bar.hidden=false;positionTools();return bar;},
      clear(){bar.hidden=true;bar.textContent='';positionTools();}};
  }
  function loading(on, text) {
    $('loading').hidden = !on;
    $('loadingText').textContent = text || 'Açılıyor…';
  }
  function showError(msg) {
    loading(false);
    tabs.hidden = true;
    content.innerHTML = '<div class="error"><b>Dosya açılamadı</b><p>' + esc(msg) + '</p></div>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- Son açılanlar (ana ekranla paylaşılır) ---------- */
  function addRecent(name, uri, kind) {
    if (!uri) return;
    var list = [];
    try { list = JSON.parse(localStorage.getItem('recent') || '[]'); } catch (e) { }
    list = list.filter(function (r) { return r.uri !== uri; });
    list.unshift({ name: name, uri: uri, kind: kind, t: Date.now() });
    localStorage.setItem('recent', JSON.stringify(list.slice(0, 25)));
  }

  /* ---------- Kütüphaneleri yalnızca gerektiğinde yükle ---------- */
  var LIBS = {
    xlsx: ['lib/xlsx.full.min.js'],
    docx: ['lib/mammoth.browser.min.js'],
    pptx: ['lib/jszip.min.js', 'chart.js', 'pptx.js'],
    legacy: ['lib/xlsx.full.min.js', 'legacy.js'],
    odf: ['lib/jszip.min.js', 'odf.js'],
    pdfEdit: ['pdf-edit.js'],
    edit: ['lib/jszip.min.js', 'docedit.js']
  };
  var loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise(function (res, rej) {
      var el = document.createElement('script');
      el.src = src; el.onload = res;
      el.onerror = function () { rej(new Error('Bileşen yüklenemedi: ' + src)); };
      document.head.appendChild(el);
    });
    return loaded[src];
  }
  function need(kind) {
    return LIBS[kind].reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve());
  }

  /* ---------- Gece modu ---------- */
  window.setNight = function (on) { document.documentElement.classList.toggle('night', !!on); };

  /* ---------- Kaldığın yerden devam ---------- */
  var POS = { key: null, ready: false, timer: 0 };
  function posLoad() {
    if (!POS.key) return null;
    try { return JSON.parse(localStorage.getItem(POS.key) || 'null'); } catch (e) { return null; }
  }
  function posSave() {
    if (!POS.key || !POS.ready) return;
    var d = { x: window.scrollX, y: window.scrollY, t: Date.now() };
    if (X.wb) d.sheet = X.sheet;
    try {
      localStorage.setItem(POS.key, JSON.stringify(d));
      // eski kayıtları temizle (en fazla 60 dosya)
      var keys = Object.keys(localStorage).filter(function (k) { return k.indexOf('pos:') === 0; });
      if (keys.length > 60) {
        keys.map(function (k) { var v = {}; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) { } return [k, v && v.t || 0]; })
          .sort(function (a, b) { return a[1] - b[1]; }).slice(0, keys.length - 60)
          .forEach(function (k) { localStorage.removeItem(k[0]); });
      }
    } catch (e) { }
  }
  window.addEventListener('scroll', function () {
    clearTimeout(POS.timer); POS.timer = setTimeout(posSave, 400);
  }, { passive: true });
  function posRestore() {
    var d = posLoad();
    if (d) {
      if (X.wb && d.sheet && d.sheet < X.names.length) selectSheet(d.sheet);
      var go = function () { window.scrollTo(d.x || 0, d.y || 0); };
      go(); requestAnimationFrame(go); setTimeout(go, 120);
    }
    setTimeout(function () { POS.ready = true; }, 300);
  }

  /* ---------- Tür tanıma ---------- */
  // ZIP'in içindeki dosya adları (sondaki merkez dizinden; uzantıdan bağımsız tanıma için)
  function zipNames(u8) {
    var names = [], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var lo = Math.max(0, u8.length - 65557);
    for (var i = u8.length - 22; i >= lo; i--) {
      if (dv.getUint32(i, true) !== 0x06054b50) continue;
      var count = dv.getUint16(i + 10, true), off = dv.getUint32(i + 16, true), dec = new TextDecoder();
      for (var k = 0; k < count && off + 46 <= u8.length; k++) {
        if (dv.getUint32(off, true) !== 0x02014b50) break;
        var nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
        names.push(dec.decode(u8.subarray(off + 46, off + 46 + nl)));
        off += 46 + nl + el + cl;
      }
      break;
    }
    return names;
  }
  function imageType(u8) {
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'image/png';
    if (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return 'image/jpeg';
    if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) return 'image/gif';
    if (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'image/webp';
    if (u8[0] === 0x42 && u8[1] === 0x4D && u8.length > 26) return 'image/bmp';
    return null;
  }
  async function detect(name, u8) {
    var ext = (name.split('.').pop() || '').toLowerCase();
    if (!u8.length) return 'empty';
    var zip = u8[0] === 0x50 && u8[1] === 0x4B;
    var cfb = u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0;
    if (zip) {
      // önce içeriğe bak (yanlış uzantılı dosyalar da doğru açılsın), sonra uzantıya
      var head = new TextDecoder('latin1').decode(u8.subarray(0, Math.min(u8.length, 400)));
      var odf = /mimetype\s*application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation|graphics)/.exec(head);
      if (odf) return { text: 'odt', spreadsheet: 'xlsx', presentation: 'odp', graphics: 'odp' }[odf[1]];
      var names = zipNames(u8), has = function (re) { return names.some(function (n) { return re.test(n); }); };
      if (has(/^word\/document[^/]*\.xml$/) || has(/^word\//) && !has(/^(xl|ppt)\//)) return 'docx';
      if (has(/^ppt\/presentation\.xml$/) || has(/^ppt\/slides\//)) return 'pptx';
      if (has(/^xl\//)) return 'xlsx';
      if (has(/^content\.xml$/) && has(/^META-INF\/manifest\.xml$/)) return { odt: 'odt', ott: 'odt', odp: 'odp', otp: 'odp' }[ext] || 'xlsx';
      if (ext === 'docx' || ext === 'docm' || ext === 'dotx') return 'docx';
      if (/^(pptx|ppsx|pptm|potx)$/.test(ext)) return 'pptx';
      if (/^(xlsx|xlsm|xltx|xlsb|ods)$/.test(ext)) return 'xlsx';
      if (ext === 'odt') return 'odt';
      if (ext === 'odp') return 'odp';
      if (ext === 'epub' || has(/^OEBPS\//)) return 'unsupported:E-kitap (EPUB)';
      return names.length ? 'unsupported:ZIP arşivi' : 'corrupt';
    }
    var img = imageType(u8);
    if (img) return 'image';
    if (/^(heic|heif|avif)$/.test(ext)) return 'unsupported:HEIC/AVIF fotoğraf';
    if (cfb) {
      await need('legacy');
      try {
        var c = XLSX.CFB.read(u8, { type: 'array' });
        if (XLSX.CFB.find(c, 'WordDocument')) return 'doc';
        if (XLSX.CFB.find(c, 'PowerPoint Document')) return 'ppt';
        if (XLSX.CFB.find(c, 'EncryptedPackage')) return 'encrypted';
      } catch (e) { }
      return 'xls';
    }
    if (ext === 'csv' || ext === 'tsv') return 'csv';
    if (ext === 'xls' || ext === 'xml' && /<\?mso-application progid="Excel/.test(new TextDecoder().decode(u8.subarray(0, 400)))) return 'xls';
    if (u8[0] === 0x7B && u8[1] === 0x5C && u8[2] === 0x72) return 'rtf';
    // PDF imzası bazen ilk baytlardan sonra gelir
    var top = new TextDecoder('latin1').decode(u8.subarray(0, Math.min(u8.length, 1024)));
    if (top.indexOf('%PDF-') >= 0) return 'pdf';
    if (ext === 'pdf') return 'corrupt';
    if (ext === 'svg' || /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(top)) return 'svg';
    if (/^(html?|xhtml|mht)$/.test(ext) || /^\s*(<!doctype html|<html)/i.test(top)) return 'html';
    if (/^(doc|dot)$/.test(ext) && /^\s*<\?xml/.test(top) && /schemas\.microsoft\.com\/office\/word|w:wordDocument/.test(top + new TextDecoder().decode(u8.subarray(0, 4000)))) return 'unsupported:Word 2003 XML';
    // tanınmayan ikili (binary) dosyayı anlamsız karakterlerle göstermek yerine söyle
    var bad = 0, n = Math.min(u8.length, 4096);
    for (var i = 0; i < n; i++) { var b = u8[i]; if (b === 0 || b < 9 || (b > 13 && b < 32 && b !== 27)) bad++; }
    if (n && bad / n > 0.1 && !(u8[0] === 0xFF && u8[1] === 0xFE) && !(u8[0] === 0xFE && u8[1] === 0xFF)) return 'unsupported:Tanınmayan ikili dosya';
    return 'text';
  }
  function decodeText(u8) {
    if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8);
    if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
    catch (e) { return new TextDecoder('windows-1254').decode(u8); } // Türkçe ANSI
  }
  // Metin dosyasının kodlaması ve satır sonu: kaydederken özgün biçim korunsun
  function textFormat(u8) {
    var enc;
    if (u8[0] === 0xFF && u8[1] === 0xFE) enc = 'utf-16le';
    else if (u8[0] === 0xFE && u8[1] === 0xFF) enc = 'utf-16be';
    else if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) enc = 'utf-8-bom';
    else { try { new TextDecoder('utf-8', { fatal: true }).decode(u8); enc = 'utf-8'; } catch (e) { enc = 'windows-1254'; } }
    var s = decodeText(u8.subarray(0, 65536));
    return { enc: enc, eol: /\r\n/.test(s) ? '\r\n' : (/\r(?!\n)/.test(s) && !/\n/.test(s) ? '\r' : '\n') };
  }
  var CP1254 = null;
  function encodeText(str, fmt) {
    fmt = fmt || { enc: 'utf-8', eol: '\n' };
    str = String(str).replace(/^\ufeff/, '').replace(/\r\n|\r|\n/g, fmt.eol || '\n');
    var enc = fmt.enc, out, i;
    if (enc === 'windows-1254') {
      if (!CP1254) {
        CP1254 = {};
        var hi = new Uint8Array(128); for (i = 0; i < 128; i++) hi[i] = 128 + i;
        var dec = new TextDecoder('windows-1254').decode(hi);
        for (i = 0; i < dec.length; i++) if (dec.charCodeAt(i) !== 0xFFFD) CP1254[dec.charAt(i)] = 128 + i;
      }
      out = new Uint8Array(str.length);
      for (i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c < 128) out[i] = c;
        else if (CP1254[str.charAt(i)] != null) out[i] = CP1254[str.charAt(i)];
        else { enc = 'utf-8-bom'; break; } // bu kodlamada olmayan karakter: Excel'in tanıdığı UTF-8 (BOM) ile yaz
      }
      if (enc === 'windows-1254') return out;
    }
    if (enc === 'utf-16le' || enc === 'utf-16be') {
      out = new Uint8Array(2 + str.length * 2);
      var le = enc === 'utf-16le';
      out[0] = le ? 0xFF : 0xFE; out[1] = le ? 0xFE : 0xFF;
      for (i = 0; i < str.length; i++) { var u = str.charCodeAt(i); out[2 + i * 2] = le ? u & 255 : u >> 8; out[3 + i * 2] = le ? u >> 8 : u & 255; }
      return out;
    }
    var b = new TextEncoder().encode(str);
    if (enc !== 'utf-8-bom') return b;
    out = new Uint8Array(b.length + 3); out.set([0xEF, 0xBB, 0xBF]); out.set(b, 3);
    return out;
  }
  window.ReaderText = { format: textFormat, encode: encodeText };

  /* ---------- Açma ---------- */
  // Kütüphanelerin İngilizce/teknik hatalarını anlaşılır Türkçeye çevir
  function friendly(e, type) {
    var m = e && e.message ? e.message : String(e);
    if (/memory|allocation|RangeError|out of bounds/i.test(m)) return 'Cihazın belleği bu dosya için yetersiz kaldı.';
    if (/zip|central directory|EOCD|Corrupted|end of data|invalid.*archive|compressed size|bad compressed|invalid.*size|unexpected end|truncated|invalid (block|distance|code)|incorrect header/i.test(m)) return 'Dosya bozuk ya da yarım inmiş görünüyor (arşiv yapısı okunamadı). Dosyayı yeniden indirip deneyin.';
    if (/password|encrypt/i.test(m)) return 'Bu dosya parola ile korunuyor. Parolasız bir kopyasını açmayı deneyin.';
    if (/body element|not a Word|not a valid spreadsheet|Cannot find file|not.*presentation/i.test(m)) return 'Dosyanın içeriği uzantısıyla uyuşmuyor ya da dosya bozuk.';
    if (type === 'pdf' && /invalid|parse|xref|trailer/i.test(m)) return 'Bu PDF açılamadı; dosya bozuk ya da eksik görünüyor.';
    return m;
  }

  // Açık belge (düzenleme için özgün baytlar)
  var DOC = { u8: null, name: '', uri: null, type: null, ed: null, saved: null };

  async function openBuffer(name, buf, uri) {
    var u8 = new Uint8Array(buf);
    var type = await detect(name, u8);
    POS.key = uri ? 'pos:' + uri : null;
    POS.ready = false;
    DOC = { u8: u8, name: name, uri: uri, type: type, ed: null, saved: null };
    X.wb = null; X.book = null; X.vUpdate = null;
    X.csvFmt = type === 'csv' ? textFormat(u8) : null;
    var kind = { docx: 'word', doc: 'word', rtf: 'word', odt: 'word', pptx: 'ppt', ppt: 'ppt', odp: 'ppt', xlsx: 'excel', xls: 'excel', csv: 'excel', pdf: 'pdf', image: 'image', svg: 'image' }[type] || 'text';
    tabs.hidden = true;
    content.className = '';
    content.innerHTML = '';
    try {
      if (type === 'docx' && !READ_MODE && await tryWord(u8)) { addRecent(name, uri, kind); loading(false); posRestore(); afterRender('pdf'); editableFor('docx'); return; }
      if (type === 'pdf' && await tryPdf(u8)) { addRecent(name, uri, 'pdf'); loading(false); if (!MODE.present) posRestore(); afterRender('pdf'); if (window.ReaderUI) editableFor('pdf'); return; }
      else if (type === 'docx') { await need('docx'); await showDocx(buf); }
      else if (type === 'doc') { await need('legacy'); showDoc(u8); }
      else if (type === 'pptx') { await need('pptx'); await showPptx(buf); }
      else if (type === 'ppt') { await need('legacy'); showPpt(u8); }
      else if (type === 'odt') { await need('odf'); await OdfView.text(buf, content); }
      else if (type === 'odp') {
        await need('odf');
        var np = await OdfView.slides(buf, content, function (i, total) { $('loadingText').textContent = 'Slayt ' + i + ' / ' + total; });
        if (!np) content.innerHTML = '<div class="error">Sunuda slayt bulunamadı.</div>';
        type = 'pptx'; // sunum modu, sayaç ve içindekiler PowerPoint ile aynı
      }
      else if ((type === 'xlsx' || type === 'xls' || type === 'csv') && await tryEngine(name, u8, type, uri)) { /* GridCraft motoru */ }
      else if (type === 'xlsx' || type === 'xls') await need('xlsx'), showWorkbook(XLSX.read(u8, { type: 'array', cellStyles: true, cellDates: false, cellFormula: true }), name, uri);
      else if (type === 'csv') {
        await need('xlsx');
        var csvText = decodeText(u8).replace(/^﻿/, '');
        var firstLine = csvText.split('\n')[0];
        X.csvFS = firstLine.split(';').length > firstLine.split(',').length ? ';' : (firstLine.indexOf('\t') >= 0 ? '\t' : ',');
        showWorkbook(XLSX.read(csvText, { type: 'string', raw: false, FS: X.csvFS }), name, uri);
      }
      else if (type === 'rtf') showRtf(u8);
      else if (type === 'image' || type === 'svg') showImage(u8, type === 'svg' ? 'image/svg+xml' : imageType(u8));
      else if (type === 'html') showHtml(decodeText(u8));
      else if (type === 'empty') showNote('Bu dosya boş (0 bayt). Gönderen kişiden yeniden göndermesini isteyin.');
      else if (type === 'encrypted') throw new Error('Bu dosya parola ile korunuyor. Parolasız bir kopyasını açmayı deneyin.');
      else if (type === 'corrupt') throw new Error('Dosya bozuk ya da yarım inmiş görünüyor. Dosyayı yeniden indirip deneyin.');
      else if (/^unsupported:/.test(type)) throw new Error(type.slice(12) + ' biçimi Reader ile açılamıyor.');
      else if (type === 'pdf') throw new Error('Bu PDF açılamadı. Dosya bozuk olabilir.');
      else showPlain(decodeText(u8));
      addRecent(name, uri, kind);
      loading(false);
      if (!MODE.present) posRestore();
      afterRender(type);
      if (DOC.type === 'pptx' || DOC.type === 'docx') editableFor(DOC.type);
      if (window.ReaderUI && type === 'doc') editableFor('doc');
      if (type === 'text' || type === 'html') editableFor('text');
    } catch (e) {
      console.error(e);
      showError(friendly(e, type));
    }
  }

  /* ---------- Küçük düzenlemeler (Word, PowerPoint, metin) ---------- */
  function editableFor(kind) {
    if (MODE.present) return;
    DOC.editKind = kind;
    if (window.ReaderUI) ReaderUI.kind = kind;
    if (isAndroid) Android.setEditable(true);
  }
  async function docEditStart() {
    loading(true, 'Düzenleyici açılıyor…');
    try {
      if (DOC.editKind === 'pdf') {
        await need('pdfEdit');
        if(!DOC.u8){
          const file=await fetch('/file',{cache:'no-store'});
          if(!file.ok || +file.headers.get('X-File-Size')>150*1048576)throw Error('PDF düzenleme için okunamadı.');
          DOC.u8=new Uint8Array(await file.arrayBuffer());
        }
        DOC.ed = await PdfEdit.start(DOC.u8, content, on=>Android.setDirty(on));
        return;
      }
      await need('edit');
      X.vUpdate = null;
      content.className = 'editing';
      var src = DOC.saved || DOC.u8;
      if (DOC.editKind === 'doc') src = await DocEdit.convert(Legacy.readDoc(src, { tables: true }));
      DOC.ed = await DocEdit.start(DOC.editKind === 'doc' ? 'docx' : DOC.editKind, src, DOC.name, content, function () { if (isAndroid) Android.setDirty(true); }, decodeText);
      window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      alert('Düzenleme açılamadı: ' + friendly(e));
      if (isAndroid && Android.endEdit) Android.endEdit();
    } finally { loading(false); }
  }
  async function docEditSave() {
    if (!DOC.ed || DOC.saving) return;
    DOC.saving = true;
    loading(true, 'Kopya hazırlanıyor…');
    try {
      var r = await DOC.ed.save();
      var ext = (DOC.name.indexOf('.') >= 0 ? DOC.name.split('.').pop() : '').toLowerCase();
      if (DOC.editKind === 'doc') ext = 'docx';
      if (DOC.editKind === 'pdf') ext = 'pdf';
      if (!ext) ext = DOC.editKind === 'docx' ? 'docx' : DOC.editKind === 'pptx' ? 'pptx' : 'txt';
      var base = DOC.name.replace(/\.[^.]+$/, '').replace(/ \(düzenlendi\)$/, '');
      DOC.saved = r.bytes;
      if (window.ReaderUI && ReaderUI.saveCopy && ['doc','docx','pdf'].includes(DOC.editKind)) {
        await ReaderUI.saveCopy(new File([r.bytes],base + ' (düzenlendi).' + ext,{type:r.mime}));
        return;
      }
      if(isAndroid && !Android.web && Android.beginCopy){
        if(!Android.beginCopy(r.bytes.length))throw Error('Kopya için yeterli bellek yok.');
        for(let off=0;off<r.bytes.length;off+=24576){
          const chunk=r.bytes.subarray(off,off+24576);
          if(!Android.appendCopy(btoa(String.fromCharCode.apply(null,chunk))))throw Error('Kopya aktarılamadı.');
          if(off%(24576*32)===0)await new Promise(resolve=>setTimeout(resolve,0));
        }
        if(!Android.finishCopy(base+' (düzenlendi).'+ext,r.mime))throw Error('Eksik kopya.');
        return;
      }
      var bin = '';
      for (var i = 0; i < r.bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, r.bytes.subarray(i, i + 0x8000));
      var b64 = btoa(bin), suggested = base + ' (düzenlendi).' + ext;
      if (isAndroid) Android.saveFile(b64, suggested, r.mime);
      else { window.__lastSave = { b64: b64, name: suggested }; window.onSaved(); }
    } catch (e) { alert('Kaydedilemedi: ' + friendly(e)); }
    finally { DOC.saving = false; loading(false); }
  }
  // Kaydettikten sonra belgeyi yeni hâliyle yeniden göster
  function docEditDone(newUri, newName) {
    if (newName) { DOC.name = newName; DOC.uri = newUri; addRecent(newName, newUri, DOC.editKind === 'pptx' ? 'ppt' : DOC.editKind === 'pdf' ? 'pdf' : /^doc/.test(DOC.editKind) ? 'word' : 'text'); }
    var bytes = DOC.saved;
    const vp=document.querySelector('meta[name=viewport]');
    if(vp && vp.dataset.original){vp.content=vp.dataset.original;delete vp.dataset.original;}
    DOC.ed = null;
    if(window.ReaderUI && ReaderUI.clear) ReaderUI.clear();
    if (isAndroid && Android.endEdit) Android.endEdit();
    if (bytes) { loading(true, 'Yenileniyor…'); openBuffer(DOC.name, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), DOC.uri); }
  }

  function showNote(msg) {
    content.innerHTML = '<div class="error" style="color:#4a5568"><b>Gösterilecek içerik yok</b><p>' + esc(msg) + '</p></div>';
  }
  function showArticle(html, cls) {
    var article = document.createElement('article');
    article.className = cls;
    article.appendChild(ReaderFilter.document(html));
    content.replaceChildren(article);
  }
  function showImage(u8, mime) {
    if (mime === 'image/svg+xml') {
      var svg = ReaderFilter.drawing(decodeText(u8));
      u8 = new XMLSerializer().serializeToString(svg);
    }
    var url = URL.createObjectURL(new Blob([u8], { type: mime }));
    content.innerHTML = '<div class="imgView"><img alt="" src="' + url + '"></div>';
  }
  // HTML dosyası: betikler çalışmadan, ayrı bir çerçevede gösterilir
  function showHtml(html) {
    content.innerHTML = '<article class="page htmlPage"><iframe sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe></article>';
    var f = content.querySelector('iframe');
    f.onload = function () {
      try {
        var d = f.contentDocument;
        Array.prototype.forEach.call(d.querySelectorAll('a'), function (a) { a.removeAttribute('href'); });
        f.style.height = Math.max(300, d.documentElement.scrollHeight + 20) + 'px';
      } catch (e) { f.style.height = '80vh'; }
    };
    f.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; style-src \'unsafe-inline\'">' + html;
  }

  /* ---------- Word ---------- */
  async function showDocx(buf) {
    var res = await mammoth.convertToHtml({ arrayBuffer: buf }, {
      includeDefaultStyleMap: true,
      styleMap: ['p[style-name=\'Title\'] => h1.title:fresh', 'p[style-name=\'Subtitle\'] => h2.subtitle:fresh']
    });
    var html = res.value || '<p><i>Belge boş görünüyor.</i></p>';
    showArticle(html, 'page');
  }
  function showDoc(u8) {
    var text = Legacy.readDoc(u8);
    content.innerHTML = '<div class="note">Eski Word (.doc) biçimi: yalnızca metin gösteriliyor, biçimlendirme ve resimler gösterilmez.</div>' +
      '<article class="page">' + text.split('\n').map(function (l) {
        if (l.indexOf('\t') >= 0) return '<p style="white-space:pre-wrap">' + esc(l).replace(/\t/g, ' &nbsp;│&nbsp; ') + '</p>';
        return l.trim() ? '<p>' + esc(l) + '</p>' : '';
      }).join('') + '</article>';
  }
  // RTF -> HTML: kalın/italik/altı çizili, renk, boyut, hizalama, tablolar, Türkçe kod sayfası, \uN
  function rtfToHtml(u8) {
    var src = new TextDecoder('latin1').decode(u8);
    var SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|headerl|headerr|headerf|footer|footerl|footerr|footerf|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|themedata|colorschememapping|latentstyles|datastore|mmathPr|pgdsctbl|revtbl|filetbl|fldinst|bkmkstart|bkmkend|nonshppict|shpinst|sp|sn|sv|txe|xe|tc)$/;
    var colors = [], fonts = {}, defCp = 1252;
    var cpOf = function (st) { var f = fonts[st.f]; return f && f.cp ? f.cp : defCp; };
    var decCache = {};
    var dec = function (cp, bytes) {
      var name = cp === 65001 ? 'utf-8' : cp === 932 ? 'shift_jis' : cp === 936 ? 'gbk' : 'windows-' + cp;
      try { return (decCache[name] || (decCache[name] = new TextDecoder(name))).decode(new Uint8Array(bytes)); }
      catch (e) { return new TextDecoder('windows-1254').decode(new Uint8Array(bytes)); }
    };
    var CS2CP = { 0: 1252, 162: 1254, 161: 1253, 204: 1251, 238: 1250, 186: 1257, 177: 1255, 178: 1256, 222: 874, 163: 1258, 128: 932, 134: 936 };
    // Önce yazı tipi ve renk tablolarını oku
    var ft = /\{\\fonttbl([\s\S]*?)\}\s*\}/.exec(src);
    if (ft) ft[1].replace(/\\f(\d+)[^;{}]*?(?:\\fcharset(\d+))?[^;{}]*;/g, function (m, id, cs) {
      var c = /\\fcharset(\d+)/.exec(m); fonts[id] = { cp: c ? CS2CP[c[1]] || 0 : 0 }; return m;
    });
    var ct = /\{\\colortbl\s*;?([\s\S]*?)\}/.exec(src);
    colors.push(null);
    if (ct) ct[1].split(';').forEach(function (e) {
      var r = /\\red(\d+)/.exec(e), g = /\\green(\d+)/.exec(e), b = /\\blue(\d+)/.exec(e);
      if (r || g || b) colors.push('rgb(' + (r ? r[1] : 0) + ',' + (g ? g[1] : 0) + ',' + (b ? b[1] : 0) + ')');
    });
    var m0 = /\\ansicpg(\d+)/.exec(src); if (m0) defCp = +m0[1];

    var st = { b: 0, i: 0, u: 0, s: 0, cf: 0, fs: 0, f: '', skip: false, uc: 1, al: '' }, stack = [];
    var out = '', para = '', pend = [], uSkip = 0;
    var tableOpen = false, inRow = false, row = '', cell = '';
    var openRow = function () { if (inRow) return; if (!tableOpen) { if (para) { out += '<p>' + para + '</p>'; para = ''; } out += '<table class="rtfTable">'; tableOpen = true; } inRow = true; row = ''; cell = ''; };
    var closeTable = function () { if (tableOpen && !inRow) { out += '</table>'; tableOpen = false; } };
    var flushBytes = function () { if (pend.length) { addText(dec(cpOf(st), pend)); pend = []; } };
    var span = function (t) {
      var css = '';
      if (st.b) css += 'font-weight:bold;'; if (st.i) css += 'font-style:italic;';
      if (st.u) css += 'text-decoration:underline;'; if (st.s) css += 'text-decoration:line-through;';
      if (st.cf && colors[st.cf]) css += 'color:' + colors[st.cf] + ';';
      if (st.fs && st.fs !== 24) css += 'font-size:' + (st.fs / 2) + 'pt;';
      return css ? '<span style="' + css + '">' + t + '</span>' : t;
    };
    var addText = function (t) { if (!t) return; var h = span(esc(t)); if (inRow) cell += h; else { closeTable(); para += h; } };
    var endPara = function () {
      flushBytes();
      if (inRow) { cell += '<br>'; return; }
      closeTable();
      out += '<p' + (st.al ? ' style="text-align:' + st.al + '"' : '') + '>' + (para || '&nbsp;') + '</p>';
      para = '';
    };
    var i = 0, n = src.length;
    while (i < n) {
      var ch = src[i];
      if (ch === '{') { flushBytes(); stack.push(Object.assign({}, st)); i++; continue; }
      if (ch === '}') { flushBytes(); st = stack.pop() || st; i++; continue; }
      if (ch === '\\') {
        var nx = src[i + 1];
        if (nx === "'") { // \'hh
          if (uSkip > 0) { uSkip--; i += 4; continue; }
          if (!st.skip) pend.push(parseInt(src.substr(i + 2, 2), 16));
          i += 4; continue;
        }
        if (nx === '*') { st.skip = true; i += 2; continue; }
        if (nx === '\\' || nx === '{' || nx === '}') { if (!st.skip) { flushBytes(); addText(nx); } i += 2; continue; }
        if (nx === '~') { if (!st.skip) { flushBytes(); addText(' '); } i += 2; continue; }
        if (nx === '-' || nx === '_') { if (nx === '_' && !st.skip) { flushBytes(); addText('-'); } i += 2; continue; }
        if (nx === '\n' || nx === '\r') { if (!st.skip) endPara(); i += 2; continue; }
        var m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(src.substr(i + 1, 40));
        if (!m) { i += 2; continue; }
        i += 1 + m[0].length;
        var w = m[1], p = m[2] != null ? +m[2] : null;
        if (SKIP.test(w)) { st.skip = true; continue; }
        if (st.skip) continue;
        if (w !== 'u') flushBytes();
        switch (w) {
          case 'par': case 'sect': endPara(); break;
          case 'line': if (inRow) cell += '<br>'; else para += '<br>'; break;
          case 'tab': addText('\t'); break;
          case 'page': endPara(); out += '<hr class="pb">'; break;
          case 'b': st.b = p !== 0; break; case 'i': st.i = p !== 0; break;
          case 'ul': st.u = p !== 0; break; case 'ulnone': st.u = 0; break; case 'strike': st.s = p !== 0; break;
          case 'cf': st.cf = p || 0; break; case 'fs': st.fs = p || 24; break; case 'f': st.f = String(p); break;
          case 'plain': st.b = st.i = st.u = st.s = 0; st.cf = 0; st.fs = 0; break;
          case 'pard': st.al = ''; break;
          case 'qc': st.al = 'center'; break; case 'qr': st.al = 'right'; break; case 'qj': st.al = 'justify'; break; case 'ql': st.al = ''; break;
          case 'uc': st.uc = p == null ? 1 : p; break;
          case 'u': flushBytes(); addText(String.fromCharCode(p < 0 ? p + 65536 : p)); uSkip = st.uc; break;
          case 'emdash': addText('—'); break; case 'endash': addText('–'); break; case 'bullet': addText('•'); break;
          case 'lquote': addText('‘'); break; case 'rquote': addText('’'); break; case 'ldblquote': addText('“'); break; case 'rdblquote': addText('”'); break;
          case 'trowd': case 'intbl': openRow(); break;
          case 'cell': openRow(); row += '<td>' + cell + '</td>'; cell = ''; break;
          case 'row': if (inRow) { out += '<tr>' + row + '</tr>'; row = ''; cell = ''; inRow = false; } break;
        }
        continue;
      }
      if (ch === '\r' || ch === '\n') { i++; continue; }
      if (uSkip > 0) { uSkip--; i++; continue; }
      if (!st.skip) {
        pend.push(src.charCodeAt(i) & 0xff);
      }
      i++;
    }
    flushBytes();
    if (inRow) { out += '<tr>' + row + (cell ? '<td>' + cell + '</td>' : '') + '</tr>'; inRow = false; }
    closeTable();
    if (para) out += '<p>' + para + '</p>';
    return out;
  }
  function showRtf(u8) {
    var html = '';
    try { html = rtfToHtml(u8); } catch (e) { console.warn('RTF', e); }
    if (!html.replace(/<[^>]+>|&nbsp;/g, '').trim()) html = '<p><i>Belgede metin bulunamadı.</i></p>';
    showArticle(html, 'page rtf');
  }

  /* ---------- Metin ---------- */
  function showPlain(text) {
    content.innerHTML = '<article class="page"><pre class="plain"></pre></article>';
    content.querySelector('pre').textContent = text;
  }

  /* ---------- PowerPoint ---------- */
  async function showPptx(buf) {
    var n = await PptxView.render(buf, content, function (i, total) {
      $('loadingText').textContent = 'Slayt ' + i + ' / ' + total;
    });
    if (!n) content.innerHTML = '<div class="error">Sunuda slayt bulunamadı.</div>';
  }
  function showPpt(u8) {
    var slides = Legacy.readPpt(u8);
    var html = '<div class="note">Eski PowerPoint (.ppt) biçimi: yalnızca slayt metinleri gösteriliyor.</div><div class="deck">';
    if (!slides.length) html += '<div class="textSlide">Metin bulunamadı.</div>';
    slides.forEach(function (s, i) {
      html += '<div class="slideNo">Slayt ' + (i + 1) + ' / ' + slides.length + '</div><div class="textSlide">' +
        s.map(function (t, j) { return j === 0 ? '<span class="first">' + esc(t) + '</span>' : esc(t); }).join('\n') + '</div>';
    });
    content.innerHTML = html + '</div>';
  }

  /* ---------- Excel (görüntüleme + düzenleme) ---------- */
  var X = { wb: null, names: [], sheet: 0, edit: false, dirty: false, name: '', uri: null, csvFS: ',' };

  function fileFormat(name) {
    var ext = (name.split('.').pop() || '').toLowerCase();
    if (ext === 'xls') return { bt: 'biff8', ext: 'xls', mime: 'application/vnd.ms-excel' };
    if (ext === 'csv' || ext === 'tsv') return { bt: 'csv', ext: ext, mime: 'text/csv' };
    if (ext === 'ods') return { bt: 'ods', ext: 'ods', mime: 'application/vnd.oasis.opendocument.spreadsheet' };
    return { bt: 'xlsx', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }

  function showWorkbook(wb, name, uri) {
    X.book = null;
    X.wb = wb; X.name = name || 'tablo.xlsx'; X.uri = uri; X.edit = false; X.dirty = false;
    var names = wb.SheetNames.filter(function (n, i) {
      var meta = wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i];
      return !(meta && meta.Hidden);
    });
    if (!names.length) names = wb.SheetNames.slice();
    X.names = names;
    tabs.innerHTML = '';
    names.forEach(function (n, i) {
      var b = document.createElement('button');
      b.textContent = sheetLabel(n, i);
      b.onclick = function () { selectSheet(i); };
      tabs.appendChild(b);
    });
    tabs.hidden = names.length < 2;
    selectSheet(0);
    if (isAndroid) Android.setEditable(true);
  }
  function selectSheet(i) {
    if (X.book) return engSelect(i);
    X.sheet = i;
    Array.prototype.forEach.call(tabs.children, function (b, j) { b.className = i === j ? 'on' : ''; });
    renderSheet(X.wb.Sheets[X.names[i]]);
    window.scrollTo(0, 0);
  }
  function currentSheet() { return X.wb.Sheets[X.names[X.sheet]]; }

  function cellText(cell) {
    if (!cell) return '';
    var txt;
    try { txt = cell.w != null ? cell.w : XLSX.utils.format_cell(cell); } catch (e) { txt = cell.v; }
    if (cell.v == null && cell.f) txt = '=' + cell.f;
    if (cell.t === 'e') txt = cell.w || '#HATA';
    return txt == null ? '' : txt;
  }
  function cellClass(cell, txt) {
    var cls = '';
    if (cell && cell.t === 'n') cls = 'n';
    if (typeof txt === 'string' && txt.indexOf('\n') >= 0) cls += ' wrap';
    return cls;
  }

  var ROW_H = 26, BUF = 80, VIRTUAL_MIN = 300;
  var EMPTY_SHEET = 'Bu sayfa boş. Veri girmek için ' + (isAndroid && !Android.web ? 'üstteki <b>Düzenle</b> düğmesine' : 'sağ üstteki <b>⋮</b> menüsünden <b>Düzenle</b> seçeneğine') + ' basın.';
  // Sayfa adları: denetim karakterli, bozuk ya da çok uzun adlar yerine "Sayfa N" göster
  function sheetLabel(n, i) {
    n = n == null ? '' : String(n);
    if (!n.trim() || n.length > 31 || /[\u0000-\u001f\u007f-\u009f\ufffd\ud800-\udfff]/.test(n)) return 'Sayfa ' + (i + 1);
    return n;
  }

  // Tek bir kaydırma dinleyicisi; o an gösterilen sayfanın güncelleyicisini çağırır
  var vTick = false;
  function onViewChange() {
    if (vTick || !X.vUpdate) return;
    vTick = true;
    requestAnimationFrame(function () { vTick = false; if (X.vUpdate) X.vUpdate(); });
  }
  window.addEventListener('scroll', onViewChange, { passive: true });
  window.addEventListener('resize', onViewChange);
  if (window.visualViewport) {
    visualViewport.addEventListener('scroll', onViewChange);
    visualViewport.addEventListener('resize', onViewChange);
  }

  function renderSheet(ws) {
    X.vUpdate = null;
    if (!ws) return;
    if (!ws['!ref']) {
      if (!X.edit) { content.className = ''; content.innerHTML = '<div class="error" style="color:#4a5568">' + EMPTY_SHEET + '</div>'; return; }
      ws['!ref'] = 'A1';
    }
    var range = XLSX.utils.decode_range(ws['!ref']);
    // Gerçekte dolu son satır/sütunu bul (bazı dosyalarda !ref çok büyük olur)
    var maxR = range.s.r, maxC = range.s.c;
    Object.keys(ws).forEach(function (k) {
      if (k.charAt(0) === '!') return;
      var c = XLSX.utils.decode_cell(k);
      if ((ws[k].v != null && ws[k].v !== '') || ws[k].f) { if (c.r > maxR) maxR = c.r; if (c.c > maxC) maxC = c.c; }
    });
    (ws['!merges'] || []).forEach(function (m) { if (m.e.r > maxR) maxR = m.e.r; if (m.e.c > maxC) maxC = m.e.c; });
    range.e.r = Math.min(range.e.r, maxR); range.e.c = Math.min(range.e.c, maxC);
    if (X.edit) { // düzenlerken yeni veri girilebilsin diye boş satır/sütun ekle
      range.s.r = 0; range.s.c = 0;
      range.e.r = Math.max(range.e.r + 20, 19); range.e.c = Math.max(range.e.c + 4, 7);
    }

    var cols = ws['!cols'] || [], rows = ws['!rows'] || [];
    var colList = [], rowList = [];
    for (var c = range.s.c; c <= range.e.c; c++) if (!(cols[c] && cols[c].hidden)) colList.push(c);
    for (var r = range.s.r; r <= range.e.r; r++) if (!(rows[r] && rows[r].hidden)) rowList.push(r);
    var rowIndex = {}; rowList.forEach(function (r, i) { rowIndex[r] = i; });
    X.rowList = rowList; X.rowIndex = rowIndex;

    var anchor = {}, coveredBy = {};
    (ws['!merges'] || []).forEach(function (m) {
      anchor[m.s.r + ':' + m.s.c] = m;
      for (var r = m.s.r; r <= m.e.r; r++) for (var c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) coveredBy[r + ':' + c] = m;
    });

    // Sabit sütun genişlikleri (kaydırırken tablo zıplamasın)
    var sample = Math.min(rowList.length, 300);
    var widths = colList.map(function (c) {
      var w = cols[c] && (cols[c].wpx || (cols[c].wch ? cols[c].wch * 7 + 5 : 0));
      if (!w) {
        var len = 0;
        for (var i = 0; i < sample; i++) {
          var cell = ws[XLSX.utils.encode_cell({ r: rowList[i], c: c })];
          if (cell) { var t = String(cellText(cell)); if (t.length > len) len = t.length; }
        }
        w = len * 7.5 + 14;
      }
      return Math.round(Math.min(Math.max(w, X.edit ? 80 : 48), 340));
    });
    var tableW = 46 + widths.reduce(function (a, b) { return a + b; }, 0);

    var n = rowList.length, virtual = n > VIRTUAL_MIN;
    content.className = X.edit ? 'editing' : '';
    content.innerHTML = (X.edit ? '<div class="editNote">✎ Düzenleme modu: değiştirmek istediğiniz hücreye dokunun. Bitirince üstteki <b>Kaydet</b> düğmesine basın. Formül sonuçları dosya Excel\'de açılınca yeniden hesaplanır.</div>' : '') +
      '<div class="sheetWrap"><table class="grid fixed" style="width:' + tableW + 'px"><colgroup><col style="width:46px">' +
      widths.map(function (w) { return '<col style="width:' + w + 'px">'; }).join('') + '</colgroup><thead></thead><tbody></tbody></table></div>';
    var thead = content.querySelector('thead'), tbody = content.querySelector('tbody');
    thead.innerHTML = '<tr><th class="corner rh"></th>' + colList.map(function (c) { return '<th>' + XLSX.utils.encode_col(c) + '</th>'; }).join('') + '</tr>';

    function visibleSpan(list, from, to) { // list içinde [from,to] aralığına düşen öğe sayısı
      var k = 0; for (var i = 0; i < list.length; i++) if (list[i] >= from && list[i] <= to) k++; return k;
    }
    function rowsHtml(a, b) {
      var out = '';
      for (var i = a; i < b; i++) {
        var r = rowList[i];
        out += '<tr><th class="rh">' + (r + 1) + '</th>';
        for (var j = 0; j < colList.length; j++) {
          var c = colList[j], key = r + ':' + c, m = anchor[key], attrs = '';
          if (!m && coveredBy[key]) {
            var cm = coveredBy[key];
            // birleşik hücrenin başı pencerenin üstünde kaldıysa, pencerenin ilk satırında yeniden çiz
            var firstCol = colList.filter(function (x) { return x >= cm.s.c; })[0];
            if (i === a && r > cm.s.r && c === firstCol) { m = cm; } else continue;
          }
          var ref, cell;
          if (m) {
            ref = XLSX.utils.encode_cell({ r: m.s.r, c: m.s.c });
            var rs = 0; for (var k = i; k < b && rowList[k] <= m.e.r; k++) rs++;
            var cs = visibleSpan(colList, m.s.c, m.e.c);
            if (rs > 1) attrs += ' rowspan="' + rs + '"';
            if (cs > 1) attrs += ' colspan="' + cs + '"';
          } else {
            ref = XLSX.utils.encode_cell({ r: r, c: c });
          }
          cell = ws[ref];
          var txt = cellText(cell), cls = cellClass(cell, txt);
          if (cell && cell._edited) cls += ' edited';
          if (X.hit === ref) cls += ' hit';
          out += '<td data-a="' + ref + '"' + attrs + (cls ? ' class="' + cls.trim() + '"' : '') + '>' + esc(txt) + '</td>';
        }
        out += '</tr>';
      }
      return out;
    }
    function spacer(h) {
      return h > 0 ? '<tr class="sp" style="height:' + h + 'px"><td colspan="' + (colList.length + 1) + '"></td></tr>' : '';
    }

    var win = { a: -1, b: -1 };
    function update(force) {
      var top = tbody.getBoundingClientRect().top + window.scrollY;
      var vv = window.visualViewport;
      var viewTop = vv ? vv.pageTop : window.scrollY, viewH = vv ? vv.height : window.innerHeight;
      var first = Math.max(0, Math.floor((viewTop - top) / ROW_H)), last = Math.min(n, Math.ceil((viewTop + viewH - top) / ROW_H));
      if (!force && win.a >= 0 && (first >= win.a + 10 || win.a === 0) && (last <= win.b - 10 || win.b === n)) return;
      var a = Math.max(0, first - BUF), b = Math.min(n, Math.max(last, first) + BUF);
      if (b <= a) b = Math.min(n, a + BUF);
      tbody.innerHTML = spacer(a * ROW_H) + rowsHtml(a, b) + spacer((n - b) * ROW_H);
      win.a = a; win.b = b;
    }

    if (virtual) {
      X.vUpdate = function () { update(false); };
      X.vRefresh = function () { update(true); };
      update(true);
    } else {
      X.vRefresh = function () { tbody.innerHTML = rowsHtml(0, n); };
      tbody.innerHTML = rowsHtml(0, n);
    }
    X.tbody = tbody;
    X.renderAll = function () { X.vUpdate = null; tbody.innerHTML = rowsHtml(0, Math.min(n, 20000)); };

    tbody.onclick = function (e) {
      if (!X.edit) return;
      var td = e.target.closest ? e.target.closest('td') : null;
      if (!td || !td.dataset.a) return;
      var old = content.querySelector('td.sel'); if (old) old.classList.remove('sel');
      td.classList.add('sel');
      var cell = ws[td.dataset.a], val = '';
      if (cell) {
        if (cell.f) val = '=' + cell.f;
        else if (cell.t === 'n') val = String(cell.v).replace('.', ',');
        else if (cell.t === 'b') val = cell.v ? 'DOĞRU' : 'YANLIŞ';
        else val = cell.v == null ? '' : String(cell.w != null && cell.t !== 's' ? cell.w : cell.v);
      }
      if (isAndroid) Android.editCell(td.dataset.a, val);
      else { var v = prompt('Hücre ' + td.dataset.a, val); if (v !== null) window.onCellEdited(td.dataset.a, v); }
    };
  }

  /* ---------- Excel'de arama: tüm sayfalardaki tüm hücreler ---------- */
  var SR = { q: '', list: [], i: 0 };
  function goToCell(sheetIdx, ref) {
    if (sheetIdx !== X.sheet) selectSheet(sheetIdx);
    X.hit = ref;
    var a = parseA1(ref), idx = a ? X.rowIndex[a.r] : null;
    if (idx == null) return;
    var top = X.tbody.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(window.scrollX, Math.max(0, top + idx * ROW_H - 150));
    X.vRefresh();
    var td = content.querySelector('td[data-a="' + ref + '"]');
    if (td) td.scrollIntoView({ block: 'center', inline: 'center' });
  }
  window.appSearch = function (q, dir) {
    if (MODE.type === 'pdf') return pdfSearch(q, dir);
    if (X.book) return engSearch(q, dir);
    if (!X.wb) return null; // Excel dışı belgelerde WebView'in kendi araması kullanılır
    var prev = content.querySelector('td.hit'); if (prev) prev.classList.remove('hit');
    X.hit = null;
    if (!q) { SR.q = ''; SR.list = []; return ''; }
    var lq = q.toLocaleLowerCase('tr-TR');
    if (q !== SR.q) {
      SR.q = q; SR.list = []; SR.i = 0;
      X.names.forEach(function (nm, si) {
        var ws = X.wb.Sheets[nm], hits = [];
        Object.keys(ws).forEach(function (k) {
          if (k.charAt(0) === '!') return;
          var t = String(cellText(ws[k]));
          if (t && t.toLocaleLowerCase('tr-TR').indexOf(lq) >= 0) { var d = XLSX.utils.decode_cell(k); hits.push([d.r, d.c, k]); }
        });
        hits.sort(function (x, y) { return x[0] - y[0] || x[1] - y[1]; });
        hits.forEach(function (h) { SR.list.push([si, h[2]]); });
      });
      // geçerli sayfadan başla
      var startAt = 0;
      for (var i = 0; i < SR.list.length; i++) if (SR.list[i][0] >= X.sheet) { startAt = i; break; }
      SR.i = startAt;
    } else if (SR.list.length) {
      SR.i = (SR.i + (dir || 0) + SR.list.length) % SR.list.length;
    }
    if (!SR.list.length) return '0';
    var h = SR.list[SR.i];
    goToCell(h[0], h[1]);
    return (SR.i + 1) + '/' + SR.list.length;
  };

  // "12,5" / "1.234,56" / "12.5" / "-3" -> sayı; değilse null
  function parseNumber(s) {
    var t = s.trim();
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
    if (/^-?\d+,\d+$/.test(t)) return Number(t.replace(',', '.'));
    if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
    return null;
  }

  function setCell(ws, ref, val) {
    var old = ws[ref];
    if (val === '') { delete ws[ref]; return null; }
    var cell;
    if (val.charAt(0) === '=' && val.length > 1) {
      cell = { t: 'n', f: val.substring(1) };
    } else {
      var n = parseNumber(val);
      if (n !== null && isFinite(n)) {
        cell = { t: 'n', v: n };
        if (old && old.z) cell.z = old.z;
        try { cell.w = XLSX.SSF.format(cell.z || 'General', n); } catch (e) { cell.w = String(n); }
      } else {
        cell = { t: 's', v: val, w: val };
      }
    }
    if (old && old.s) cell.s = old.s;
    cell._edited = true;
    ws[ref] = cell;
    // Sayfa aralığını gerekirse genişlet
    var a = XLSX.utils.decode_cell(ref);
    var r = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: a.r, c: a.c }, e: { r: a.r, c: a.c } };
    r.s.r = Math.min(r.s.r, a.r); r.s.c = Math.min(r.s.c, a.c);
    r.e.r = Math.max(r.e.r, a.r); r.e.c = Math.max(r.e.c, a.c);
    ws['!ref'] = XLSX.utils.encode_range(r);
    return cell;
  }

  window.setEditMode = function (on) {
    if (!X.wb) { if (on && DOC.editKind && !DOC.ed) docEditStart(); return; }
    X.edit = !!on;
    var y = window.scrollY, x = window.scrollX;
    if (X.book) renderEngineSheet(); else renderSheet(currentSheet());
    window.scrollTo(x, y);
  };

  window.onCellEdited = function (ref, val) {
    if (X.book) return engEdited(ref, val);
    var ws = currentSheet();
    var cell = setCell(ws, ref, String(val));
    var td = content.querySelector('td[data-a="' + ref + '"]');
    if (td) {
      var txt = cellText(cell);
      td.textContent = txt;
      td.className = (cellClass(cell, txt) + ' edited sel').trim();
    }
    X.dirty = true;
    if (isAndroid) Android.setDirty(true);
  };

  function bytesToB64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  window.saveWorkbook = function () {
    if (!X.wb) { if (DOC.ed) docEditSave(); return; }
    if (X.book) return engSave();
    try {
      var fmt = fileFormat(X.name), b64;
      if (fmt.bt === 'csv') {
        var csv = XLSX.utils.sheet_to_csv(currentSheet(), { FS: X.csvFS });
        b64 = bytesToB64(encodeText(csv, X.csvFmt || { enc: 'utf-8-bom', eol: '\r\n' }));
      } else {
        b64 = XLSX.write(X.wb, { bookType: fmt.bt, type: 'base64', cellStyles: true, compression: true });
      }
      var base = X.name.replace(/\.[^.]+$/, '').replace(/ \(düzenlendi\)$/, '');
      var suggested = base + ' (düzenlendi).' + fmt.ext;
      if (isAndroid) Android.saveFile(b64, suggested, fmt.mime);
      else {
        window.__lastSave = { b64: b64, name: suggested };
        window.onSaved();
      }
    } catch (e) {
      alert('Kaydedilemedi: ' + (e.message || e));
    }
  };

  window.onSaved = function (newUri, newName) {
    if (!X.wb && DOC.ed) return docEditDone(newUri, newName);
    X.dirty = false;
    if (newName) { X.name = newName; X.uri = newUri; addRecent(newName, newUri, 'excel'); }
    if (X.book) {
      X.edited = {};
      Array.prototype.forEach.call(content.querySelectorAll('td.edited'), function (td) { td.classList.remove('edited'); });
      return;
    }
    Object.keys(X.wb.Sheets).forEach(function (n) {
      var ws = X.wb.Sheets[n];
      Object.keys(ws).forEach(function (k) { if (k.charAt(0) !== '!' && ws[k]) delete ws[k]._edited; });
    });
    Array.prototype.forEach.call(content.querySelectorAll('td.edited'), function (td) { td.classList.remove('edited'); });
  };

  /* ======================================================================
     Faz 2: GridCraft motoru (WebAssembly). Biçimli görünüm, formül hesaplama,
     grafikler, biçimleri koruyarak kaydetme. Motor yüklenemezse SheetJS'e dönülür.
     ====================================================================== */
  var ENG = { mod: null, failed: false };
  function engineModule() {
    if (ENG.mod) return ENG.mod;
    ENG.mod = import('./grid/reader_grid.js').then(function (m) {
      return m.default({ module_or_path: 'grid/reader_grid_bg.wasm' }).then(function () { return m; });
    });
    return ENG.mod;
  }
  // Motor sayıları İngilizce ayraçlarla biçimler; Türkçeye çevir (1,234.5 -> 1.234,5)
  function trNum(t) {
    if (!/^[^\d]{0,4}-?\d[\d,]*(\.\d+)?[^\d]{0,4}$/.test(t)) return t;
    return t.replace(/[,.]/g, function (ch) { return ch === ',' ? '.' : ','; });
  }
  function colName(c) { var s = ''; c++; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = (c - m - 1) / 26; } return s; }
  function a1(r, c) { return colName(c) + (r + 1); }
  function parseA1(ref) {
    var m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m) return null;
    var c = 0; for (var i = 0; i < m[1].length; i++) c = c * 26 + (m[1].charCodeAt(i) - 64);
    return { r: +m[2] - 1, c: c - 1 };
  }

  // Motorla açmayı dener; olmazsa false döner (SheetJS yolu devam eder).
  async function tryEngine(name, u8, type, uri) {
    if (ENG.failed || typeof WebAssembly === 'undefined') return false;
    var m;
    try {
      $('loadingText').textContent = 'Hesap tablosu motoru yükleniyor…';
      m = await engineModule();
    } catch (e) { console.warn('motor yüklenemedi', e); ENG.failed = true; return false; }
    var bytes = u8, fname = name;
    if (type === 'csv') { // Türkçe ANSI/UTF-16 metinleri UTF-8'e çevir
      bytes = new TextEncoder().encode(decodeText(u8).replace(/^﻿/, ''));
      if (!/\.(csv|tsv)$/i.test(fname)) fname += '.csv';
    }
    var book;
    try { book = new m.Book(fname, bytes); }
    catch (e) { console.warn('motor açamadı', e); return false; }
    showBook(book, name, uri);
    return true;
  }

  function showBook(book, name, uri) {
    X.book = book; X.wb = { engine: true };
    X.name = name || 'tablo.xlsx'; X.uri = uri; X.edit = false; X.dirty = false;
    X.info = JSON.parse(book.info());
    X.sheetIdx = []; X.names = [];
    X.info.forEach(function (s) { if (!s.hidden) { X.sheetIdx.push(s.i); X.names.push(s.name); } });
    if (!X.names.length) X.info.forEach(function (s) { X.sheetIdx.push(s.i); X.names.push(s.name); });
    X.css = {}; X.edited = {};
    tabs.innerHTML = '';
    X.names.forEach(function (n, i) {
      var b = document.createElement('button');
      b.textContent = sheetLabel(n, i);
      b.onclick = function () { selectSheet(i); };
      tabs.appendChild(b);
    });
    tabs.hidden = X.names.length < 2;
    selectSheet(0);
    if (isAndroid) Android.setEditable(true);
  }

  // Satır verisi önbelleği (256'lık parçalar)
  var CH = 256;
  function engCache() { return X.cache || (X.cache = {}); }
  function engRow(si, r, c0, c1) {
    var k = Math.floor(r / CH), cache = engCache(), chunk = cache[k];
    if (!chunk) {
      chunk = cache[k] = {};
      var data = JSON.parse(X.book.rows(si, k * CH, k * CH + CH - 1, c0, c1)), need = [];
      data.forEach(function (row) {
        var m = {};
        row[1].forEach(function (cell) { if (cell[3]) cell[1] = trNum(cell[1]); m[cell[0]] = cell; if (cell[2] && X.css[cell[2]] == null) need.push(cell[2]); });
        chunk[row[0]] = m;
      });
      if (need.length) {
        var uniq = need.filter(function (v, i) { return need.indexOf(v) === i; });
        var got = JSON.parse(X.book.styles(new Uint32Array(uniq)));
        uniq.forEach(function (id) { X.css[id] = got[id] || ''; });
      }
    }
    return chunk[r] || null;
  }

  function engSelect(i) {
    X.sheet = i;
    Array.prototype.forEach.call(tabs.children, function (b, j) { b.className = i === j ? 'on' : ''; });
    X.cache = {};
    renderEngineSheet();
    window.scrollTo(0, 0);
  }

  function renderEngineSheet() {
    X.vUpdate = null;
    var si = X.sheetIdx[X.sheet], s = X.info[si];
    var drawings = (s.charts || s.images) ? JSON.parse(X.book.drawings(si)) : [];
    if (s.empty && !drawings.length && !X.edit) {
      content.className = '';
      content.innerHTML = '<div class="error" style="color:#4a5568">' + EMPTY_SHEET + '</div>';
      return;
    }
    var r0 = s.empty ? 0 : s.r0, c0 = s.empty ? 0 : s.c0, r1 = s.empty ? 0 : s.r1, c1 = s.empty ? 0 : s.c1;
    drawings.forEach(function (d) { // grafikler veri alanının dışında olabilir: görünür alanı genişlet
      r1 = Math.max(r1, d.row + Math.ceil((d.dy + d.h) / 20) + 1);
      c1 = Math.max(c1, d.col + Math.ceil((d.dx + d.w) / 64));
      r0 = Math.min(r0, d.row); c0 = Math.min(c0, d.col);
    });
    if (X.edit) { r0 = 0; c0 = 0; r1 = Math.max(r1 + 20, 19); c1 = Math.max(c1 + 4, 7); }
    var hidden = {};
    (s.hiddenRows || []).forEach(function (h) { for (var r = h[0]; r <= h[1] && r - h[0] < 2e6; r++) hidden[r] = 1; });
    var colList = [], rowList = [], widths = [];
    for (var c = c0; c <= c1; c++) {
      var w = s.widths[c];
      if (w === 0) continue;
      colList.push(c);
      widths.push(Math.round(Math.min(Math.max(w || 64, X.edit ? 60 : 24), 600)));
    }
    for (var r = r0; r <= r1; r++) if (!hidden[r]) rowList.push(r);
    var rowIndex = {}; rowList.forEach(function (r, i) { rowIndex[r] = i; });
    X.rowList = rowList; X.rowIndex = rowIndex;
    // Dosyadaki genişlik metni kesiyorsa, ilk satırlara bakarak genişlet (en fazla 340px)
    var mergedStart = {};
    (s.merges || []).forEach(function (m) { if (m[3] > m[1]) mergedStart[m[0] + ':' + m[1]] = 1; });
    var longest = {}, sampleN = Math.min(rowList.length, 300);
    for (var si2 = 0; si2 < sampleN; si2++) {
      var rr0 = rowList[si2], rowData = engRow(X.sheetIdx[X.sheet], rr0, colList[0], colList[colList.length - 1]);
      if (!rowData) continue;
      for (var cc0 in rowData) {
        if (mergedStart[rr0 + ':' + cc0]) continue;
        var tl = String(rowData[cc0][1]).split(String.fromCharCode(10))[0].length;
        if (tl > (longest[cc0] || 0)) longest[cc0] = tl;
      }
    }
    widths = widths.map(function (w, j) {
      var need = Math.min(Math.round((longest[colList[j]] || 0) * 7.2 + 14), 340);
      return Math.max(w, need);
    });

    var anchor = {}, coveredBy = {};
    (s.merges || []).forEach(function (m) {
      var mm = { s: { r: m[0], c: m[1] }, e: { r: m[2], c: m[3] } };
      anchor[m[0] + ':' + m[1]] = mm;
      for (var r = m[0]; r <= m[2] && r - m[0] < 5000; r++) for (var c = m[1]; c <= m[3] && c - m[1] < 500; c++) if (r !== m[0] || c !== m[1]) coveredBy[r + ':' + c] = mm;
    });
    var cA = colList[0], cB = colList[colList.length - 1];

    var tableW = 46 + widths.reduce(function (a, b) { return a + b; }, 0);
    var n = rowList.length, virtual = n > VIRTUAL_MIN;
    content.className = X.edit ? 'editing' : '';
    content.innerHTML = (X.edit ? '<div class="editNote">✎ Düzenleme modu: hücreye dokunun. Formüller (ör. <b>=SUM(B2:B9)</b>) hemen hesaplanır. Bitirince üstteki <b>Kaydet</b> düğmesine basın; renkler ve biçimler korunur.</div>' : '') +
      '<div class="sheetWrap"><table class="grid fixed eng" style="width:' + tableW + 'px"><colgroup><col style="width:46px">' +
      widths.map(function (w) { return '<col style="width:' + w + 'px">'; }).join('') + '</colgroup><thead></thead><tbody></tbody></table></div>';
    var wrap = content.querySelector('.sheetWrap'), thead = content.querySelector('thead'), tbody = content.querySelector('tbody');
    thead.innerHTML = '<tr><th class="corner rh"></th>' + colList.map(function (c) { return '<th>' + colName(c) + '</th>'; }).join('') + '</tr>';
    var edited = X.edited[si] || {};

    function visibleSpan(list, from, to) { var k = 0; for (var i = 0; i < list.length; i++) if (list[i] >= from && list[i] <= to) k++; return k; }
    function rowsHtml(a, b) {
      var out = '';
      for (var i = a; i < b; i++) {
        var r = rowList[i], data = engRow(si, r, cA, cB);
        out += '<tr><th class="rh">' + (r + 1) + '</th>';
        for (var j = 0; j < colList.length; j++) {
          var c = colList[j], key = r + ':' + c, m = anchor[key], attrs = '', rr = r, cc = c;
          if (!m && coveredBy[key]) {
            var cm = coveredBy[key];
            var firstCol = colList.filter(function (x) { return x >= cm.s.c; })[0];
            if (i === a && r > cm.s.r && c === firstCol) { m = cm; } else continue;
          }
          if (m) {
            rr = m.s.r; cc = m.s.c;
            var rs = 0; for (var k = i; k < b && rowList[k] <= m.e.r; k++) rs++;
            var cs = visibleSpan(colList, m.s.c, m.e.c);
            if (rs > 1) attrs += ' rowspan="' + rs + '"';
            if (cs > 1) attrs += ' colspan="' + cs + '"';
          }
          var d = (rr === r ? data : engRow(si, rr, cA, cB));
          var cell = d && d[cc], txt = cell ? cell[1] : '', css = cell && cell[2] ? X.css[cell[2]] : '';
          var ref = a1(rr, cc), cls = '';
          if (cell && cell[3]) cls = 'n';
          if (txt.indexOf('\n') >= 0) cls += ' wrap';
          if (edited[ref]) cls += ' edited';
          if (X.hit === ref) cls += ' hit';
          out += '<td data-a="' + ref + '"' + attrs + (cls ? ' class="' + cls.trim() + '"' : '') + (css ? ' style="' + css + '"' : '') + '>' + esc(txt) + '</td>';
        }
        out += '</tr>';
      }
      return out;
    }
    function spacer(h) { return h > 0 ? '<tr class="sp" style="height:' + h + 'px"><td colspan="' + (colList.length + 1) + '"></td></tr>' : ''; }
    var win = { a: -1, b: -1 };
    function update(force) {
      var top = tbody.getBoundingClientRect().top + window.scrollY;
      var vv = window.visualViewport;
      var viewTop = vv ? vv.pageTop : window.scrollY, viewH = vv ? vv.height : window.innerHeight;
      var first = Math.max(0, Math.floor((viewTop - top) / ROW_H)), last = Math.min(n, Math.ceil((viewTop + viewH - top) / ROW_H));
      if (!force && win.a >= 0 && (first >= win.a + 10 || win.a === 0) && (last <= win.b - 10 || win.b === n)) return;
      var a = Math.max(0, first - BUF), b = Math.min(n, Math.max(last, first) + BUF);
      if (b <= a) b = Math.min(n, a + BUF);
      tbody.innerHTML = spacer(a * ROW_H) + rowsHtml(a, b) + spacer((n - b) * ROW_H);
      win.a = a; win.b = b;
    }
    if (virtual) {
      X.vUpdate = function () { update(false); };
      X.vRefresh = function () { update(true); };
      update(true);
    } else {
      X.vRefresh = function () { tbody.innerHTML = rowsHtml(0, n); };
      tbody.innerHTML = rowsHtml(0, n);
    }
    X.tbody = tbody;
    X.renderAll = function () { X.vUpdate = null; tbody.innerHTML = rowsHtml(0, Math.min(n, 20000)); };

    // Grafikler ve resimler: hücre konumuna göre ızgaranın üstüne yerleşir
    if (drawings.length) {
      var colX = {}, x = 46; colList.forEach(function (c, j) { colX[c] = x; x += widths[j]; });
      var headH = thead.getBoundingClientRect().height || 24;
      var layer = document.createElement('div');
      layer.className = 'drawLayer';
      drawings.forEach(function (d) {
        var left = (colX[d.col] != null ? colX[d.col] : 46) + d.dx;
        var ri = rowIndex[d.row]; if (ri == null) { ri = 0; for (var k = 0; k < rowList.length && rowList[k] < d.row; k++) ri = k + 1; }
        var top = headH + ri * ROW_H + d.dy;
        var box = document.createElement('div');
        box.className = 'drawing';
        box.style.cssText = 'left:' + left + 'px;top:' + top + 'px;width:' + d.w + 'px;height:' + d.h + 'px';
        if (d.svg) box.replaceChildren(ReaderFilter.drawing(d.svg));
        else if (d.img) { var im = new Image(); im.src = d.img; im.alt = ''; box.appendChild(im); }
        layer.appendChild(box);
      });
      wrap.appendChild(layer);
    }

    tbody.onclick = function (e) {
      if (!X.edit) return;
      var td = e.target.closest ? e.target.closest('td') : null;
      if (!td || !td.dataset.a) return;
      var old = content.querySelector('td.sel'); if (old) old.classList.remove('sel');
      td.classList.add('sel');
      var p = parseA1(td.dataset.a), val = p ? X.book.edit_text(si, p.r, p.c) : '';
      if (/^-?\d+\.\d+$/.test(val)) val = val.replace('.', ','); // Türkçe ondalık
      if (isAndroid) Android.editCell(td.dataset.a, val);
      else { var v = prompt('Hücre ' + td.dataset.a, val); if (v !== null) window.onCellEdited(td.dataset.a, v); }
    };
  }

  function engEdited(ref, val) {
    var si = X.sheetIdx[X.sheet], p = parseA1(ref);
    if (!p) return;
    var input = String(val);
    if (input.charAt(0) !== '=') {
      var num = parseNumber(input);
      if (num !== null && isFinite(num)) input = String(num);
      else if (/^doğru$/i.test(input.trim())) input = 'TRUE';
      else if (/^yanlış$/i.test(input.trim())) input = 'FALSE';
    }
    try { X.book.set_cell(si, p.r, p.c, input); }
    catch (e) { alert('Hücreye yazılamadı: ' + (e.message || e)); return; }
    (X.edited[si] || (X.edited[si] = {}))[ref] = 1;
    X.cache = {};
    var info = JSON.parse(X.book.info()); X.info = info; // dolu alan büyümüş olabilir
    var y = window.scrollY, x = window.scrollX;
    renderEngineSheet();
    window.scrollTo(x, y);
    if (X.vRefresh) X.vRefresh();
    var td = content.querySelector('td[data-a="' + ref + '"]'); if (td) td.classList.add('sel');
    X.dirty = true;
    if (isAndroid) Android.setDirty(true);
  }

  function engSave() {
    var ext = (X.name.split('.').pop() || '').toLowerCase();
    var outExt = /^(xlsx|xlsm|csv|tsv)$/.test(ext) ? ext : 'xlsx';
    var base = X.name.replace(/\.[^.]+$/, '').replace(/ \(düzenlendi\)$/, '');
    var suggested = base + ' (düzenlendi).' + outExt;
    var mime = outExt === 'csv' || outExt === 'tsv' ? 'text/csv'
      : outExt === 'xlsm' ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    try {
      var bytes = X.book.save(suggested);
      // Motor CSV'yi BOM'suz UTF-8 yazar: özgün kodlamaya (ör. Windows-1254) geri çevir
      if (outExt === 'csv' || outExt === 'tsv') bytes = encodeText(new TextDecoder().decode(bytes), X.csvFmt || { enc: 'utf-8-bom', eol: '\r\n' });
      var b64 = bytesToB64(bytes);
      if (isAndroid) Android.saveFile(b64, suggested, mime);
      else { window.__lastSave = { b64: b64, name: suggested }; window.onSaved(); }
    } catch (e) { alert('Kaydedilemedi: ' + (e.message || e)); }
  }

  var ESR = { q: '', list: [], i: 0 };
  function engSearch(q, dir) {
    var prev = content.querySelector('td.hit'); if (prev) prev.classList.remove('hit');
    X.hit = null;
    if (!q) { ESR.q = ''; ESR.list = []; return ''; }
    if (q !== ESR.q) {
      ESR.q = q; ESR.i = 0;
      ESR.list = JSON.parse(X.book.find(q)).map(function (h) { return [X.sheetIdx.indexOf(h[0]), a1(h[1], h[2])]; })
        .filter(function (h) { return h[0] >= 0; });
      for (var i = 0; i < ESR.list.length; i++) if (ESR.list[i][0] >= X.sheet) { ESR.i = i; break; }
    } else if (ESR.list.length) {
      ESR.i = (ESR.i + (dir || 0) + ESR.list.length) % ESR.list.length;
    }
    if (!ESR.list.length) return '0';
    var h = ESR.list[ESR.i];
    goToCell(h[0], h[1]);
    return (ESR.i + 1) + '/' + ESR.list.length + (ESR.list.length >= 5000 ? '+' : '');
  }

  /* ======================================================================
     Faz 1: PDF, sayfa sayacı, içindekiler, yazdırma, sunum modu
     ====================================================================== */
  var MODE = { present: /present=1/.test(location.search), type: null };
  var vv = window.visualViewport;
  function viewTop() { return vv ? vv.pageTop : window.scrollY; }
  function viewH() { return vv ? vv.height : window.innerHeight; }
  function docTop(el) { return el.getBoundingClientRect().top + window.scrollY; }

  /* ---------- PDF (Android'in yerleşik çizicisiyle, sayfa sayfa resim) ---------- */
  var P = { info: null, pages: [], texts: null, loadingTexts: false, W: 1760 };
  var READ_MODE = /read=1/.test(location.search);
  var WENG = { mod: null, failed: false };
  async function tryWord(u8) {
    if (WENG.failed || typeof WebAssembly === 'undefined') return false;
    var m;
    try {
      $('loadingText').textContent = 'Sayfa düzeni motoru yükleniyor…';
      if (!WENG.mod) WENG.mod = import('./word/reader_word.js').then(function (mm) {
        return mm.default({ module_or_path: 'word/reader_word_bg.wasm' }).then(function () { return mm; });
      });
      m = await WENG.mod;
    } catch (e) { console.warn('Word motoru yüklenemedi', e); WENG.failed = true; return false; }
    $('loadingText').textContent = 'Sayfalar düzenleniyor…';
    await new Promise(function (r) { setTimeout(r, 30); }); // yazının ekrana çıkması için
    var wd;
    try { wd = new m.WordDoc(u8); } catch (e) { console.warn('WordCraft açamadı', e); return false; }
    if (!wd.pages()) return false;
    var sizes = JSON.parse(wd.sizes());
    P.word = wd; P.pdf = false;
    showPdf({ pages: sizes.length, sizes: sizes, text: true });
    return true;
  }
  // Web sürümü (iPhone): Android'in PDF çizicisi yok; hayro (WebAssembly) ile tarayıcıda çiz
  var PENG = { mod: null, failed: false };
  async function tryPdf(u8) {
    if (PENG.failed || typeof WebAssembly === 'undefined') return false;
    var m;
    try {
      $('loadingText').textContent = 'PDF motoru yükleniyor…';
      if (!PENG.mod) PENG.mod = import('./pdf/reader_pdf.js').then(function (mm) {
        return mm.default({ module_or_path: 'pdf/reader_pdf_bg.wasm' }).then(function () { return mm; });
      });
      m = await PENG.mod;
    } catch (e) { console.warn('PDF motoru yüklenemedi', e); PENG.failed = true; return false; }
    var d;
    try { d = new m.PdfDoc(u8); } catch (e) { throw new Error(e && e.message ? e.message : 'Bu PDF açılamadı.'); }
    if (!d.pages()) return false;
    var sizes = JSON.parse(d.sizes());
    P.word = { render: function (i, w, q) { return d.render(i, w, q); }, page_text: function (i) { return d.page_text(i); }, outline: function () { return '[]'; } };
    P.pdf = true;
    showPdf({ pages: sizes.length, sizes: sizes, text: true });
    return true;
  }
  function showPdf(info) {
    P.info = info; P.texts = null; P.cap = 0;
    var html = '<div class="pdfDoc">';
    for (var i = 0; i < info.pages; i++) {
      var s = info.sizes[i] || [612, 792];
      html += '<div class="pdfPage" data-i="' + i + '" style="aspect-ratio:' + s[0] + ' / ' + s[1] + '"><img alt="" decoding="async"><span class="pno">' + (i + 1) + '</span></div>';
    }
    content.innerHTML = html + '</div>';
    P.pages = Array.prototype.slice.call(content.querySelectorAll('.pdfPage'));
    var docW = content.querySelector('.pdfDoc').clientWidth || 880;
    P.W = Math.min(3000, Math.round(docW * 2));
    var near = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var img = e.target.firstChild;
        if (e.isIntersecting) { e.target._near = true; if (!img.getAttribute('src')) loadPage(e.target, P.W); }
        else e.target._near = false;
      });
    }, { rootMargin: '1500px 0px' });
    var far = new IntersectionObserver(function (entries) { // uzaktaki sayfaların belleğini bırak
      entries.forEach(function (e) {
        if (!e.isIntersecting) {
          var s0 = e.target.firstChild.getAttribute('src');
          if (s0 && s0.indexOf('blob:') === 0) URL.revokeObjectURL(s0);
          e.target.firstChild.removeAttribute('src'); e.target._w = 0;
        }
      });
    }, { rootMargin: '7000px 0px' });
    P.pages.forEach(function (p) { near.observe(p); far.observe(p); });
    // yakınlaştırınca ekrandaki sayfaları daha keskin yeniden çiz
    var t = 0;
    if (vv) vv.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var need = Math.min(P.cap || 3600, Math.round(docW * (window.devicePixelRatio || 2) * vv.scale * 1.1));
        P.pages.forEach(function (p) {
          if (p._near && need > (p._w || P.W) * 1.25) loadPage(p, need);
        });
      }, 350);
    });
  }
  function pdfSrc(page, w) { page._w = w; return '/pdf/page/' + page.dataset.i + '?w=' + w; }
  // Sayfa resmini yükle: PDF'te yerel sunucudan, Word'de WordCraft ile (sırayla, arayüzü kilitlemeden)
  var WQ = { list: [], busy: false };
  function loadPage(page, w) {
    if (!P.word) { page.firstChild.src = pdfSrc(page, w); return; }
    page._w = w;
    if (page._queued) return;
    page._queued = true;
    WQ.list.push(page);
    if (!WQ.busy) wordNext();
  }
  function wordNext() {
    var page = WQ.list.shift();
    if (!page) { WQ.busy = false; return; }
    WQ.busy = true;
    setTimeout(function () {
      page._queued = false;
      if (page._near !== false || page._print) {
        try {
          var img = page.firstChild, want = page._w;
          if (P.cap && !page._print) want = Math.min(want, P.cap);
          // PDF: önce hızlı bir ön izleme çiz, keskin hâlini sonra kuyruğa koy (taranmış sayfalar yavaş çizilir)
          var quick = P.pdf && !page._print && !img.getAttribute('src') && want > 1000;
          var w = quick ? 900 : want, t0 = Date.now();
          var jpg = P.word.render(+page.dataset.i, w, 82);
          var dt = Date.now() - t0;
          var url = URL.createObjectURL(new Blob([jpg], { type: 'image/jpeg' }));
          var old = img.getAttribute('src');
          img.src = url;
          if (old && old.indexOf('blob:') === 0) URL.revokeObjectURL(old);
          page._w = w;
          if (quick) {
            if (dt > 250 && !P.cap) P.cap = 1500; // ağır (resim) sayfalar: keskin çizimi sınırla
            var sharp = Math.min(want, P.cap || want);
            if (sharp > w) { page._w = sharp; page._queued = true; WQ.list.push(page); }
          }
        } catch (e) { console.warn('sayfa çizilemedi', e); }
      }
      wordNext();
    }, 0);
  }

  function loadPdfTexts(done) {
    if (P.texts) return done();
    if (P.word) {
      P.texts = [];
      for (var wi = 0; wi < P.info.pages; wi++) P.texts.push(P.word.page_text(wi).toLocaleLowerCase('tr-TR'));
      return done();
    }
    if (P.loadingTexts) return;
    P.loadingTexts = true;
    var texts = new Array(P.info.pages), i = 0;
    (function next() {
      if (i >= P.info.pages) { P.texts = texts; P.loadingTexts = false; return done(); }
      fetch('/pdf/text/' + i).then(function (r) { return r.ok ? r.text() : ''; }).catch(function () { return ''; })
        .then(function (t) { texts[i++] = (t || '').toLocaleLowerCase('tr-TR'); next(); });
    })();
  }
  var PS = { q: '', hits: [], i: 0 };
  function pdfSearch(q, dir) {
    content.querySelectorAll('.pdfPage.hitPage').forEach(function (p) { p.classList.remove('hitPage'); });
    if (!q) { PS.q = ''; return ''; }
    if (!P.info.text) return 'metin yok';
    if (!P.texts && P.word) loadPdfTexts(function () { });
    if (!P.texts) {
      loadPdfTexts(function () { if (isAndroid) Android.setSearchCount(pdfSearch(PS.pending || q, 0)); });
      PS.pending = q;
      return 'aranıyor…';
    }
    var lq = q.toLocaleLowerCase('tr-TR');
    if (q !== PS.q) {
      PS.q = q; PS.hits = []; PS.i = 0;
      P.texts.forEach(function (t, pi) {
        var from = 0, k;
        while ((k = t.indexOf(lq, from)) >= 0) { PS.hits.push(pi); from = k + lq.length; }
      });
    } else if (PS.hits.length) {
      PS.i = (PS.i + (dir || 0) + PS.hits.length) % PS.hits.length;
    }
    if (!PS.hits.length) return '0';
    var page = P.pages[PS.hits[PS.i]];
    page.classList.add('hitPage');
    page.scrollIntoView({ block: 'start' });
    return (PS.i + 1) + '/' + PS.hits.length + ' · s.' + (PS.hits[PS.i] + 1);
  }

  /* ---------- Sayfa sayacı (alt çubuk) ---------- */
  var lastCounter = '';
  function indexAtView(els) {
    var mid = viewTop() + viewH() * 0.35, lo = 0, hi = els.length - 1, ans = 0;
    while (lo <= hi) { // sayfalar alt alta sıralı: ikili arama
      var m = (lo + hi) >> 1;
      if (docTop(els[m]) <= mid) { ans = m; lo = m + 1; } else hi = m - 1;
    }
    return ans;
  }
  function fmtNum(n) { return n.toLocaleString('tr-TR'); }
  function updateCounter() {
    var txt = '';
    if (MODE.type === 'pdf' && P.pages.length) txt = 'Sayfa ' + (indexAtView(P.pages) + 1) + ' / ' + P.pages.length;
    else if (MODE.type === 'pptx') {
      var sl = content.querySelectorAll('.slide');
      if (sl.length) txt = 'Slayt ' + (indexAtView(sl) + 1) + ' / ' + sl.length;
    } else if (X.wb && X.tbody && X.rowList) {
      var i = Math.max(0, Math.floor((viewTop() - docTop(X.tbody)) / 26));
      var r = X.rowList[Math.min(i, X.rowList.length - 1)];
      txt = (X.names.length > 1 ? X.names[X.sheet] + ' · ' : '') + 'Satır ' + fmtNum((r || 0) + 1);
    } else if (MODE.type) {
      var h = document.documentElement.scrollHeight - viewH();
      txt = '%' + (h > 0 ? Math.min(100, Math.round(viewTop() / h * 100)) : 100);
    }
    if (txt !== lastCounter) { lastCounter = txt; if (isAndroid) Android.setPage(txt); }
  }
  var cTick = 0;
  function counterSoon() { clearTimeout(cTick); cTick = setTimeout(updateCounter, 150); }
  window.addEventListener('scroll', counterSoon, { passive: true });
  if (vv) vv.addEventListener('scroll', counterSoon);

  /* ---------- İçindekiler ---------- */
  var OUT = [];
  window.getOutline = function () {
    OUT = [];
    if (MODE.type === 'pdf' && P.word) {
      JSON.parse(P.word.outline()).forEach(function (h) { OUT.push({ t: h.t, el: P.pages[h.p], l: Math.min(h.l, 4) }); });
      if (!OUT.length) P.pages.forEach(function (p, i) { OUT.push({ t: 'Sayfa ' + (i + 1), el: p, l: 1 }); });
    } else if (MODE.type === 'pdf') {
      P.pages.forEach(function (p, i) { OUT.push({ t: 'Sayfa ' + (i + 1), el: p, l: 1 }); });
    } else if (MODE.type === 'pptx' || MODE.type === 'ppt') {
      var wraps = content.querySelectorAll('.slide, .textSlide');
      wraps.forEach(function (s, i) {
        var t = (s.innerText || s.textContent || '').trim().split('\n').filter(function (x) { return x.trim(); })[0] || '';
        OUT.push({ t: (i + 1) + '. ' + (t.length > 60 ? t.slice(0, 57) + '…' : t || '(başlıksız)'), el: s, l: 1 });
      });
    } else if (X.wb) {
      X.names.forEach(function (n, i) { OUT.push({ t: n, sheet: i, l: 1 }); });
    } else {
      content.querySelectorAll('h1, h2, h3, h4').forEach(function (h) {
        var t = h.textContent.trim();
        if (t) OUT.push({ t: t.length > 70 ? t.slice(0, 67) + '…' : t, el: h, l: +h.tagName.charAt(1) });
      });
    }
    return JSON.stringify(OUT.map(function (o) { return { t: o.t, l: o.l }; }));
  };
  window.goOutline = function (i) {
    var o = OUT[i];
    if (!o) return;
    if (o.sheet != null) { selectSheet(o.sheet); return; }
    if (o.el) o.el.scrollIntoView({ block: 'start' });
    counterSoon();
  };

  /* ---------- Yazdırma / PDF olarak kaydet ---------- */
  window.preparePrint = function () {
    loading(true, 'Yazdırmaya hazırlanıyor…');
    var waits = [];
    if (X.wb && X.renderAll) X.renderAll();
    if (MODE.type === 'pdf') {
      P.pages.slice(0, 400).forEach(function (p) {
        var img = p.firstChild;
        if (!img.getAttribute('src') || !img.complete) {
          if (!img.getAttribute('src')) { p._print = true; loadPage(p, P.W); }
          waits.push(new Promise(function (res) { img.onload = img.onerror = res; }));
        }
      });
    }
    var timeout = new Promise(function (res) { setTimeout(res, 25000); });
    Promise.race([Promise.all(waits), timeout]).then(function () {
      loading(false);
      if (isAndroid) Android.doPrint(); else window.print();
    });
  };

  /* ---------- Sunum modu (PowerPoint) ---------- */
  function setupPresentation() {
    var deck = content.querySelector('.deck');
    if (!deck) return;
    var badge = document.createElement('div');
    badge.className = 'presBadge';
    document.body.appendChild(badge);
    var slides = deck.querySelectorAll('.slideWrap');
    var hideT = 0;
    function cur() { return Math.round(deck.scrollLeft / deck.clientWidth); }
    function show() {
      badge.textContent = (cur() + 1) + ' / ' + slides.length;
      badge.style.opacity = 1; clearTimeout(hideT);
      hideT = setTimeout(function () { badge.style.opacity = 0; }, 1400);
    }
    function go(d) { deck.scrollTo({ left: (cur() + d) * deck.clientWidth, behavior: 'smooth' }); }
    deck.addEventListener('scroll', function () { clearTimeout(deck._t); deck._t = setTimeout(show, 120); }, { passive: true });
    deck.addEventListener('click', function (e) {
      var x = e.clientX / window.innerWidth;
      if (x < 0.3) go(-1); else if (x > 0.7) go(1); else show();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    });
    window.addEventListener('resize', function () { var c = cur(); setTimeout(function () { deck.scrollLeft = c * deck.clientWidth; }, 50); });
    show();
  }

  /* ---------- Belge gösterildikten sonra ---------- */
  function afterRender(type) {
    MODE.type = type;
    if (MODE.present) {
      if (type === 'pptx') setupPresentation();
      else if (isAndroid) Android.exitPresentation();
      return;
    }
    var hasOutline = type === 'pdf' || type === 'pptx' || type === 'ppt' || !!X.wb ||
      !!content.querySelector('h1, h2, h3, h4');
    if (isAndroid) {
      Android.setFeatures(type === 'pptx' && !!content.querySelector('.slide'), hasOutline);
      Android.rendered();
    }
    setTimeout(updateCounter, 400);
  }

  /* ---------- Başlat ---------- */
  function fmtSize(n) {
    if (!(n > 0)) return '';
    return n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  function start() {
    if (isAndroid && Android.web) { // web sürümü: dosya tarayıcının kendi deposundan (IndexedDB) gelir
      Android.load(function (name, buf) {
        if (!buf) return showError('Dosya bu cihazda bulunamadı. Ana ekrandan yeniden açın.');
        loading(true, 'Açılıyor… ' + fmtSize(buf.byteLength));
        openBuffer(name, buf, Android.getUri());
      });
    } else if (isAndroid) {
      var name = Android.getName() || 'dosya', uri = Android.getUri();
      fetch('/pdf/info', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (info) {
        if (!info) return openFile(name, uri);
        POS.key = uri ? 'pos:' + uri : null; POS.ready = false;
        DOC={name,uri,type:'pdf',u8:null};
        showPdf(info);
        editableFor('pdf');
        addRecent(name, uri, 'pdf');
        loading(false);
        if (!MODE.present) posRestore();
        afterRender('pdf');
      });
    } else { // tarayıcıda deneme
      loading(false);
      $('picker').hidden = false;
      $('fileInput').onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        loading(true);
        f.arrayBuffer().then(function (buf) { openBuffer(f.name, buf, 'test:' + f.name); });
      };
    }
  }
  function openFile(name, uri) {
    {
      fetch('/file', { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('Dosya okunamadı (' + r.status + ').');
        var size = +r.headers.get('X-File-Size');
        loading(true, 'Açılıyor… ' + fmtSize(size));
        if (size > 150 * 1048576) throw new Error('Dosya çok büyük (' + fmtSize(size) + '). Telefonda açılması bellek yetersizliğine yol açabilir.');
        return r.arrayBuffer();
      }).then(function (buf) {
        return openBuffer(name, buf, uri);
      }).catch(function (e) {
        var m = e && e.message ? e.message : String(e);
        if (/memory|allocation|RangeError/i.test(m)) m = 'Telefonun belleği bu dosya için yetersiz kaldı.';
        showError(m);
      });
    }
  }
  start();
})();
