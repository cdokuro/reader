/* Eski ikili Office biçimleri (.doc / .ppt) için metin çıkarıcılar.
   Kapsayıcı (CFB/OLE) okuma SheetJS içindeki XLSX.CFB ile yapılır. */
(function () {
  function u8(x) {
    if (x instanceof Uint8Array) return x;
    return Uint8Array.from(x);
  }
  function openCfb(bytes) {
    return XLSX.CFB.read(bytes, { type: 'array' });
  }
  function stream(cfb, name) {
    var e = XLSX.CFB.find(cfb, name);
    return e && e.content ? u8(e.content) : null;
  }
  var dec1252 = new TextDecoder('windows-1252');
  var dec16 = new TextDecoder('utf-16le');

  /* ---------- Word 97-2003 (.doc) ---------- */
  function readDoc(bytes, opts) {
    var cfb = openCfb(bytes);
    var wd = stream(cfb, 'WordDocument');
    if (!wd) throw new Error('Bu bir Word belgesi değil.');
    var dv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
    var flags = dv.getUint16(0x0A, true);
    if (flags & 0x0100) throw new Error('Bu belge parola ile korunuyor.');
    var ccpText = dv.getUint32(0x4C, true);
    var tbl = stream(cfb, (flags & 0x0200) ? '1Table' : '0Table');
    var text = '';

    if (tbl && wd.byteLength > 0x1AA) {
      var fcClx = dv.getUint32(0x01A2, true), lcbClx = dv.getUint32(0x01A6, true);
      var tv = new DataView(tbl.buffer, tbl.byteOffset, tbl.byteLength);
      var p = fcClx, end = Math.min(fcClx + lcbClx, tbl.byteLength);
      while (p < end) {
        var clxt = tbl[p];
        if (clxt === 1) { p += 3 + tv.getInt16(p + 1, true); continue; }
        if (clxt !== 2) break;
        var lcb = tv.getUint32(p + 1, true); p += 5;
        var n = (lcb - 4) / 12;
        var parts = [];
        for (var i = 0; i < n; i++) {
          var cpStart = tv.getUint32(p + i * 4, true), cpEnd = tv.getUint32(p + (i + 1) * 4, true);
          var fc = tv.getUint32(p + (n + 1) * 4 + i * 8 + 2, true);
          var cnt = cpEnd - cpStart;
          if (fc & 0x40000000) {
            var off = (fc & 0x3FFFFFFF) >>> 1;
            parts.push(dec1252.decode(wd.subarray(off, off + cnt)));
          } else {
            parts.push(dec16.decode(wd.subarray(fc, fc + cnt * 2)));
          }
        }
        text = parts.join('');
        break;
      }
    }
    if (!text) { // çok eski sürümler: düz metin bloğu
      var fcMin = dv.getUint32(0x18, true);
      text = dec1252.decode(wd.subarray(fcMin, fcMin + ccpText));
    }
    if (ccpText && ccpText < text.length) text = text.substring(0, ccpText);
    return cleanWordText(text, opts);
  }

  // opts.tables: hücre sonu (0x07) işaretini korur; düzenleyici bununla tabloyu yeniden kurar
  function cleanWordText(t, opts) {
    var keep7 = opts && opts.tables;
    var out = '', depth = [];
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c === 0x13) { depth.push(true); continue; }          // alan başlangıcı (kod gizli)
      if (c === 0x14) { if (depth.length) depth[depth.length - 1] = false; continue; } // sonuç başlıyor
      if (c === 0x15) { depth.pop(); continue; }
      if (depth.length && depth[depth.length - 1]) continue;  // alan kodu atlanır
      if (c === 0x0D || c === 0x0B) out += '\n';
      else if (c === 0x0C) out += '\n\n';
      else if (c === 0x07) out += keep7 ? '\x07' : '\t';
      else if (c === 0x09) out += '\t';
      else if (c === 0x1E) out += '-';
      else if (c === 0x1F) continue;
      else if (c < 0x20) continue;
      else out += t[i];
    }
    return out.replace(/\t\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ---------- PowerPoint 97-2003 (.ppt) ---------- */
  function readPpt(bytes) {
    var cfb = openCfb(bytes);
    var s = stream(cfb, 'PowerPoint Document');
    if (!s) throw new Error('Bu bir PowerPoint sunusu değil.');
    var dv = new DataView(s.buffer, s.byteOffset, s.byteLength);

    function atomText(type, p, len) {
      if (type === 0x0FA0) return dec16.decode(s.subarray(p, p + len));
      var r = ''; for (var i = 0; i < len; i++) r += String.fromCharCode(s[p + i]); return r;
    }
    // mode 'slwt': SlideListWithText (inst 0) içindeki metinler; mode 'slide': Slide kapsayıcıları
    function walk(start, end, mode, ctx, slides) {
      var p = start;
      while (p + 8 <= end) {
        var vi = dv.getUint16(p, true), type = dv.getUint16(p + 2, true), len = dv.getUint32(p + 4, true);
        var body = p + 8, next = body + len;
        if (next > end || len > end) break;
        var ver = vi & 0xF, inst = vi >> 4;
        if (ver === 0xF) {
          if (mode === 'slwt' && type === 0x0FF0) {
            if (inst === 0) walk(body, next, mode, { on: true }, slides);
          } else if (mode === 'slide' && type === 0x03EE) {
            slides.push([]);
            walk(body, next, mode, { on: true }, slides);
          } else {
            walk(body, next, mode, ctx, slides);
          }
        } else if (ctx.on) {
          if (mode === 'slwt' && type === 0x03F3) slides.push([]);
          else if (type === 0x0FA0 || type === 0x0FA8) {
            if (!slides.length) slides.push([]);
            var t = atomText(type, body, len).replace(/[\r\x0B]/g, '\n').trim();
            if (t && t !== '*') slides[slides.length - 1].push(t);
          }
        }
        p = next;
      }
    }
    var slides = [];
    walk(0, s.byteLength, 'slwt', { on: false }, slides);
    var total = slides.reduce(function (a, b) { return a + b.length; }, 0);
    if (!total) { slides = []; walk(0, s.byteLength, 'slide', { on: false }, slides); }
    return slides;
  }

  window.Legacy = { readDoc: readDoc, readPpt: readPpt };
})();
