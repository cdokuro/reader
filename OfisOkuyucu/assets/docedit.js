/* Küçük düzenlemeler: metin dosyaları, Word (.docx/.docm) paragrafları, PowerPoint (.pptx) metinleri.
   Dosyanın geri kalanına (biçimler, resimler, tablolar, düzen) dokunulmaz; yalnızca değiştirilen
   paragrafın metni yazılır. Word/PowerPoint için JSZip gerekir.
   DocEdit.start(kind, bytes, name, container) -> Promise<editor>
   editor.dirty(), editor.save() -> Promise<{bytes, name, mime}> */
(function () {
  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  var XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ser(doc) { return XML_DECL + new XMLSerializer().serializeToString(doc.documentElement); }

  // Paragraftaki metin parçaları (w:t / a:t)
  // (iç içe paragraflar — ör. metin kutusu — kendi paragraflarına aittir, dışarıda sayılmaz)
  function textNodes(p, ns) {
    return Array.prototype.filter.call(p.getElementsByTagNameNS(ns, 't'), function (t) {
      for (var a = t.parentNode; a; a = a.parentNode) if (a.localName === 'p' && a.namespaceURI === ns) return a === p;
      return false;
    });
  }
  // "ppt/slides/../notesSlides/x.xml" -> "ppt/notesSlides/x.xml"
  function normPath(p) {
    var out = [];
    p.split('/').forEach(function (s) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); });
    return out.join('/');
  }
  function paraText(p, ns) { return textNodes(p, ns).map(function (t) { return t.textContent; }).join(''); }

  // Değişen paragrafa yeni metni yazar: ilk parça yeni metni alır, diğerleri boşalır
  // (koşu yapısı, köprüler, resimler yerinde kalır; karışık biçim ilk parçanınkine sadeleşir)
  function setParaText(p, ns, prefix, txt) {
    var ts = textNodes(p, ns);
    if (!ts.length) {
      if (!txt) return;
      var doc = p.ownerDocument;
      var r = doc.createElementNS(ns, prefix + ':r'), t = doc.createElementNS(ns, prefix + ':t');
      if (ns === W_NS) t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
      t.textContent = txt; r.appendChild(t);
      if (ns === A_NS) { var end = null; for (var c = p.firstElementChild; c; c = c.nextElementSibling) if (c.localName === 'endParaRPr') end = c; p.insertBefore(r, end); }
      else p.appendChild(r);
      return;
    }
    ts[0].textContent = txt;
    if (ns === W_NS) ts[0].setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    for (var i = 1; i < ts.length; i++) ts[i].textContent = '';
  }

  function styleOfWordPara(p) {
    var ps = p.getElementsByTagNameNS(W_NS, 'pStyle')[0];
    var v = ps ? (ps.getAttributeNS(W_NS, 'val') || ps.getAttribute('w:val') || '') : '';
    if (/^(Title|Konu|Başlık)$/i.test(v)) return 'h1';
    var m = /(heading|başlık)\s*(\d)/i.exec(v);
    return m ? 'h' + Math.min(4, +m[2] + 1) : '';
  }

  // Düzenleme alanı: her paragraf ayrı, düz metin kutusu
  function fieldsHtml(list) {
    return list.map(function (it, i) {
      if (it.sep) return '<div class="edSep">' + esc(it.sep) + '</div>';
      return '<div class="edPara ' + (it.cls || '') + (it.inTable ? ' inTable' : '') + '" data-i="' + i + '" contenteditable="plaintext-only" spellcheck="false">' + esc(it.text) + '</div>';
    }).join('');
  }
  function readFields(container, list) {
    Array.prototype.forEach.call(container.querySelectorAll('.edPara'), function (el) {
      var it = list[+el.dataset.i];
      it.now = el.innerText.replace(/\r?\n/g, ' ').replace(/ /g, ' ');
      if (it.now === '\n' || it.now === ' ' && !it.text) it.now = '';
    });
  }
  function bindDirty(container, onDirty) {
    container.addEventListener('input', function () { onDirty(); });
    // Enter yeni paragraf açmasın (yapı korunur)
    container.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('edPara')) e.preventDefault(); });
    // yapıştırırken biçim gelmesin (plaintext-only desteklemeyen tarayıcılar)
    container.addEventListener('paste', function (e) {
      if (!e.target.classList || !e.target.classList.contains('edPara')) return;
      e.preventDefault();
      var t = (e.clipboardData || window.clipboardData).getData('text').replace(/\r?\n/g, ' ');
      document.execCommand('insertText', false, t);
    });
  }

  /* ---------- Metin dosyası ---------- */
  function startText(bytes, name, container, onDirty, decodeText) {
    // özgün kodlama (UTF-8, UTF-8 BOM, UTF-16, Windows-1254) ve satır sonu (CRLF/LF) kayıtta korunur
    var RT = window.ReaderText, fmt = RT ? RT.format(bytes) : { enc: bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF ? 'utf-8-bom' : 'utf-8', eol: '\n' };
    var orig = decodeText(bytes).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    container.innerHTML = '<div class="editNote">✎ Metni değiştirin; bitirince <b>Kaydet</b>.</div><article class="page"><textarea class="edText" spellcheck="false"></textarea></article>';
    var ta = container.querySelector('textarea');
    ta.value = orig;
    var fit = function () { ta.style.height = 'auto'; ta.style.height = Math.max(300, ta.scrollHeight + 20) + 'px'; };
    ta.addEventListener('input', function () { fit(); onDirty(); });
    setTimeout(fit, 0);
    return {
      dirty: function () { return ta.value !== orig; },
      save: function () {
        var enc;
        if (RT) enc = RT.encode(ta.value, fmt);
        else {
          enc = new TextEncoder().encode(ta.value);
          if (fmt.enc === 'utf-8-bom') { var b = new Uint8Array(enc.length + 3); b.set([0xEF, 0xBB, 0xBF]); b.set(enc, 3); enc = b; }
        }
        orig = ta.value;
        return Promise.resolve({ bytes: enc, mime: 'text/plain' });
      }
    };
  }

  /* ---------- Word ---------- */
  async function startDocx(bytes, name, container, onDirty) {
    var zip = await JSZip.loadAsync(bytes);
    var mainPath = 'word/document.xml';
    var ct = zip.file('[Content_Types].xml');
    if (ct) {
      var m = /PartName="\/([^"]+)"\s+ContentType="application\/vnd\.(?:openxmlformats-officedocument\.wordprocessingml\.document|ms-word\.document\.macroEnabled)\.main\+xml"/.exec(await ct.async('string'));
      if (m) mainPath = m[1];
    }
    var f = zip.file(mainPath);
    if (!f) throw new Error('Word içeriği bulunamadı.');
    var doc = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    var body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
    if (!body.getElementsByTagNameNS(W_NS,"p").length) body.insertBefore(doc.createElementNS(W_NS,"w:p"),body.firstChild);
    var paras = Array.prototype.slice.call(body.getElementsByTagNameNS(W_NS, 'p'));
    var list = [];
    paras.forEach(function (p) {
      var inTable = false;
      for (var a = p.parentNode; a && a !== body; a = a.parentNode) {
        if (a.localName === 'Fallback') return; // metin kutusunun eski (VML) kopyası: Choice kopyası düzenlenir
        if (a.localName === 'tc') inTable = true;
      }
      list.push({ p: p, text: paraText(p, W_NS), cls: styleOfWordPara(p), inTable: inTable });
    });
    container.innerHTML = '<div class="editNote">Biçimlendirmek için yazı seçin veya paragrafa dokunun. Enter ile yeni paragraf açın.</div>' +
      '<article class="page edDoc">' + fieldsHtml(list) + '</article>';
    const article = container.querySelector('.edDoc');
    bindDirty(article, onDirty);
    const cells = new Map();
    article.querySelectorAll('.inTable').forEach(el => {
      let cell=list[el.dataset.i].p;
      while(cell && cell.localName!=='tc') cell=cell.parentNode;
      if(!cell) return;
      const row=cell.parentNode, table=row.parentNode;
      if(!cells.has(table)){
        const wrap=document.createElement('div');wrap.className='wordTable';
        el.before(wrap);cells.set(table,wrap);
      }
      if(!cells.has(row)){
        const tr=document.createElement('div');tr.className='wordRow';
        cells.get(table).append(tr);cells.set(row,tr);
      }
      if(!cells.has(cell)){
        const td=document.createElement('div');td.className='wordCell';
        cells.get(row).append(td);cells.set(cell,td);
      }
      cells.get(cell).append(el);
    });
    if (window.ReaderUI) wordTools(article, list, onDirty);
    return {
      dirty: function () { readFields(container, list); return list.some(function (it) { return it.now != null && it.now !== it.text; }); },
      save: async function () {
        readFields(container, list);
        list.forEach(function (it) { if (it.now != null && it.now !== it.text) { syncText(it,it.now); } });
        zip.file(mainPath, ser(doc));
        var out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: undefined });
        return { bytes: out, mime: /\.docm$/i.test(name) ? 'application/vnd.ms-word.document.macroEnabled.12' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      }
    };
  }

  /* ---------- PowerPoint ---------- */
  async function startPptx(bytes, name, container, onDirty) {
    var zip = await JSZip.loadAsync(bytes);
    var read = async function (p) { var f = zip.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
    var presPath = 'ppt/presentation.xml';
    var pres = await read(presPath);
    if (!pres) throw new Error('Sunum içeriği bulunamadı.');
    var rels = await read('ppt/_rels/presentation.xml.rels'), map = {};
    if (rels) Array.prototype.forEach.call(rels.getElementsByTagName('Relationship'), function (r) { map[r.getAttribute('Id')] = r.getAttribute('Target'); });
    var ids = Array.prototype.slice.call(pres.getElementsByTagNameNS('*', 'sldId'));
    var slides = [], list = [];
    for (var i = 0; i < ids.length; i++) {
      var rid = ids[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || ids[i].getAttribute('r:id');
      var target = map[rid]; if (!target) continue;
      var path = target.charAt(0) === '/' ? target.slice(1) : 'ppt/' + target.replace(/^\.\//, '');
      var sd = await read(path); if (!sd) continue;
      slides.push({ path: path, doc: sd });
      list.push({ sep: 'Slayt ' + (i + 1) });
      Array.prototype.forEach.call(sd.getElementsByTagNameNS(A_NS, 'p'), function (p) {
        var t = paraText(p, A_NS);
        if (!t && !p.getElementsByTagNameNS(A_NS, 'r').length) return; // boş yer tutucu satırlarını gösterme
        list.push({ p: p, text: t, slide: slides.length - 1 });
      });
      // Konuşmacı notları (notesSlide): yalnız not gövdesi düzenlenir
      var dir = path.replace(/[^/]+$/, ''), srels = await read(dir + '_rels/' + path.split('/').pop() + '.rels'), npath = null;
      if (srels) Array.prototype.forEach.call(srels.getElementsByTagName('Relationship'), function (r) {
        if (/\/notesSlide$/.test(r.getAttribute('Type') || '')) {
          var t = r.getAttribute('Target') || '';
          npath = t.charAt(0) === '/' ? t.slice(1) : normPath(dir + t);
        }
      });
      var nd = npath ? await read(npath) : null;
      if (nd) {
        var nparas = [];
        Array.prototype.forEach.call(nd.getElementsByTagNameNS('*', 'sp'), function (sp) {
          var ph = sp.getElementsByTagNameNS('*', 'ph')[0];
          if (!ph || ph.getAttribute('type') !== 'body') return;
          Array.prototype.forEach.call(sp.getElementsByTagNameNS(A_NS, 'p'), function (p) { nparas.push(p); });
        });
        if (nparas.length) {
          slides.push({ path: npath, doc: nd });
          list.push({ sep: 'Slayt ' + (i + 1) + ' · konuşmacı notları' });
          nparas.forEach(function (p) { list.push({ p: p, text: paraText(p, A_NS), slide: slides.length - 1, cls: 'edNote' }); });
        }
      }
    }
    container.innerHTML = '<div class="editNote">✎ Slayt metinlerine ve konuşmacı notlarına dokunup değiştirin; bitirince <b>Kaydet</b>. Düzen, renkler ve resimler korunur.</div>' +
      '<article class="page edDoc">' + fieldsHtml(list) + '</article>';
    bindDirty(container, onDirty);
    return {
      dirty: function () { readFields(container, list); return list.some(function (it) { return it.p && it.now != null && it.now !== it.text; }); },
      save: async function () {
        readFields(container, list);
        var touched = {};
        list.forEach(function (it) {
          if (it.p && it.now != null && it.now !== it.text) { setParaText(it.p, A_NS, 'a', it.now); it.text = it.now; touched[it.slide] = 1; }
        });
        Object.keys(touched).forEach(function (s) { zip.file(slides[s].path, ser(slides[s].doc)); });
        var out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        var ext = (name.split('.').pop() || '').toLowerCase();
        return { bytes: out, mime: ext === 'pptm' ? 'application/vnd.ms-powerpoint.presentation.macroEnabled.12' : ext === 'ppsx' ? 'application/vnd.openxmlformats-officedocument.presentationml.slideshow' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
      }
    };
  }

  // Legacy .doc imports only the text Reader can extract.
  async function convert(text) {
    const z = new JSZip();
    z.file('[Content_Types].xml', XML_DECL + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    z.file('_rels/.rels', XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    z.file('word/document.xml', XML_DECL + '<w:document xmlns:w="' + W_NS + '"><w:body>' + docBody(text) + '</w:body></w:document>');
    return z.generateAsync({type:'uint8array'});
  }
  // Eski Word metni -> WordprocessingML gövdesi. 0x07 hücre sonu, art arda iki 0x07 satır sonu demektir.
  function docBody(text) {
    const para = t => '<w:p><w:r><w:t xml:space="preserve">' + esc(t.replace(/[\x00-\x08\x0b-\x1f]/g,'')) + '</w:t></w:r></w:p>';
    if (text.indexOf('\x07') < 0) return text.split(/\r?\n/).map(para).join('');
    let out = '', buf = '', cell = [], row = [], table = [], prev7 = false;
    const border = '<w:tblBorders>' + ['top','left','bottom','right','insideH','insideV'].map(b => '<w:' + b + ' w:val="single" w:sz="4" w:space="0" w:color="808080"/>').join('') + '</w:tblBorders>';
    const flushTable = () => {
      if (!table.length) return;
      const cols = Math.max.apply(null, table.map(r => r.length));
      out += '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>' + border + '</w:tblPr><w:tblGrid>' + '<w:gridCol/>'.repeat(cols) + '</w:tblGrid>' +
        table.map(r => {
          while (r.length < cols) r.push(['']);
          return '<w:tr>' + r.map(c => '<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>' + c.map(para).join('') + '</w:tc>').join('') + '</w:tr>';
        }).join('') + '</w:tbl>';
      table = [];
    };
    for (const ch of text.replace(/\r\n?/g, '\n')) {
      if (ch === '\x07') {
        // satır sonu (ilk satırın sütun sayısına ulaşılmadıysa boş hücre sayılır)
        if (prev7 && !buf && !cell.length && (!table.length || row.length >= table[0].length)) { if (row.length) table.push(row); row = []; prev7 = false; continue; }
        cell.push(buf); row.push(cell); cell = []; buf = ''; prev7 = true; continue;          // hücre sonu
      }
      prev7 = false;
      if (ch === '\n') {
        if (row.length || cell.length) { cell.push(buf); buf = ''; continue; }               // hücre içinde yeni paragraf
        flushTable(); out += para(buf); buf = ''; continue;
      }
      buf += ch;
    }
    if (cell.length || buf && row.length) { cell.push(buf); row.push(cell); buf = ''; }
    if (row.length) table.push(row);
    flushTable();
    if (buf) out += para(buf);
    return out + '<w:p/>';
  }

  // Preserve runs outside the changed range, including links and embedded drawings.
  function syncText(it,text) {
    const nodes=textNodes(it.p,W_NS),old=paraText(it.p,W_NS);
    if(old===text)return;
    if(!nodes.length) setParaText(it.p,W_NS,'w',text);
    else {
      let start=0,end=0,pos=0,inserted=false;
      while(start<Math.min(old.length,text.length)&&old[start]===text[start])start++;
      while(end<Math.min(old.length,text.length)-start&&old[old.length-end-1]===text[text.length-end-1])end++;
      nodes.forEach(t=>{
        const s=t.textContent,from=pos;pos+=s.length;
        if(pos<start||from>old.length-end)return;
        const mid=inserted?'':text.slice(start,text.length-end);inserted=true;
        t.textContent=s.slice(0,Math.max(0,start-from))+mid+s.slice(Math.max(0,old.length-end-from));
        t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
      });
    }
    it.text=text;
  }
  function wordTools(root,list,onDirty) {
    const vp=document.querySelector('meta[name=viewport]');
    if(vp){
      vp.dataset.original=vp.content;
      vp.content='width=device-width, initial-scale=1, maximum-scale=10, user-scalable=yes';
    }
    const bar = ReaderUI.tools('<div class="toolRow"><button aria-label="Geri al" id="wUndo" disabled>↶</button><button aria-label="Yinele" id="wRedo" disabled>↷</button>' +
      '<button aria-label="Kalın" data-key="b"><b>K</b></button>' +
      '<button aria-label="İtalik" data-key="i"><i>İ</i></button><button aria-label="Altı çizili" data-key="u"><u>A</u></button>' +
      '<select aria-label="Punto"><option value="">Punto</option>' + [9,10,11,12,14,16,18,20,24,28,32,36,48].map(n => '<option>'+n+'</option>').join('') +
      '</select></div><div class="toolRow"><select aria-label="Hizalama"><option value="left">Sola hizala</option><option value="center">Ortala</option><option value="right">Sağa hizala</option><option value="both">İki yana yasla</option></select>' +
      '<button id="newPara">+ Paragraf</button></div>');
    const [size,align] = bar.querySelectorAll('select');
    let active;
    function prop(parent,key,value) {
      if (!parent) return;
      let el = Array.from(parent.children).find(n => n.namespaceURI === W_NS && n.localName === key);
      if (value === undefined) return el;
      if (!el) {
        el = parent.ownerDocument.createElementNS(W_NS,'w:'+key);
        parent.insertBefore(el,key.endsWith('Pr') ? parent.firstChild : null);
      }
      if (value !== null) el.setAttributeNS(W_NS,'w:val',value);
      return el;
    }
    function val(parent,key) {
      const node = prop(parent,key);
      return node && (node.getAttributeNS(W_NS,'val') || '1');
    }
    function select(el) {
      active = el;
      const p = list[+el.dataset.i].p, run = textNodes(p,W_NS)[0];
      const rp = prop(run && run.parentNode,'rPr');
      bar.querySelectorAll('[data-key]').forEach(btn => {
        const v = val(rp,btn.dataset.key);
        btn.setAttribute('aria-pressed',!!v && !/^(0|false|none|off)$/.test(v));
      });
      size.value = (+val(rp,'sz') / 2) || '';
      align.value = val(prop(p,'pPr'),'jc') || 'left';
    }
    function selection() {
      const sel=window.getSelection();
      if(!sel.rangeCount||sel.isCollapsed)return;
      const range=sel.getRangeAt(0);
      if(!active.contains(range.commonAncestorContainer))return;
      const pre=range.cloneRange();pre.selectNodeContents(active);pre.setEnd(range.startContainer,range.startOffset);
      return [pre.toString().length,pre.toString().length+range.toString().length];
    }
    // Use one proportional preview scale. The DOCX keeps its exact half-point value.
    function previewSize(halfPoints) { return (+halfPoints * 8 / 9) + 'px'; }
    function render(el) {
      const p=list[el.dataset.i].p,frag=document.createDocumentFragment();
      const jc=val(prop(p,'pPr'),'jc');
      if(jc)el.style.textAlign=jc==='both'?'justify':jc;
      if(prop(prop(p,'pPr'),'numPr'))el.classList.add('wordBullet');
      textNodes(p,W_NS).forEach(t=>{
        const rp=prop(t.parentNode,'rPr'),span=document.createElement('span');
        const on=k=>! /^(0|false|none|off)$/.test(val(rp,k));
        if(val(rp,'b'))span.style.fontWeight=on('b')?'bold':'normal';
        if(val(rp,'i'))span.style.fontStyle=on('i')?'italic':'normal';
        if(val(rp,'u')&&on('u'))span.style.textDecoration='underline';
        if(+val(rp,'sz'))span.style.fontSize=previewSize(val(rp,'sz'));
        const color=val(rp,'color');
        if(/^[0-9a-f]{6}$/i.test(color))span.style.color='#'+color;
        span.textContent=t.textContent;frag.append(span);
      });
      el.replaceChildren(frag);
    }
    let savedRange;
    size.addEventListener('pointerdown',()=>{savedRange=selection();});
    /* Geri al / yinele: biçim değişiklikleri, paragraf ekleme ve yazılan metin aynı yığında */
    const undoStack=[],redoStack=[];let burst=null;
    const undoBtn=bar.querySelector('#wUndo'),redoBtn=bar.querySelector('#wRedo');
    function elOf(it){return root.querySelector('.edPara[data-i="'+list.indexOf(it)+'"]');}
    function snap(it,el){if(el)syncText(it,el.textContent);return it.p.cloneNode(true);}
    function put(it,xml){
      const fresh=xml.cloneNode(true);
      it.p.parentNode.replaceChild(fresh,it.p);it.p=fresh;it.text=paraText(fresh,W_NS);
      const el=elOf(it);
      if(el){el.removeAttribute('style');el.classList.remove('wordBullet');render(el);}
    }
    function removeItem(n){n.el=elOf(n)||n.el;n.p.remove();if(n.el)n.el.remove();if(active===n.el)active=null;}
    function insertItem(n,prev){
      prev.p.parentNode.insertBefore(n.p,prev.p.nextSibling);
      const pe=elOf(prev);if(pe&&n.el){pe.after(n.el);render(n.el);}
    }
    function updateUndo(){undoBtn.disabled=!undoStack.length&&!burst;redoBtn.disabled=!redoStack.length;}
    function push(op){undoStack.push(op);if(undoStack.length>200)undoStack.shift();redoStack.length=0;updateUndo();}
    function paraOp(it,before,after){return{undo(){put(it,before);},redo(){put(it,after);},it};}
    function closeBurst(){
      if(!burst)return;
      const b=burst;burst=null;
      if(!b.it.p.parentNode){updateUndo();return;}
      const after=snap(b.it,elOf(b.it));
      if(paraText(after,W_NS)!==paraText(b.before,W_NS))push(paraOp(b.it,b.before,after));else updateUndo();
    }
    function focusItem(it){
      const el=elOf(it);if(!el)return;
      select(el);el.focus({preventScroll:true});
      const sel=window.getSelection();sel.selectAllChildren(el);sel.collapseToEnd();
      if(el.getBoundingClientRect().top<bar.getBoundingClientRect().bottom||el.getBoundingClientRect().bottom>innerHeight)el.scrollIntoView({block:'center'});
    }
    function undo(){closeBurst();const op=undoStack.pop();if(!op)return;op.undo();redoStack.push(op);updateUndo();focusItem(op.it);onDirty();}
    function redo(){closeBurst();const op=redoStack.pop();if(!op)return;op.redo();undoStack.push(op);updateUndo();focusItem(op.it);onDirty();}
    undoBtn.onclick=undo;redoBtn.onclick=redo;
    root.addEventListener('beforeinput',e=>{
      if(e.inputType==='historyUndo'){e.preventDefault();undo();return;}
      if(e.inputType==='historyRedo'){e.preventDefault();redo();return;}
      if(e.inputType==='insertParagraph'||!e.target.matches||!e.target.matches('.edPara'))return;
      const it=list[+e.target.dataset.i];
      const now=Date.now();
      if(burst&&(burst.it!==it||now-burst.t>1000))closeBurst();
      if(!burst){burst={it,before:snap(it,e.target)};redoStack.length=0;updateUndo();}
      burst.t=now;
    });
    root.addEventListener('focusout',()=>closeBurst());
    root.addEventListener('keydown',e=>{
      if(!(e.ctrlKey||e.metaKey)||e.altKey)return;
      const k=e.key.toLowerCase();
      if(k==='z'&&!e.shiftKey){e.preventDefault();undo();}
      else if(k==='y'||(k==='z'&&e.shiftKey)){e.preventDefault();redo();}
    });
    function change(key,value) {
      if (!active) return;
      closeBurst();
      const it=list[+active.dataset.i], before=snap(it,active);
      applyChange(key,value);
      if(it.p.parentNode)push(paraOp(it,before,it.p.cloneNode(true)));
    }
    function applyChange(key,value) {
      const p = list[+active.dataset.i].p;
      if (key === 'jc') {
        prop(prop(p,'pPr',null),key,value);
        active.style.textAlign = value === 'both' ? 'justify' : value;
      } else {
        if (!textNodes(p,W_NS).length) setParaText(p,W_NS,'w',' ');
        const range=selection() || (key==='sz' && savedRange);
        savedRange=null;
        if(range){
          syncText(list[active.dataset.i],active.textContent);
          let offset=0;
          textNodes(p,W_NS).forEach(t=>{
            const run=t.parentNode,s=t.textContent,lo=Math.max(0,range[0]-offset),hi=Math.min(s.length,range[1]-offset);
            offset+=s.length;
            if(lo>=hi)return;
            function split(piece,before){
              const copy=run.cloneNode(false),node=t.cloneNode(false),pr=prop(run,'rPr');
              if(pr)copy.appendChild(pr.cloneNode(true));
              node.textContent=piece;node.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
              copy.appendChild(node);run.parentNode.insertBefore(copy,before);
            }
            if(lo)split(s.slice(0,lo),run);
            if(hi<s.length)split(s.slice(hi),run.nextSibling);
            t.textContent=s.slice(lo,hi);
            prop(prop(run,'rPr',null),key,value);
          });
          render(active);select(active);onDirty();return;
        }
        textNodes(p,W_NS).forEach(t => prop(prop(t.parentNode,'rPr',null),key,value));
        syncText(list[active.dataset.i],active.textContent);
        render(active);
        const on = value !== '0' && value !== 'none';
        if (key === 'b') active.style.fontWeight = on ? 'bold' : 'normal';
        if (key === 'i') active.style.fontStyle = on ? 'italic' : 'normal';
        if (key === 'u') active.style.textDecoration = on ? 'underline' : 'none';
        if (key === 'sz') active.style.fontSize = previewSize(value);
      }
      select(active); onDirty();
    }
    root.querySelectorAll('.edPara').forEach(el => {
      render(el);
      if (!el.isContentEditable) el.contentEditable = 'true';
    });
    root.addEventListener('focusin', e => {
      if (e.target.matches('.edPara')) {savedRange=null;select(e.target);
        if(e.target.getBoundingClientRect().top<bar.getBoundingClientRect().bottom)e.target.scrollIntoView({block:'center'});
      }
    });
    root.addEventListener('beforeinput',e=>{
      if(e.inputType==='insertParagraph' && e.cancelable)splitParagraph(e);
    });
    root.addEventListener('keydown',e=>{if(e.key==='Enter')splitParagraph(e);});
    function splitParagraph(e){
      if(e.isComposing||!e.target.matches('.edPara'))return;
      e.preventDefault();
      const sel=window.getSelection();
      if(!sel.rangeCount)return;
      const r=sel.getRangeAt(0);
      if(!active.contains(r.commonAncestorContainer))return;
      const original=active, it=list[original.dataset.i];
      const prefix=r.cloneRange();
      prefix.selectNodeContents(original);
      prefix.setEnd(r.startContainer,r.startOffset);
      const start=prefix.toString().length,end=start+r.toString().length;
      closeBurst();
      const before=snap(it,original);
      // Split the source XML, keeping each run's formatting on both sides.
      const runs=textNodes(it.p,W_NS);
      const atEnd=end>=it.text.length;
      const next=addParagraph(true,atEnd);
      if(!atEnd && it.cls){
        active.classList.add(it.cls);
        next.cls=it.cls;
      }
      let pos=0;
      const space='http://www.w3.org/XML/1998/namespace';
      for(const t of runs){
        const text=t.textContent, run=t.parentNode;
        const head=text.slice(0,Math.max(0,start-pos));
        const tail=text.slice(Math.max(0,end-pos));
        pos+=text.length;
        if(head===text)continue;
        if(tail){
          const copy=run.cloneNode(false),pr=prop(run,'rPr'),node=t.cloneNode(false);
          if(pr)copy.appendChild(pr.cloneNode(true));
          node.textContent=tail;
          node.setAttributeNS(space,'xml:space','preserve');
          copy.appendChild(node);
          const parent=run.parentNode;
          if(parent.localName==='hyperlink'){
            const link=parent.cloneNode(false);
            link.appendChild(copy);next.p.appendChild(link);
          }else next.p.appendChild(copy);
        }
        if(head){
          t.textContent=head;t.setAttributeNS(space,'xml:space','preserve');
        }else{
          t.remove();
          if(Array.from(run.children).every(c=>c.localName==='rPr'))run.remove();
        }
      }
      it.text=paraText(it.p,W_NS);
      next.text=paraText(next.p,W_NS);
      render(original);render(active);select(active);
      sel.collapse(active,0);
      const after=it.p.cloneNode(true);
      push({undo(){removeItem(next);put(it,before);},redo(){put(it,after);insertItem(next,it);},it});
      onDirty();
    }
    if (list.length) select(root.querySelector('.edPara'));
    bar.querySelectorAll('button').forEach(btn => btn.onmousedown = e => e.preventDefault());
    bar.querySelectorAll('[data-key]').forEach(btn => btn.onclick = () => {
      const k = btn.dataset.key, on = btn.getAttribute('aria-pressed') !== 'true';
      change(k,k === 'u' ? (on?'single':'none') : (on?'1':'0'));
    });
    size.onchange = () => { if (size.value) change('sz',String(+size.value * 2)); };
    align.onchange = () => change('jc',align.value);
    bar.querySelector('#newPara').onclick = () => addParagraph(false,true);
    // Yeni paragraf, bulunduğu paragrafın paragraf biçimini (madde işareti, numara, girinti, hizalama) alır.
    // Sondan açılan yeni satır başlık stilini taşımaz (Word'deki gibi normal metne döner).
    function addParagraph(internal,atEnd) {
      if (!active) return;
      if(!internal)closeBurst();
      const it = list[+active.dataset.i], p = it.p.ownerDocument.createElementNS(W_NS,'w:p');
      const pp=prop(it.p,'pPr');
      if(pp){
        const props=pp.cloneNode(true),section=prop(props,'sectPr');
        if(section)section.remove();
        if(atEnd && it.cls){const st=prop(props,'pStyle');if(st)st.remove();}
        const rp=prop(props,'rPr');if(rp && atEnd && it.cls)rp.remove();
        if(props.children.length)p.appendChild(props);
      }
      it.p.parentNode.insertBefore(p,it.p.nextSibling);
      const el = active.cloneNode(false);
      el.removeAttribute('style'); el.classList.value = 'edPara' + (it.inTable ? ' inTable' : '');
      el.dataset.i = list.length; const n={p,text:'',inTable:it.inTable}; list.push(n);
      active.after(el); render(el); select(el); el.focus(); el.scrollIntoView({block:'nearest'});
      if(!internal){n.el=el;push({undo(){removeItem(n);},redo(){insertItem(n,it);},it:n});onDirty();}
      return n;
    };
  }


  window.DocEdit = {
    convert: convert,
    start: function (kind, bytes, name, container, onDirty, decodeText) {
      if (kind === 'text') return Promise.resolve(startText(bytes, name, container, onDirty, decodeText));
      if (kind === 'docx') return startDocx(bytes, name, container, onDirty);
      if (kind === 'pptx') return startPptx(bytes, name, container, onDirty);
      return Promise.reject(new Error('Bu biçim düzenlenemiyor.'));
    }
  };
})();
