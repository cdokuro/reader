/* OpenDocument (LibreOffice) metin (.odt) ve sunum (.odp) görüntüleyici.
   JSZip gerektirir. OdfView.text(buf, container) / OdfView.slides(buf, container) */
(function () {
  var NS = {
    text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
    table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
    draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
    style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
    fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
    svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
    xlink: 'http://www.w3.org/1999/xlink',
    pres: 'urn:oasis:names:tc:opendocument:xmlns:presentation:1.0',
    office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0'
  };
  var MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function at(el, ns, name) { return el.getAttributeNS(NS[ns], name) || el.getAttribute(ns + ':' + name) || ''; }
  function kids(el) { var o = []; for (var c = el.firstElementChild; c; c = c.nextElementSibling) o.push(c); return o; }
  function first(doc, ns, name) { return doc ? doc.getElementsByTagNameNS(NS[ns], name)[0] || null : null; }
  // uzunluk -> punto (pt)
  function pt(v) {
    var m = /^(-?[\d.]+)(cm|mm|in|pt|px|pc)?$/.exec(String(v || '').trim()); if (!m) return 0;
    var n = parseFloat(m[1]);
    return { cm: n * 28.3465, mm: n * 2.83465, 'in': n * 72, pt: n, px: n * 0.75, pc: n * 12 }[m[2] || 'pt'];
  }

  async function open(buf) {
    var zip = await JSZip.loadAsync(buf);
    var parse = async function (p) { var f = zip.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
    var content = await parse('content.xml');
    if (!content) throw new Error('OpenDocument içeriği (content.xml) bulunamadı.');
    var styles = await parse('styles.xml');
    var imgs = {};
    var image = async function (href) {
      if (!href || /^[a-z]+:/i.test(href)) return null;
      href = href.replace(/^\.\//, '');
      if (imgs[href] !== undefined) return imgs[href];
      var f = zip.file(href), ext = href.split('.').pop().toLowerCase();
      imgs[href] = f && MIME[ext] ? URL.createObjectURL(new Blob([await f.async('uint8array')], { type: MIME[ext] })) : null;
      return imgs[href];
    };
    // Biçim tablosu: ad -> {css, parent}
    var S = {};
    [styles, content].forEach(function (d) {
      if (!d) return;
      Array.prototype.forEach.call(d.getElementsByTagNameNS(NS.style, 'style'), function (s) {
        var css = '', tp = first(s, 'style', 'text-properties'), pp = first(s, 'style', 'paragraph-properties'), gp = first(s, 'style', 'graphic-properties');
        if (tp) {
          if (at(tp, 'fo', 'font-weight') === 'bold') css += 'font-weight:bold;';
          if (at(tp, 'fo', 'font-style') === 'italic') css += 'font-style:italic;';
          var ul = at(tp, 'style', 'text-underline-style'); if (ul && ul !== 'none') css += 'text-decoration:underline;';
          var lt = at(tp, 'style', 'text-line-through-style'); if (lt && lt !== 'none') css += 'text-decoration:line-through;';
          var c = at(tp, 'fo', 'color'); if (c) css += 'color:' + c + ';';
          var bg = at(tp, 'fo', 'background-color'); if (bg && bg !== 'transparent') css += 'background:' + bg + ';';
          var fs = at(tp, 'fo', 'font-size'); if (fs && !/%/.test(fs)) css += '--fs:' + pt(fs) + ';';
          var ff = at(tp, 'style', 'font-name') || at(tp, 'fo', 'font-family'); if (ff) css += 'font-family:"' + ff.replace(/["']/g, '') + '",sans-serif;';
        }
        if (pp) {
          var al = at(pp, 'fo', 'text-align'); if (al) css += 'text-align:' + ({ start: 'left', end: 'right' }[al] || al) + ';';
          var ml = at(pp, 'fo', 'margin-left'); if (ml && pt(ml)) css += 'margin-left:' + pt(ml) + 'pt;';
          var ti = at(pp, 'fo', 'text-indent'); if (ti && pt(ti)) css += 'text-indent:' + pt(ti) + 'pt;';
          var pbg = at(pp, 'fo', 'background-color'); if (pbg && pbg !== 'transparent') css += 'background:' + pbg + ';';
        }
        if (gp) {
          var fill = at(gp, 'draw', 'fill'), fc = at(gp, 'draw', 'fill-color');
          if (fill !== 'none' && fc) css += '--fill:' + fc + ';';
        }
        S[at(s, 'style', 'name')] = { css: css, parent: at(s, 'style', 'parent-style-name') };
      });
    });
    var styleCss = function (name) {
      var out = '', guard = 0;
      while (name && S[name] && guard++ < 10) { out = S[name].css + out; name = S[name].parent; }
      return out;
    };
    return { zip: zip, content: content, styles: styles, image: image, styleCss: styleCss };
  }

  // --fs (punto) değerini gerçek boyuta çevir: metinde pt, sunumda slayta oranlı
  function cssFix(css, k) {
    return css.replace(/--fs:([\d.]+);/g, function (m, n) { return 'font-size:' + (k ? 'calc(var(--k) * ' + n + ')' : n + 'pt') + ';'; })
      .replace(/--fill:[^;]+;/g, '');
  }

  // Metin akışını (paragraflar, listeler, tablolar, resimler) HTML'e çevirir
  async function flow(el, D, k) {
    var out = '';
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { out += esc(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      var ln = c.localName, css = '';
      var sn = at(c, 'text', 'style-name') || at(c, 'table', 'style-name') || at(c, 'draw', 'style-name');
      if (sn) css = cssFix(D.styleCss(sn), k);
      var st = css ? ' style="' + esc(css) + '"' : '';
      if (ln === 'h') { var lv = Math.min(6, Math.max(1, +at(c, 'text', 'outline-level') || 1)); out += '<h' + lv + st + '>' + (await flow(c, D, k)) + '</h' + lv + '>'; }
      else if (ln === 'p') { var inner = await flow(c, D, k); out += '<p' + st + '>' + (inner || '&nbsp;') + '</p>'; }
      else if (ln === 'span') out += '<span' + st + '>' + (await flow(c, D, k)) + '</span>';
      else if (ln === 'a') out += '<span style="color:#1a5fb4;text-decoration:underline">' + (await flow(c, D, k)) + '</span>';
      else if (ln === 's') out += '&nbsp;'.repeat(Math.min(200, +at(c, 'text', 'c') || 1));
      else if (ln === 'tab') out += '&emsp;';
      else if (ln === 'line-break') out += '<br>';
      else if (ln === 'list') out += '<ul>' + (await flow(c, D, k)) + '</ul>';
      else if (ln === 'list-item' || ln === 'list-header') out += '<li>' + (await flow(c, D, k)) + '</li>';
      else if (ln === 'note') { var body = first(c, 'text', 'note-body'), cit = first(c, 'text', 'note-citation'); out += '<sup>' + esc(cit ? cit.textContent : '*') + '</sup><small class="odfNote">' + (body ? await flow(body, D, k) : '') + '</small>'; }
      else if (ln === 'table') out += await table(c, D, k);
      else if (ln === 'frame') out += await frameInline(c, D, k);
      else if (ln === 'section' || ln === 'text-box' || ln === 'index-body' || ln === 'table-of-content' || ln === 'alphabetical-index' || ln === 'illustration-index' || ln === 'meta' || ln === 'change-start') out += await flow(c, D, k);
      else if (ln === 'annotation' || ln === 'tracked-changes' || ln === 'sequence-decls' || ln === 'variable-decls' || ln === 'user-field-decls' || ln === 'forms' || ln === 'index-title-template' || ln === 'table-of-content-source') continue;
      else out += await flow(c, D, k); // bilinmeyen kapsayıcılar: içindeki metni göster
    }
    return out;
  }
  async function table(t, D, k) {
    var h = '<table class="odfTable">', rows = 0;
    var walk = async function (el) {
      for (var r = el.firstElementChild; r; r = r.nextElementSibling) {
        var ln = r.localName;
        if (ln === 'table-header-rows' || ln === 'table-rows' || ln === 'table-row-group') { await walk(r); continue; }
        if (ln !== 'table-row') continue;
        var rep = Math.min(+at(r, 'table', 'number-rows-repeated') || 1, 50);
        var row = '<tr>', cells = 0, empty = true;
        for (var c = r.firstElementChild; c; c = c.nextElementSibling) {
          if (c.localName === 'covered-table-cell') continue;
          if (c.localName !== 'table-cell') continue;
          var crep = Math.min(+at(c, 'table', 'number-columns-repeated') || 1, 60);
          var span = +at(c, 'table', 'number-columns-spanned') || 1, rspan = +at(c, 'table', 'number-rows-spanned') || 1;
          var inner = await flow(c, D, k);
          if (inner.replace(/<[^>]+>|&nbsp;/g, '').trim()) empty = false;
          for (var i = 0; i < crep && cells < 200; i++, cells++) row += '<td' + (span > 1 ? ' colspan="' + span + '"' : '') + (rspan > 1 ? ' rowspan="' + rspan + '"' : '') + '>' + inner + '</td>';
        }
        row += '</tr>';
        if (empty && rep > 1) rep = 1; // boş tekrar eden satırları sıkıştır
        for (var j = 0; j < rep && rows < 5000; j++, rows++) h += row;
      }
    };
    await walk(t);
    return h + '</table>';
  }
  async function frameInline(f, D, k) {
    var img = first(f, 'draw', 'image');
    var w = pt(at(f, 'svg', 'width')), hgt = pt(at(f, 'svg', 'height'));
    if (img) {
      var u = await D.image(at(img, 'xlink', 'href'));
      if (u) return '<img class="odfImg" src="' + u + '" alt="" style="' + (w ? 'width:' + w + 'pt;max-width:100%;' : '') + '">';
    }
    var tb = first(f, 'draw', 'text-box');
    return tb ? '<div class="odfBox">' + (await flow(tb, D, k)) + '</div>' : '';
  }

  async function text(buf, container) {
    var D = await open(buf);
    var body = first(D.content, 'office', 'text');
    if (!body) throw new Error('Bu OpenDocument dosyası metin belgesi değil.');
    var html = await flow(body, D, 0);
    container.innerHTML = '<article class="page odf">' + (html.replace(/<[^>]+>|&nbsp;/g, '').trim() || /<img/.test(html) ? html : '<p><i>Belge boş görünüyor.</i></p>') + '</article>';
  }

  async function slides(buf, container, onProgress) {
    var D = await open(buf);
    var pres = first(D.content, 'office', 'presentation');
    if (!pres) throw new Error('Bu OpenDocument dosyası sunum değil.');
    // sayfa boyutu (ana sayfa düzeninden)
    var W = 28 * 28.3465, H = 15.75 * 28.3465;
    var pl = D.styles ? D.styles.getElementsByTagNameNS(NS.style, 'page-layout-properties') : [];
    for (var i = 0; i < pl.length; i++) { var pw = pt(at(pl[i], 'fo', 'page-width')), ph = pt(at(pl[i], 'fo', 'page-height')); if (pw && ph) { W = pw; H = ph; break; } }
    var pages = Array.prototype.filter.call(pres.children, function (e) { return e.localName === 'page'; });
    container.innerHTML = '';
    var deck = document.createElement('div');
    deck.className = 'deck';
    deck.style.setProperty('--ar', String(W / H));
    container.appendChild(deck);
    var setK = function () {
      var s = deck.querySelector('.slide'), w = (s && s.clientWidth) || deck.clientWidth || 360;
      deck.style.setProperty('--k', (w / W) + 'px');
    };
    setK(); window.addEventListener('resize', setK);
    var pc = function (v, tot) { return (pt(v) / tot * 100) + '%'; };
    for (var p = 0; p < pages.length; p++) {
      if (onProgress) onProgress(p + 1, pages.length);
      var html = '';
      var shapes = kids(pages[p]);
      for (var s = 0; s < shapes.length; s++) {
        var el = shapes[s], ln = el.localName;
        if (ln === 'notes' || ln === 'forms' || ln === 'animations') continue;
        if (ln === 'g') { shapes.splice.apply(shapes, [s + 1, 0].concat(kids(el))); continue; }
        var x = at(el, 'svg', 'x'), y = at(el, 'svg', 'y'), w = at(el, 'svg', 'width'), h = at(el, 'svg', 'height');
        var box = 'left:' + pc(x, W) + ';top:' + pc(y, H) + ';width:' + pc(w, W) + ';height:' + pc(h, H) + ';';
        var raw = D.styleCss(at(el, 'draw', 'style-name') || at(el, 'pres', 'style-name'));
        var fill = /--fill:([^;]+);/.exec(raw);
        var cls = at(el, 'pres', 'class');
        var defSize = cls === 'title' ? 44 : cls === 'subtitle' ? 32 : 18;
        var inner = '';
        var img = first(el, 'draw', 'image');
        var tb = first(el, 'draw', 'text-box');
        if (img && ln === 'frame' && !tb) {
          var u = await D.image(at(img, 'xlink', 'href'));
          if (u) { html += '<img class="pic" src="' + u + '" style="' + box + 'object-fit:contain">'; continue; }
        }
        if (tb) inner = await flow(tb, D, 1);
        else if (first(el, 'table', 'table')) inner = await table(first(el, 'table', 'table'), D, 1);
        else if (el.getElementsByTagNameNS(NS.text, 'p').length) inner = await flow(el, D, 1);
        if (!inner && !fill) continue;
        var align = cls === 'title' || cls === 'subtitle' ? 'justify-content:center;text-align:center;' : '';
        html += '<div class="sh odfShape" style="' + box + (fill ? 'background:' + fill[1] + ';' : '') + 'font-size:calc(var(--k) * ' + defSize + ');' + align + '">' + inner + '</div>';
      }
      var wrap = document.createElement('div');
      wrap.className = 'slideWrap';
      var bgCss = D.styleCss(at(pages[p], 'draw', 'style-name')), bgf = /--fill:([^;]+);/.exec(bgCss);
      wrap.innerHTML = '<div class="slideNo">Slayt ' + (p + 1) + ' / ' + pages.length + '</div>' +
        '<div class="slide" style="padding-bottom:' + (H / W * 100) + '%;' + (bgf ? 'background:' + bgf[1] : '') + '">' + html + '</div>';
      deck.appendChild(wrap);
      if (p === 0) setK();
    }
    setK();
    return pages.length;
  }

  window.OdfView = { text: text, slides: slides };
})();
