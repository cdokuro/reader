/* Office grafik XML'ini (c:chartSpace) basit bir SVG'ye çevirir.
   Desteklenen: sütun/çubuk (kümelenmiş, yığılmış), çizgi, alan, pasta/halka, dağılım.
   Kullanım: OOChart.svg(chartXmlDocument, en / boy oranı) -> '<svg …>' ya da null */
(function () {
  var PAL = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#264478', '#9E480E', '#636363', '#997300'];
  function kids(el, name) {
    var out = []; if (!el) return out;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
    return out;
  }
  function kid(el, name) { return kids(el, name)[0] || null; }
  function desc(el, name) { return el ? el.getElementsByTagNameNS('*', name)[0] || null : null; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function texts(el) { if (!el) return ''; var t = el.getElementsByTagNameNS('*', 't'), s = ''; for (var i = 0; i < t.length; i++) s += t[i].textContent; return s; }

  // c:strCache / c:numCache içindeki noktalar
  function cache(ref) {
    if (!ref) return [];
    var c = desc(ref, 'strCache') || desc(ref, 'numCache') || desc(ref, 'strLit') || desc(ref, 'numLit') || desc(ref, 'lvl');
    if (!c) return [];
    var n = kid(c, 'ptCount'), len = n ? +n.getAttribute('val') : 0, out = [];
    kids(c, 'pt').forEach(function (p) {
      var i = +p.getAttribute('idx'), v = kid(p, 'v');
      out[i] = v ? v.textContent : '';
      if (i + 1 > len) len = i + 1;
    });
    for (var i = 0; i < len; i++) if (out[i] == null) out[i] = '';
    return out;
  }
  function colorOf(ser, i) {
    var sp = kid(ser, 'spPr');
    var c = sp && desc(sp, 'srgbClr');
    if (c && !(kid(sp, 'noFill') && !kid(sp, 'ln'))) return '#' + c.getAttribute('val');
    return PAL[i % PAL.length];
  }
  function fmt(v) {
    var a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' Mr';
    if (a >= 1e6) return (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' Mn';
    if (a >= 1e4) return (v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' B';
    return v.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  }
  function niceScale(min, max, ticks) {
    if (min === max) { max = min + 1; if (min > 0) min = 0; }
    var span = max - min, step = Math.pow(10, Math.floor(Math.log10(span / ticks)));
    var err = ticks / span * step;
    if (err <= 0.15) step *= 10; else if (err <= 0.35) step *= 5; else if (err <= 0.75) step *= 2;
    return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step: step };
  }

  function svg(doc, ratio) {
    if (!doc) return null;
    var chart = desc(doc, 'chart'), plot = desc(doc, 'plotArea');
    if (!plot) return null;
    var W = 600, H = Math.max(150, Math.round(600 / (ratio || 1.5)));
    var title = '';
    var tEl = kid(chart, 'title');
    var autoDel = kid(chart, 'autoTitleDeleted');
    if (tEl) title = texts(tEl);
    var groups = kids(plot).filter(function (e) { return /Chart$/.test(e.localName); });
    if (!groups.length) return null;
    // tüm seriler
    var series = [], kind = groups[0].localName, cats = [];
    groups.forEach(function (g) {
      kids(g, 'ser').forEach(function (s) {
        var name = texts(kid(s, 'tx')) || (cache(kid(s, 'tx'))[0]) || ('Seri ' + (series.length + 1));
        var catEl = kid(s, 'cat') || kid(s, 'xVal');
        var c = cache(catEl);
        if (c.length > cats.length) cats = c;
        var vals = cache(kid(s, 'val') || kid(s, 'yVal')).map(function (v) { var n = parseFloat(v); return isNaN(n) ? null : n; });
        series.push({ name: name, vals: vals, xs: kid(s, 'xVal') ? c.map(parseFloat) : null, color: colorOf(s, series.length), g: g.localName, el: s });
      });
    });
    if (!series.length) return null;
    if (!title && !autoDel && series.length === 1) title = series[0].name;
    var legend = !!kid(chart, 'legend');
    var out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Segoe UI, Roboto, Arial, sans-serif">';
    out += '<rect width="' + W + '" height="' + H + '" fill="#fff"/>';
    var top = 10;
    if (title) { out += '<text x="' + W / 2 + '" y="26" text-anchor="middle" font-size="17" fill="#444">' + esc(title) + '</text>'; top = 40; }

    // ----- pasta / halka -----
    if (kind === 'pieChart' || kind === 'pie3DChart' || kind === 'doughnutChart' || kind === 'ofPieChart') {
      var s0 = series[0], vals = s0.vals.map(function (v) { return Math.max(0, v || 0); });
      var total = vals.reduce(function (a, b) { return a + b; }, 0) || 1;
      var legW = legend ? 170 : 0, cx = (W - legW) / 2, cy = top + (H - top - 10) / 2, r = Math.min((W - legW) / 2, (H - top - 10) / 2) - 8;
      var hole = kind === 'doughnutChart' ? r * 0.5 : 0, ang = -Math.PI / 2;
      var pts = kids(s0.el, 'dPt');
      vals.forEach(function (v, i) {
        var a2 = ang + v / total * Math.PI * 2;
        var col = PAL[i % PAL.length];
        pts.forEach(function (p) { if (+desc(p, 'idx').getAttribute('val') === i) { var c = desc(p, 'srgbClr'); if (c) col = '#' + c.getAttribute('val'); } });
        if (v > 0) {
          var large = a2 - ang > Math.PI ? 1 : 0;
          var x1 = cx + r * Math.cos(ang), y1 = cy + r * Math.sin(ang), x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
          var d = v >= total ? 'M' + (cx - r) + ' ' + cy + 'a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0'
            : 'M' + cx + ' ' + cy + 'L' + x1 + ' ' + y1 + 'A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x2 + ' ' + y2 + 'Z';
          out += '<path d="' + d + '" fill="' + col + '" stroke="#fff" stroke-width="1.5"/>';
          var mid = (ang + a2) / 2, pct = Math.round(v / total * 100);
          if (pct >= 5) out += '<text x="' + (cx + r * 0.68 * Math.cos(mid)) + '" y="' + (cy + r * 0.68 * Math.sin(mid) + 5) + '" text-anchor="middle" font-size="13" fill="#fff">%' + pct + '</text>';
        }
        if (legend) {
          var ly = top + 8 + i * 20;
          if (ly < H - 10) out += '<rect x="' + (W - legW + 10) + '" y="' + (ly - 10) + '" width="11" height="11" fill="' + col + '"/><text x="' + (W - legW + 27) + '" y="' + ly + '" font-size="12" fill="#555">' + esc(String(cats[i] || (i + 1)).slice(0, 22)) + '</text>';
        }
        ang = a2;
      });
      if (hole) out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + hole + '" fill="#fff"/>';
      return out + '</svg>';
    }

    // ----- eksenli grafikler -----
    var horiz = groups.some(function (g) { var d = kid(g, 'barDir'); return d && d.getAttribute('val') === 'bar'; });
    var grouping = (function () { var g = kid(groups[0], 'grouping'); return g ? g.getAttribute('val') : 'clustered'; })();
    var stacked = /stacked/i.test(grouping), pct100 = grouping === 'percentStacked';
    var n = Math.max(cats.length, series.reduce(function (m, s) { return Math.max(m, s.vals.length); }, 0));
    if (!cats.length) for (var k = 0; k < n; k++) cats.push(String(k + 1));
    var lo = 0, hi = 0;
    if (stacked) {
      for (var j = 0; j < n; j++) {
        var pos = 0, neg = 0, tot = 0;
        series.forEach(function (s) { var v = s.vals[j] || 0; tot += Math.abs(v); if (v >= 0) pos += v; else neg += v; });
        if (pct100) { pos = 100; neg = 0; }
        hi = Math.max(hi, pos); lo = Math.min(lo, neg);
      }
    } else series.forEach(function (s) { s.vals.forEach(function (v) { if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }); });
    var sc = niceScale(lo, hi, 5);
    var legH = legend ? 26 : 0;
    var L = 56, R = W - 14, T = top + 6, B = H - 30 - legH;
    if (horiz) L = 96;
    var vpos = function (v) { return horiz ? L + (v - sc.min) / (sc.max - sc.min) * (R - L) : B - (v - sc.min) / (sc.max - sc.min) * (B - T); };
    // ızgara ve değer ekseni
    for (var t = sc.min; t <= sc.max + sc.step / 2; t += sc.step) {
      var p = vpos(t);
      out += horiz ? '<line x1="' + p + '" y1="' + T + '" x2="' + p + '" y2="' + B + '" stroke="#e3e3e3"/><text x="' + p + '" y="' + (B + 16) + '" text-anchor="middle" font-size="11" fill="#777">' + fmt(t) + (pct100 ? '%' : '') + '</text>'
        : '<line x1="' + L + '" y1="' + p + '" x2="' + R + '" y2="' + p + '" stroke="#e3e3e3"/><text x="' + (L - 6) + '" y="' + (p + 4) + '" text-anchor="end" font-size="11" fill="#777">' + fmt(t) + (pct100 ? '%' : '') + '</text>';
    }
    var band = (horiz ? (B - T) : (R - L)) / Math.max(1, n);
    var catPos = function (j) { return horiz ? T + band * (j + 0.5) : L + band * (j + 0.5); };
    var every = Math.max(1, Math.ceil(n / (horiz ? (B - T) / 16 : (R - L) / 42)));
    for (var j2 = 0; j2 < n; j2 += every) {
      var lab = esc(String(cats[j2]).slice(0, horiz ? 14 : 10));
      out += horiz ? '<text x="' + (L - 6) + '" y="' + (catPos(j2) + 4) + '" text-anchor="end" font-size="11" fill="#666">' + lab + '</text>'
        : '<text x="' + catPos(j2) + '" y="' + (B + 16) + '" text-anchor="middle" font-size="11" fill="#666">' + lab + '</text>';
    }
    var bars = series.filter(function (s) { return s.g === 'barChart' || s.g === 'bar3DChart'; });
    var zero = vpos(Math.max(sc.min, Math.min(0, sc.max)));
    var base = []; // yığılmış için
    bars.forEach(function (s, si) {
      for (var j = 0; j < n; j++) {
        var v = s.vals[j]; if (v == null) continue;
        if (pct100) { var tt = bars.reduce(function (a, b) { return a + Math.abs(b.vals[j] || 0); }, 0) || 1; v = v / tt * 100; }
        var a, b, w, off;
        if (stacked) {
          var bb = base[j] || (base[j] = { p: 0, n: 0 });
          var start = v >= 0 ? bb.p : bb.n; if (v >= 0) bb.p += v; else bb.n += v;
          a = vpos(start); b = vpos(start + v); w = band * 0.6; off = band * 0.2;
        } else {
          a = zero; b = vpos(v); w = band * 0.75 / bars.length; off = band * 0.125 + w * si;
        }
        var c0 = (horiz ? T : L) + band * j + off;
        out += horiz ? '<rect x="' + Math.min(a, b) + '" y="' + c0 + '" width="' + Math.abs(b - a) + '" height="' + w + '" fill="' + s.color + '"/>'
          : '<rect x="' + c0 + '" y="' + Math.min(a, b) + '" width="' + w + '" height="' + Math.abs(b - a) + '" fill="' + s.color + '"/>';
      }
    });
    series.filter(function (s) { return bars.indexOf(s) < 0; }).forEach(function (s) {
      var pts = [];
      for (var j = 0; j < n; j++) if (s.vals[j] != null) pts.push([catPos(j), vpos(s.vals[j])]);
      if (!pts.length) return;
      if (/area/i.test(s.g)) out += '<path d="M' + pts[0][0] + ' ' + zero + 'L' + pts.map(function (p) { return p.join(' '); }).join('L') + 'L' + pts[pts.length - 1][0] + ' ' + zero + 'Z" fill="' + s.color + '" fill-opacity=".75"/>';
      else {
        var lineOff = s.g === 'scatterChart' && !desc(s.el, 'ln');
        if (!lineOff) out += '<polyline points="' + pts.map(function (p) { return p.join(','); }).join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="2.5"/>';
        if (pts.length <= 40) pts.forEach(function (p) { out += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="' + s.color + '"/>'; });
      }
    });
    out += horiz ? '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + B + '" stroke="#bbb"/>' : '<line x1="' + L + '" y1="' + zero + '" x2="' + R + '" y2="' + zero + '" stroke="#bbb"/>';
    if (legend) {
      var x = 0, items = series.map(function (s) { return { t: String(s.name).slice(0, 24), c: s.color }; });
      var widthAll = items.reduce(function (a, it) { return a + 26 + it.t.length * 6.5; }, 0);
      x = Math.max(8, (W - widthAll) / 2);
      items.forEach(function (it) {
        out += '<rect x="' + x + '" y="' + (H - 20) + '" width="11" height="11" fill="' + it.c + '"/><text x="' + (x + 15) + '" y="' + (H - 10) + '" font-size="12" fill="#555">' + esc(it.t) + '</text>';
        x += 26 + it.t.length * 6.5;
      });
    }
    return out + '</svg>';
  }
  window.OOChart = { svg: svg };
})();
