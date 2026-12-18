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
    var bom = bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
    var orig = decodeText(bytes).replace(/^﻿/, '');
    container.innerHTML = '<div class="editNote">✎ Metni değiştirin; bitirince <b>Kaydet</b>.</div><article class="page"><textarea class="edText" spellcheck="false"></textarea></article>';
    var ta = container.querySelector('textarea');
    ta.value = orig;
    var fit = function () { ta.style.height = 'auto'; ta.style.height = Math.max(300, ta.scrollHeight + 20) + 'px'; };
    ta.addEventListener('input', function () { fit(); onDirty(); });
    setTimeout(fit, 0);
    return {
      dirty: function () { return ta.value !== orig; },
      save: function () {
        var enc = new TextEncoder().encode(ta.value);
        if (bom) { var b = new Uint8Array(enc.length + 3); b.set([0xEF, 0xBB, 0xBF]); b.set(enc, 3); enc = b; }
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
    container.innerHTML = '<div class="editNote">✎ Paragraflara dokunup metni değiştirin; bitirince <b>Kaydet</b>. Biçim, resim ve tablolar korunur. Değiştirdiğiniz paragrafın içinde farklı biçimli kelimeler varsa hepsi ilk kelimenin biçimini alır.</div>' +
      '<article class="page edDoc">' + fieldsHtml(list) + '</article>';
    bindDirty(container, onDirty);
    return {
      dirty: function () { readFields(container, list); return list.some(function (it) { return it.now != null && it.now !== it.text; }); },
      save: async function () {
        readFields(container, list);
        list.forEach(function (it) { if (it.now != null && it.now !== it.text) { setParaText(it.p, W_NS, 'w', it.now); it.text = it.now; } });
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
    }
    container.innerHTML = '<div class="editNote">✎ Slayt metinlerine dokunup değiştirin; bitirince <b>Kaydet</b>. Düzen, renkler ve resimler korunur.</div>' +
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

  window.DocEdit = {
    start: function (kind, bytes, name, container, onDirty, decodeText) {
      if (kind === 'text') return Promise.resolve(startText(bytes, name, container, onDirty, decodeText));
      if (kind === 'docx') return startDocx(bytes, name, container, onDirty);
      if (kind === 'pptx') return startPptx(bytes, name, container, onDirty);
      return Promise.reject(new Error('Bu biçim düzenlenemiyor.'));
    }
  };
})();
