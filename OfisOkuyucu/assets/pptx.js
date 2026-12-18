/* PPTX çizici: slaytları HTML olarak (konum, dolgu, metin, resim, tablo) yeniden kurar. */
(function () {
  var EMU_PT = 12700;

  /* ---- XML yardımcıları ---- */
  function kids(el, name) {
    var r = [];
    if (!el) return r;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) r.push(c);
    return r;
  }
  function kid(el, name) {
    if (!el) return null;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c;
    return null;
  }
  function path(el) { // path(el, 'a', 'b', 'c')
    for (var i = 1; i < arguments.length && el; i++) el = kid(el, arguments[i]);
    return el;
  }
  function desc(el, name) { return el ? el.getElementsByTagNameNS('*', name)[0] || null : null; }
  function num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
  function attrR(el, name) { // r:id / r:embed (namespace önekinden bağımsız)
    if (!el) return null;
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.localName === name && a.prefix) return a.value;
    }
    return null;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function resolve(dir, target) {
    if (target.charAt(0) === '/') return target.substring(1);
    var parts = dir ? dir.split('/') : [];
    target.split('/').forEach(function (s) {
      if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s);
    });
    return parts.join('/');
  }

  /* ---- Renk ---- */
  function hexToRgb(h) { return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      var d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    function f(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    if (s === 0) return [l * 255, l * 255, l * 255];
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }
  var PRST = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', darkGray: 'A9A9A9', lightGray: 'D3D3D3' };

  function Ctx(theme, clrMap) { this.theme = theme; this.clrMap = clrMap; }
  Ctx.prototype.color = function (holder) { // holder: solidFill benzeri, içinde *Clr olan eleman
    if (!holder) return null;
    var c = null;
    for (var e = holder.firstElementChild; e; e = e.nextElementSibling) {
      if (/Clr$/.test(e.localName)) { c = e; break; }
    }
    if (!c) return null;
    var hex = null;
    if (c.localName === 'srgbClr') hex = c.getAttribute('val');
    else if (c.localName === 'sysClr') hex = c.getAttribute('lastClr') || (c.getAttribute('val') === 'window' ? 'FFFFFF' : '000000');
    else if (c.localName === 'prstClr') hex = PRST[c.getAttribute('val')] || '000000';
    else if (c.localName === 'schemeClr') {
      var v = c.getAttribute('val');
      if (v === 'phClr') v = this.phClr || 'tx1';
      if (this.clrMap[v]) v = this.clrMap[v];
      hex = this.theme.colors[v] || '000000';
    } else if (c.localName === 'scrgbClr') {
      hex = [c.getAttribute('r'), c.getAttribute('g'), c.getAttribute('b')].map(function (x) {
        var n = Math.round(num(x, 0) / 100000 * 255); return ('0' + n.toString(16)).slice(-2);
      }).join('');
    }
    if (!hex) return null;
    var rgb = hexToRgb(hex), alpha = 1;
    var lumMod = 1, lumOff = 0, shade = null, tint = null;
    kids(c).forEach(function (m) {
      var val = num(m.getAttribute('val'), 100000) / 100000;
      if (m.localName === 'lumMod') lumMod = val;
      else if (m.localName === 'lumOff') lumOff = val;
      else if (m.localName === 'alpha') alpha = val;
      else if (m.localName === 'shade') shade = val;
      else if (m.localName === 'tint') tint = val;
    });
    if (lumMod !== 1 || lumOff !== 0) {
      var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
      hsl[2] = Math.max(0, Math.min(1, hsl[2] * lumMod + lumOff));
      rgb = hslToRgb(hsl[0], hsl[1], hsl[2]);
    }
    if (shade !== null) rgb = rgb.map(function (x) { return x * shade; });
    if (tint !== null) rgb = rgb.map(function (x) { return x + (255 - x) * (1 - tint); });
    rgb = rgb.map(function (x) { return Math.round(Math.max(0, Math.min(255, x))); });
    return alpha < 1 ? 'rgba(' + rgb.join(',') + ',' + alpha.toFixed(2) + ')' : 'rgb(' + rgb.join(',') + ')';
  };

  /* ---- Paket okuma ---- */
  function Pkg(zip) { this.zip = zip; this.xmlCache = {}; this.relCache = {}; this.blobCache = {}; }
  Pkg.prototype.xml = function (p) {
    var self = this;
    if (this.xmlCache[p]) return this.xmlCache[p];
    var f = this.zip.file(p);
    var pr = f ? f.async('string').then(function (s) { return new DOMParser().parseFromString(s, 'application/xml'); }) : Promise.resolve(null);
    return (self.xmlCache[p] = pr);
  };
  Pkg.prototype.rels = function (p) {
    if (this.relCache[p]) return this.relCache[p];
    var dir = p.substring(0, p.lastIndexOf('/')), name = p.substring(p.lastIndexOf('/') + 1);
    return (this.relCache[p] = this.xml(dir + '/_rels/' + name + '.rels').then(function (d) {
      var m = {};
      if (d) kids(d.documentElement, 'Relationship').forEach(function (r) {
        m[r.getAttribute('Id')] = {
          target: r.getAttribute('TargetMode') === 'External' ? null : resolve(dir, r.getAttribute('Target')),
          type: (r.getAttribute('Type') || '').split('/').pop()
        };
      });
      return m;
    }));
  };
  var MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' };
  Pkg.prototype.image = function (p) {
    if (!p) return Promise.resolve(null);
    if (this.blobCache[p]) return this.blobCache[p];
    var ext = p.split('.').pop().toLowerCase();
    var f = this.zip.file(p);
    if (!f || !MIME[ext]) return Promise.resolve(null); // emf/wmf vb. tarayıcıda çizilemez
    return (this.blobCache[p] = f.async('uint8array').then(function (b) {
      return URL.createObjectURL(new Blob([b], { type: MIME[ext] }));
    }));
  };
  function relOfType(rels, type) {
    for (var k in rels) if (rels[k].type === type) return rels[k].target;
    return null;
  }

  function parseTheme(doc) {
    var t = { colors: {}, major: null, minor: null };
    if (!doc) return t;
    var cs = desc(doc, 'clrScheme');
    kids(cs).forEach(function (c) {
      var v = c.firstElementChild;
      if (!v) return;
      t.colors[c.localName] = v.localName === 'srgbClr' ? v.getAttribute('val') : (v.getAttribute('lastClr') || '000000');
    });
    var mj = desc(doc, 'majorFont'), mn = desc(doc, 'minorFont');
    t.major = mj && kid(mj, 'latin') ? kid(mj, 'latin').getAttribute('typeface') : null;
    t.minor = mn && kid(mn, 'latin') ? kid(mn, 'latin').getAttribute('typeface') : null;
    return t;
  }

  /* ---- Yer tutucu eşleme ---- */
  function phOf(sp) {
    var nv = kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || kid(sp, 'nvGraphicFramePr');
    var ph = nv ? path(nv, 'nvPr', 'ph') : null;
    if (!ph) return null;
    return { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') };
  }
  function findPh(tree, ph) {
    if (!tree || !ph) return null;
    var list = kids(tree).filter(function (e) { return e.localName === 'sp'; });
    var norm = function (t) { return t === 'ctrTitle' ? 'title' : (t === 'subTitle' || t === 'obj') ? 'body' : t; };
    var i, p;
    if (ph.idx != null) for (i = 0; i < list.length; i++) { p = phOf(list[i]); if (p && p.idx === ph.idx) return list[i]; }
    for (i = 0; i < list.length; i++) { p = phOf(list[i]); if (p && p.type === ph.type) return list[i]; }
    for (i = 0; i < list.length; i++) { p = phOf(list[i]); if (p && norm(p.type) === norm(ph.type)) return list[i]; }
    return null;
  }
  function xfrmOf(sp) {
    var x = path(sp, 'spPr', 'xfrm') || path(sp, 'grpSpPr', 'xfrm') || kid(sp, 'xfrm');
    if (!x) return null;
    var off = kid(x, 'off'), ext = kid(x, 'ext');
    if (!off || !ext) return null;
    return {
      x: num(off.getAttribute('x'), 0), y: num(off.getAttribute('y'), 0),
      cx: num(ext.getAttribute('cx'), 0), cy: num(ext.getAttribute('cy'), 0),
      rot: num(x.getAttribute('rot'), 0) / 60000, flipH: x.getAttribute('flipH') === '1', flipV: x.getAttribute('flipV') === '1',
      el: x
    };
  }

  /* ---- Bir slaydın çizimi ---- */
  function SlideRender(pkg, S) {
    this.pkg = pkg; this.S = S; // S: { cx, cy }
  }

  SlideRender.prototype.box = function (xf, T) {
    var p = T({ x: xf.x, y: xf.y, cx: xf.cx, cy: xf.cy });
    var S = this.S;
    var st = 'left:' + (p.x / S.cx * 100) + '%;top:' + (p.y / S.cy * 100) + '%;width:' + (p.cx / S.cx * 100) + '%;height:' + (p.cy / S.cy * 100) + '%;';
    var tr = [];
    if (xf.rot) tr.push('rotate(' + xf.rot + 'deg)');
    if (xf.flipH) tr.push('scaleX(-1)');
    if (xf.flipV) tr.push('scaleY(-1)');
    if (tr.length) st += 'transform:' + tr.join(' ') + ';';
    return st;
  };
  SlideRender.prototype.pct = function (emu) { return (emu / this.S.cx * 100) + '%'; };

  // Seviye özelliği: zincirdeki lstStyle'lardan lvlNpPr içinden ilk bulunanı döndür
  function lvlLookup(chain, lvl, fn) {
    for (var i = 0; i < chain.length; i++) {
      var st = chain[i];
      if (!st) continue;
      var lp = kid(st, 'lvl' + (lvl + 1) + 'pPr');
      if (lp) { var v = fn(lp); if (v != null) return v; }
    }
    return null;
  }

  SlideRender.prototype.text = function (txBody, chain, ctx, opts) {
    if (!txBody) return '';
    var self = this;
    var bodyPr = kid(txBody, 'bodyPr');
    var chainBody = opts.bodyPrChain || [];
    function bp(attr, d) {
      var all = [bodyPr].concat(chainBody);
      for (var i = 0; i < all.length; i++) if (all[i] && all[i].getAttribute(attr) != null) return all[i].getAttribute(attr);
      return d;
    }
    var anchor = bp('anchor', 't');
    var lIns = num(bp('lIns'), 91440), rIns = num(bp('rIns'), 91440), tIns = num(bp('tIns'), 45720), bIns = num(bp('bIns'), 45720);
    var wrapNone = bp('wrap') === 'none';
    var scale = 1, lnRed = 0;
    var auto = bodyPr ? kid(bodyPr, 'normAutofit') : null;
    if (auto) { scale = num(auto.getAttribute('fontScale'), 100000) / 100000; lnRed = num(auto.getAttribute('lnSpcReduction'), 0) / 100000; }
    var fullChain = [kid(txBody, 'lstStyle')].concat(chain);

    var just = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
    var html = '<div class="tx" style="justify-content:' + just + ';padding:' + self.pct(tIns) + ' ' + self.pct(rIns) + ' ' + self.pct(bIns) + ' ' + self.pct(lIns) + ';' + (wrapNone ? 'white-space:nowrap;' : '') + (opts.isStatic ? 'position:static;' : '') + '">';
    var autoNum = {};
    kids(txBody, 'p').forEach(function (p) {
      var pPr = kid(p, 'pPr');
      var lvl = pPr ? num(pPr.getAttribute('lvl'), 0) : 0;
      function pp(fn) {
        if (pPr) { var v = fn(pPr); if (v != null) return v; }
        return lvlLookup(fullChain, lvl, fn);
      }
      var algn = pp(function (e) { return e.getAttribute('algn'); }) || 'l';
      var defSz = pp(function (e) { var d = kid(e, 'defRPr'); return d && d.getAttribute('sz') ? num(d.getAttribute('sz')) : null; }) || 1800;
      var defBold = pp(function (e) { var d = kid(e, 'defRPr'); return d && d.getAttribute('b') != null ? d.getAttribute('b') === '1' : null; });
      var defItalic = pp(function (e) { var d = kid(e, 'defRPr'); return d && d.getAttribute('i') != null ? d.getAttribute('i') === '1' : null; });
      var colFn = function (e) { var d = kid(e, 'defRPr'); return d ? ctx.color(kid(d, 'solidFill')) : null; };
      var ownColor = (pPr && colFn(pPr)) || lvlLookup([kid(txBody, 'lstStyle')], lvl, colFn);
      var defColor = ownColor || opts.fontColor || pp(colFn) || ctx.color(mk('tx1'));
      var defFont = pp(function (e) { var d = kid(e, 'defRPr'); return d && kid(d, 'latin') ? kid(d, 'latin').getAttribute('typeface') : null; }) || opts.font;
      var marL = pp(function (e) { return e.getAttribute('marL') != null ? num(e.getAttribute('marL')) : null; }) || 0;
      var indent = pp(function (e) { return e.getAttribute('indent') != null ? num(e.getAttribute('indent')) : null; }) || 0;
      var lnPct = pp(function (e) { var s = path(e, 'lnSpc', 'spcPct'); return s ? num(s.getAttribute('val')) / 100000 : null; });
      var spcBef = pp(function (e) { var s = path(e, 'spcBef', 'spcPts'); return s ? num(s.getAttribute('val')) / 100 : null; }) || 0;
      var spcAft = pp(function (e) { var s = path(e, 'spcAft', 'spcPts'); return s ? num(s.getAttribute('val')) / 100 : null; }) || 0;

      // Madde işareti
      var bullet = null;
      var buNone = pPr && kid(pPr, 'buNone');
      if (!buNone) {
        var bu = pp(function (e) {
          if (kid(e, 'buNone')) return { none: true };
          var c = kid(e, 'buChar'); if (c) return { ch: c.getAttribute('char') };
          var a = kid(e, 'buAutoNum'); if (a) return { auto: a.getAttribute('type') || 'arabicPeriod', start: num(a.getAttribute('startAt'), 1) };
          return null;
        });
        if (bu && !bu.none) {
          if (bu.ch) bullet = bu.ch;
          else {
            var key = lvl + bu.auto; autoNum[key] = (autoNum[key] || bu.start - 1) + 1;
            var n = autoNum[key];
            bullet = /alphaLc/.test(bu.auto) ? String.fromCharCode(96 + n) : /alphaUc/.test(bu.auto) ? String.fromCharCode(64 + n) : /romanLc/.test(bu.auto) ? roman(n).toLowerCase() : /romanUc/.test(bu.auto) ? roman(n) : String(n);
            bullet += /Paren(R|Both)/.test(bu.auto) ? ')' : '.';
          }
        }
      }
      // Wingdings madde karakterlerini okunur hale getir
      if (bullet && /[-§Ø]/.test(bullet)) bullet = '•';

      var runs = '', firstSz = null;
      kids(p).forEach(function (r) {
        if (r.localName === 'br') { runs += '<br>'; return; }
        if (r.localName !== 'r' && r.localName !== 'fld') return;
        var t = kid(r, 't'); var s = t ? t.textContent : '';
        var rPr = kid(r, 'rPr');
        var sz = rPr && rPr.getAttribute('sz') ? num(rPr.getAttribute('sz')) : defSz;
        if (firstSz === null) firstSz = sz;
        var b = rPr && rPr.getAttribute('b') != null ? rPr.getAttribute('b') === '1' : defBold;
        var it = rPr && rPr.getAttribute('i') != null ? rPr.getAttribute('i') === '1' : defItalic;
        var u = rPr && rPr.getAttribute('u') && rPr.getAttribute('u') !== 'none';
        var strike = rPr && rPr.getAttribute('strike') && rPr.getAttribute('strike') !== 'noStrike';
        var col = (rPr && ctx.color(kid(rPr, 'solidFill'))) || defColor;
        var font = rPr && kid(rPr, 'latin') ? kid(rPr, 'latin').getAttribute('typeface') : defFont;
        var base = rPr ? num(rPr.getAttribute('baseline'), 0) : 0;
        var hl = rPr ? ctx.color(kid(rPr, 'highlight')) : null;
        var st = 'font-size:calc(var(--k) * ' + (sz / 100 * scale).toFixed(2) + ');color:' + col + ';';
        if (b) st += 'font-weight:700;';
        if (it) st += 'font-style:italic;';
        if (u || strike) st += 'text-decoration:' + (u ? 'underline ' : '') + (strike ? 'line-through' : '') + ';';
        if (font) st += 'font-family:' + fontCss(font, ctx.theme) + ';';
        if (base) st += 'vertical-align:' + (base > 0 ? 'super' : 'sub') + ';font-size:calc(var(--k) * ' + (sz / 100 * scale * 0.65).toFixed(2) + ');';
        if (hl) st += 'background:' + hl + ';';
        runs += '<span style="' + st + '">' + esc(s).replace(/\t/g, '&emsp;') + '</span>';
      });
      var endRPr = kid(p, 'endParaRPr');
      var szP = firstSz || (endRPr && endRPr.getAttribute('sz') ? num(endRPr.getAttribute('sz')) : defSz);
      var ta = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : 'left';
      var lh = lnPct ? Math.max(0.6, lnPct * 1.2 * (1 - lnRed)) : (1.2 * (1 - lnRed));
      var pst = 'text-align:' + ta + ';font-size:calc(var(--k) * ' + (szP / 100 * scale).toFixed(2) + ');line-height:' + lh.toFixed(2) + ';';
      if (spcBef) pst += 'margin-top:calc(var(--k) * ' + (spcBef * scale).toFixed(2) + ');';
      if (spcAft) pst += 'margin-bottom:calc(var(--k) * ' + (spcAft * scale).toFixed(2) + ');';
      if (marL || indent) pst += 'padding-left:' + self.pct(marL) + ';text-indent:' + self.pct(indent) + ';';
      if (!runs) runs = '&#8203;';
      var bstr = '';
      if (bullet) {
        var buClr = pp(function (e) { return ctx.color(kid(e, 'buClr')); }) || defColor;
        bstr = '<span style="color:' + buClr + ';display:inline-block;min-width:' + (indent < 0 ? self.pct(-indent) : '1em') + ';text-indent:0">' + esc(bullet) + '</span>';
      }
      html += '<p style="' + pst + '">' + bstr + runs + '</p>';
    });
    return html + '</div>';
  };

  function mk(scheme) { // sahte solidFill > schemeClr
    var d = new DOMParser().parseFromString('<f xmlns:a="a"><a:schemeClr val="' + scheme + '"/></f>', 'application/xml');
    return d.documentElement;
  }
  function roman(n) {
    var v = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1], s = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'], r = '';
    for (var i = 0; i < v.length; i++) while (n >= v[i]) { r += s[i]; n -= v[i]; }
    return r;
  }
  function fontCss(f, theme) {
    if (f === '+mj-lt') f = theme.major; else if (f === '+mn-lt') f = theme.minor;
    if (!f || f.charAt(0) === '+') return 'sans-serif';
    return "'" + f.replace(/['"]/g, '') + "',sans-serif";
  }

  SlideRender.prototype.fill = function (spPr, style, ctx) {
    if (spPr) {
      if (kid(spPr, 'noFill')) return null;
      var sf = kid(spPr, 'solidFill'); if (sf) return ctx.color(sf);
      var gf = kid(spPr, 'gradFill');
      if (gf) {
        var stops = kids(kid(gf, 'gsLst'), 'gs').map(function (g) { return ctx.color(g) + ' ' + (num(g.getAttribute('pos'), 0) / 1000) + '%'; });
        var lin = kid(gf, 'lin'); var ang = lin ? num(lin.getAttribute('ang'), 0) / 60000 + 90 : 180;
        return stops.length ? 'linear-gradient(' + ang + 'deg,' + stops.join(',') + ')' : null;
      }
      if (kid(spPr, 'blipFill')) return null;
    }
    var fr = style ? kid(style, 'fillRef') : null;
    if (fr && num(fr.getAttribute('idx'), 0) > 0) return ctx.color(fr);
    return null;
  };
  SlideRender.prototype.line = function (spPr, style, ctx) {
    var ln = spPr ? kid(spPr, 'ln') : null;
    if (ln && kid(ln, 'noFill')) return null;
    var w = ln && ln.getAttribute('w') ? num(ln.getAttribute('w')) : 12700;
    var col = ln ? ctx.color(kid(ln, 'solidFill')) : null;
    if (!col) {
      var lr = style ? kid(style, 'lnRef') : null;
      if (lr && num(lr.getAttribute('idx'), 0) > 0 && !(ln && kid(ln, 'noFill'))) col = ctx.color(lr);
    }
    if (!col) return null;
    var dash = ln && kid(ln, 'prstDash') && kid(ln, 'prstDash').getAttribute('val') !== 'solid' ? 'dashed' : 'solid';
    return { w: w, col: col, dash: dash };
  };

  // Ağaçtaki şekilleri çiz. src: {tree, rels, ctx, layoutTree, masterTree, masterStyles, isSlide}
  SlideRender.prototype.tree = async function (tree, src, T) {
    var out = '';
    var list = kids(tree);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      try { out += await this.shape(el, src, T); } catch (e) { console.warn('şekil atlandı', e); }
    }
    return out;
  };

  SlideRender.prototype.shape = async function (el, src, T) {
    var ln = el.localName, ctx = src.ctx, self = this;
    if (ln === 'AlternateContent') {
      var ch = kid(el, 'Choice'), fb = kid(el, 'Fallback');
      var inner = (fb && fb.firstElementChild) ? fb : ch;
      return inner ? this.tree(inner, src, T) : '';
    }
    if (ln === 'grpSp') {
      var gx = xfrmOf(el);
      if (!gx) return this.tree(el, src, T);
      var x = gx.el, chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt');
      var cox = num(chOff && chOff.getAttribute('x'), 0), coy = num(chOff && chOff.getAttribute('y'), 0);
      var cex = num(chExt && chExt.getAttribute('cx'), gx.cx) || 1, cey = num(chExt && chExt.getAttribute('cy'), gx.cy) || 1;
      var sx = gx.cx / cex, sy = gx.cy / cey;
      var T2 = function (r) {
        return T({ x: gx.x + (r.x - cox) * sx, y: gx.y + (r.y - coy) * sy, cx: r.cx * sx, cy: r.cy * sy });
      };
      return this.tree(el, src, T2);
    }
    var ph = phOf(el);
    if (!src.isSlide && ph) return ''; // yerleşim/asıl slayttaki yer tutucular gösterilmez
    if (ph && /^(dt|ftr|sldNum)$/.test(ph.type) && !kid(el, 'txBody')) return '';

    var layoutPh = ph ? findPh(src.layoutTree, ph) : null;
    var masterPh = ph ? findPh(src.masterTree, ph) || (layoutPh ? findPh(src.masterTree, phOf(layoutPh)) : null) : null;
    var xf = xfrmOf(el) || (layoutPh && xfrmOf(layoutPh)) || (masterPh && xfrmOf(masterPh));
    if (!xf && ln !== 'graphicFrame') return '';

    if (ln === 'sp') {
      var spPr = kid(el, 'spPr'), style = kid(el, 'style');
      var fill = this.fill(spPr, style, ctx);
      if (!fill && (!spPr || !spPr.firstElementChild) && layoutPh) fill = this.fill(kid(layoutPh, 'spPr'), null, ctx);
      var line = this.line(spPr, style, ctx);
      var geom = path(spPr, 'prstGeom'); var g = geom ? geom.getAttribute('prst') : 'rect';
      var st = this.box(xf, T);
      if (fill) st += 'background:' + fill + ';';
      if (line) st += 'border:calc(var(--k) * ' + (line.w / EMU_PT).toFixed(2) + ') ' + line.dash + ' ' + line.col + ';';
      if (g === 'ellipse') st += 'border-radius:50%;';
      else if (g === 'roundRect') st += 'border-radius:calc(var(--k) * 8);';
      var blip = path(spPr, 'blipFill', 'blip');
      var inner = '';
      if (blip) {
        var r = src.rels[attrR(blip, 'embed')];
        var url = r ? await this.pkg.image(r.target) : null;
        if (url) st += 'background:url(' + url + ') center/100% 100% no-repeat;';
      }
      // Metin stil zinciri
      var chain = [];
      if (layoutPh) chain.push(path(layoutPh, 'txBody', 'lstStyle'));
      if (masterPh) chain.push(path(masterPh, 'txBody', 'lstStyle'));
      var t = ph ? ph.type : null;
      var ms = src.masterStyles;
      if (ms) chain.push(t === 'title' || t === 'ctrTitle' ? kid(ms, 'titleStyle') : (ph ? kid(ms, 'bodyStyle') : kid(ms, 'otherStyle')));
      if (!ph && src.defaultTextStyle) chain.push(src.defaultTextStyle);
      var fontRef = style ? kid(style, 'fontRef') : null;
      var bodyPrChain = [layoutPh ? path(layoutPh, 'txBody', 'bodyPr') : null, masterPh ? path(masterPh, 'txBody', 'bodyPr') : null];
      inner += this.text(kid(el, 'txBody'), chain, ctx, {
        fontColor: fontRef ? ctx.color(fontRef) : null,
        font: fontRef && fontRef.getAttribute('idx') === 'major' ? '+mj-lt' : '+mn-lt',
        bodyPrChain: bodyPrChain
      });
      return '<div class="sh" style="' + st + '">' + inner + '</div>';
    }
    if (ln === 'pic') {
      var b = path(el, 'blipFill', 'blip');
      var rr = b ? src.rels[attrR(b, 'embed')] : null;
      var u = rr ? await this.pkg.image(rr.target) : null;
      var bs = this.box(xf, T);
      if (!u) return '<div class="ph" style="' + bs + '">Görsel</div>';
      // kırpma
      var sr = path(el, 'blipFill', 'srcRect');
      if (sr) {
        var l = num(sr.getAttribute('l'), 0) / 1000, tp = num(sr.getAttribute('t'), 0) / 1000, rt = num(sr.getAttribute('r'), 0) / 1000, bt = num(sr.getAttribute('b'), 0) / 1000;
        if (l || tp || rt || bt) {
          var w = 100 - l - rt, h = 100 - tp - bt;
          if (w > 0 && h > 0) {
            return '<div class="sh" style="' + bs + 'overflow:hidden"><img src="' + u + '" style="position:absolute;width:' + (10000 / w) + '%;height:' + (10000 / h) + '%;left:' + (-l * 100 / w) + '%;top:' + (-tp * 100 / h) + '%"></div>';
          }
        }
      }
      return '<img class="pic" src="' + u + '" style="' + bs + '">';
    }
    if (ln === 'cxnSp') {
      var p = T({ x: xf.x, y: xf.y, cx: xf.cx, cy: xf.cy });
      var lnS = this.line(kid(el, 'spPr'), kid(el, 'style'), ctx) || { w: 12700, col: '#000', dash: 'solid' };
      var S = this.S;
      var x1 = xf.flipH ? p.x + p.cx : p.x, x2 = xf.flipH ? p.x : p.x + p.cx;
      var y1 = xf.flipV ? p.y + p.cy : p.y, y2 = xf.flipV ? p.y : p.y + p.cy;
      return '<svg class="sh" style="left:0;top:0;width:100%;height:100%;overflow:visible" viewBox="0 0 ' + S.cx + ' ' + S.cy + '" preserveAspectRatio="none"><line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + lnS.col + '" stroke-width="' + lnS.w + '"' + (lnS.dash === 'dashed' ? ' stroke-dasharray="' + lnS.w * 4 + ' ' + lnS.w * 3 + '"' : '') + '/></svg>';
    }
    if (ln === 'graphicFrame') {
      var gxf = xfrmOf(el);
      if (!gxf) return '';
      var bx = this.box(gxf, T);
      var gd = path(el, 'graphic', 'graphicData');
      var tbl = gd ? kid(gd, 'tbl') : null;
      if (tbl) return '<div class="sh" style="' + bx + '">' + this.table(tbl, src) + '</div>';
      var uri = gd ? gd.getAttribute('uri') || '' : '';
      if (/chart/.test(uri) && window.OOChart) { // grafik: kendi XML'inden SVG olarak çiz
        var cEl = desc(gd, 'chart'), cr = cEl ? src.rels[attrR(cEl, 'id')] : null;
        if (cr && cr.target) {
          try {
            var cDoc = await this.pkg.xml(cr.target);
            var svgS = OOChart.svg(cDoc, gxf.cx / Math.max(1, gxf.cy));
            if (svgS) return '<div class="sh" style="' + bx + '">' + svgS + '</div>';
          } catch (e) { console.warn('grafik çizilemedi', e); }
        }
      }
      var label = /chart/.test(uri) ? 'Grafik' : /diagram/.test(uri) ? 'SmartArt' : 'Nesne';
      // Grafiğin/nesnenin önizleme resmi varsa onu göster
      return '<div class="ph" style="' + bx + '">' + label + '</div>';
    }
    return '';
  };

  SlideRender.prototype.table = function (tbl, src) {
    var self = this, ctx = src.ctx;
    var cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map(function (c) { return num(c.getAttribute('w'), 0); });
    var total = cols.reduce(function (a, b) { return a + b; }, 0) || 1;
    var h = '<table class="ptbl"><colgroup>' + cols.map(function (w) { return '<col style="width:' + (w / total * 100) + '%">'; }).join('') + '</colgroup>';
    var tblPr = kid(tbl, 'tblPr');
    var firstRow = tblPr && tblPr.getAttribute('firstRow') === '1';
    var bandRow = tblPr && tblPr.getAttribute('bandRow') === '1';
    kids(tbl, 'tr').forEach(function (tr, ri) {
      h += '<tr>';
      kids(tr, 'tc').forEach(function (tc) {
        if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') return;
        var tcPr = kid(tc, 'tcPr');
        var fill = tcPr ? self.fill(tcPr, null, ctx) : null;
        if (!fill && firstRow && ri === 0) fill = ctx.color(mk('accent1'));
        else if (!fill && bandRow && ri % 2 === 1) fill = 'rgba(0,0,0,.05)';
        var fc = (firstRow && ri === 0 && !(tcPr && kid(tcPr, 'solidFill'))) ? '#fff' : null;
        var attrs = '';
        if (tc.getAttribute('gridSpan')) attrs += ' colspan="' + tc.getAttribute('gridSpan') + '"';
        if (tc.getAttribute('rowSpan')) attrs += ' rowspan="' + tc.getAttribute('rowSpan') + '"';
        h += '<td' + attrs + ' style="position:relative;' + (fill ? 'background:' + fill + ';' : '') + '">' +
          self.text(kid(tc, 'txBody'), [src.defaultTextStyle], ctx, { fontColor: fc, isStatic: true }) + '</td>';
      });
      h += '</tr>';
    });
    return h + '</table>';
  };

  SlideRender.prototype.background = async function (cSlds, ctx) {
    for (var i = 0; i < cSlds.length; i++) {
      var bg = cSlds[i].el ? kid(cSlds[i].el, 'bg') : null;
      if (!bg) continue;
      var bgPr = kid(bg, 'bgPr');
      if (bgPr) {
        var blip = path(bgPr, 'blipFill', 'blip');
        if (blip) {
          var r = cSlds[i].rels[attrR(blip, 'embed')];
          var u = r ? await this.pkg.image(r.target) : null;
          if (u) return 'background:url(' + u + ') center/100% 100% no-repeat;';
        }
        var f = this.fill(bgPr, null, ctx);
        if (f) return 'background:' + f + ';';
      }
      var bgRef = kid(bg, 'bgRef');
      if (bgRef) { var c = ctx.color(bgRef); if (c) return 'background:' + c + ';'; }
    }
    return 'background:' + (ctx.color(mk('bg1')) || '#fff') + ';';
  };

  /* ---- Ana giriş ---- */
  async function render(buffer, container, onProgress) {
    var zip = await JSZip.loadAsync(buffer);
    var pkg = new Pkg(zip);
    var presPath = 'ppt/presentation.xml';
    var ct = await pkg.xml('[Content_Types].xml');
    if (ct) kids(ct.documentElement, 'Override').forEach(function (o) {
      if (/presentationml\.(presentation|slideshow|template)\.main/.test(o.getAttribute('ContentType'))) presPath = o.getAttribute('PartName').replace(/^\//, '');
    });
    var pres = await pkg.xml(presPath);
    if (!pres) throw new Error('Sunum içeriği bulunamadı.');
    var presRels = await pkg.rels(presPath);
    var sz = desc(pres, 'sldSz');
    var S = { cx: num(sz && sz.getAttribute('cx'), 9144000), cy: num(sz && sz.getAttribute('cy'), 6858000) };
    var defaultTextStyle = desc(pres, 'defaultTextStyle');
    var ids = kids(desc(pres, 'sldIdLst'), 'sldId').map(function (s) { return presRels[attrR(s, 'id')]; }).filter(Boolean);

    container.innerHTML = '';
    var deck = document.createElement('div');
    deck.className = 'deck';
    container.appendChild(deck);
    deck.style.setProperty('--ar', String(S.cx / S.cy));
    var setK = function () {
      var first = deck.querySelector('.slide');
      var w = (first && first.clientWidth) || deck.clientWidth || 360;
      deck.style.setProperty('--k', (w / (S.cx / EMU_PT)) + 'px');
    };
    setK();
    window.addEventListener('resize', setK);

    var R = new SlideRender(pkg, S);
    for (var i = 0; i < ids.length; i++) {
      if (onProgress) onProgress(i + 1, ids.length);
      var slidePath = ids[i].target;
      var wrap = document.createElement('div');
      wrap.className = 'slideWrap';
      try {
        var sDoc = await pkg.xml(slidePath);
        if (sDoc.documentElement.getAttribute('show') === '0') continue; // gizli slayt
        var sRels = await pkg.rels(slidePath);
        var layoutPath = relOfType(sRels, 'slideLayout');
        var lDoc = layoutPath ? await pkg.xml(layoutPath) : null;
        var lRels = layoutPath ? await pkg.rels(layoutPath) : {};
        var masterPath = relOfType(lRels, 'slideMaster');
        var mDoc = masterPath ? await pkg.xml(masterPath) : null;
        var mRels = masterPath ? await pkg.rels(masterPath) : {};
        var themePath = relOfType(mRels, 'theme');
        var theme = parseTheme(themePath ? await pkg.xml(themePath) : null);
        var clrMap = {};
        var cm = mDoc ? desc(mDoc, 'clrMap') : null;
        if (cm) for (var a = 0; a < cm.attributes.length; a++) clrMap[cm.attributes[a].name] = cm.attributes[a].value;
        else clrMap = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
        var ovr = desc(sDoc, 'clrMapOvr');
        var ovrMap = ovr ? kid(ovr, 'overrideClrMapping') : null;
        if (ovrMap) for (var b = 0; b < ovrMap.attributes.length; b++) clrMap[ovrMap.attributes[b].name] = ovrMap.attributes[b].value;
        var ctx = new Ctx(theme, clrMap);

        var sC = desc(sDoc, 'cSld'), lC = lDoc ? desc(lDoc, 'cSld') : null, mC = mDoc ? desc(mDoc, 'cSld') : null;
        var sTree = path(sC, 'spTree'), lTree = path(lC, 'spTree'), mTree = path(mC, 'spTree');
        var masterStyles = mDoc ? desc(mDoc, 'txStyles') : null;
        var base = { ctx: ctx, layoutTree: lTree, masterTree: mTree, masterStyles: masterStyles, defaultTextStyle: defaultTextStyle };
        var id = function (r) { return r; };

        var bg = await R.background([{ el: sC, rels: sRels }, { el: lC, rels: lRels }, { el: mC, rels: mRels }], ctx);
        var html = '';
        var showMaster = sDoc.documentElement.getAttribute('showMasterSp') !== '0' && (!lDoc || lDoc.documentElement.getAttribute('showMasterSp') !== '0');
        if (mTree && showMaster) html += await R.tree(mTree, Object.assign({}, base, { rels: mRels, isSlide: false }), id);
        if (lTree && sDoc.documentElement.getAttribute('showMasterSp') !== '0') html += await R.tree(lTree, Object.assign({}, base, { rels: lRels, isSlide: false }), id);
        html += await R.tree(sTree, Object.assign({}, base, { rels: sRels, isSlide: true }), id);

        wrap.innerHTML = '<div class="slideNo">Slayt ' + (i + 1) + ' / ' + ids.length + '</div>' +
          '<div class="slide" style="padding-bottom:' + (S.cy / S.cx * 100) + '%;' + bg + '">' + html + '</div>';
      } catch (e) {
        console.error(e);
        wrap.innerHTML = '<div class="slideNo">Slayt ' + (i + 1) + '</div><div class="textSlide">Bu slayt gösterilemedi.</div>';
      }
      deck.appendChild(wrap);
      if (i === 0) setK();
    }
    setK();
    return ids.length;
  }

  window.PptxView = { render: render };
})();
