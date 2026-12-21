/* Reader (web): ana ekran */
(function () {
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var KIND = {
    word: ['W', 'Word', '#2B579A'], excel: ['X', 'Excel', '#217346'], ppt: ['P', 'PowerPoint', '#C43E1C'],
    pdf: ['PDF', 'PDF', '#D93025'], text: ['T', 'Metin', '#5f6b7a'],
    image: ['R', 'Resim', '#8E44AD']
  };
  function kindOf(name) {
    var e = (name.split('.').pop() || '').toLowerCase();
    if (/^(docx?|docm|dotx|rtf|odt)$/.test(e)) return 'word';
    if (/^(xlsx?|xlsm|xltx|ods|csv|tsv)$/.test(e)) return 'excel';
    if (/^(pptx?|ppsx|pptm)$/.test(e)) return 'ppt';
    if (e === 'pdf') return 'pdf';
    if (/^(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/.test(e)) return 'image';
    return 'text';
  }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function getRecent() { try { return JSON.parse(localStorage.getItem('recent') || '[]'); } catch (e) { return []; } }
  function setRecent(l) { localStorage.setItem('recent', JSON.stringify(l)); }
  function when(t) {
    var d = new Date(t), now = new Date();
    var hm = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    var day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (t >= day) return 'Bugün ' + hm;
    if (t >= day - 86400000) return 'Dün ' + hm;
    return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  function viewer(id, name) { location.href = 'viewer.html?id=' + encodeURIComponent(id) + '&n=' + encodeURIComponent(name); }

  function openFile(f) {
    if (!f) return;
    if (f.size > 150 * 1048576) { alert('Dosya çok büyük (' + fmtSize(f.size) + ').'); return; }
    var id = ReaderStore.idFor(f);
    $('open').classList.add('busy');
    ReaderStore.put(id, f.name, f).then(function () { viewer(id, f.name); }).catch(function (e) {
      $('open').classList.remove('busy');
      alert('Dosya bu tarayıcıda açılamadı: ' + (e && e.message ? e.message : e));
    });
  }
  $('open').onclick = function () { $('file').value = ''; $('file').click(); };
  $('file').onchange = function (e) { openFile(e.target.files[0]); };

  function render(have) {
    var list = getRecent().filter(function (r) { return r.uri && r.uri.indexOf('web:') === 0 && (!have || have[r.uri.slice(4)]); });
    var q = $('filter').value.trim().toLocaleLowerCase('tr-TR');
    $('recentWrap').hidden = !list.length;
    $('empty').hidden = !!list.length;
    var shown = list.filter(function (r) { return !q || r.name.toLocaleLowerCase('tr-TR').indexOf(q) >= 0; });
    $('noMatch').hidden = !!shown.length || !list.length;
    var box = $('recent'); box.innerHTML = '';
    shown.forEach(function (r) {
      var k = KIND[kindOf(r.name) === 'image' ? 'image' : r.kind] || KIND[kindOf(r.name)] || KIND.text, id = r.uri.slice(4);
      var card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="thumb" style="--c:' + k[2] + '">' +
          '<span class="ph">' + k[0] + '</span>' +
          '<span class="kind" style="background:' + k[2] + '">' + k[1] + '</span>' +
        '</div>' +
        '<div class="meta"><b>' + esc(r.name) + '</b><small>' + when(r.t) + (have && have[id] ? ' · ' + fmtSize(have[id]) : '') + '</small></div>' +
        '<button class="rm" aria-label="Listeden kaldır">✕</button>';
      card.onclick = function () { viewer(id, r.name); };
      card.querySelector('.rm').onclick = function (e) {
        e.stopPropagation();
        setRecent(getRecent().filter(function (x) { return x.uri !== r.uri; }));
        ReaderStore.remove(id).catch(function () { });
        if (have) delete have[id];
        render(have);
      };
      box.appendChild(card);
    });
  }
  var have = null;
  function refresh() {
    listIds().then(function (h) { have = h; render(have); }).catch(function () { render(null); });
  }
  function listIds() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('reader', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files', { keyPath: 'id' }); };
      r.onerror = function () { rej(r.error); };
      r.onsuccess = function () {
        var out = {}, t = r.result.transaction('files', 'readonly'), c = t.objectStore('files').openCursor();
        c.onsuccess = function () { var cur = c.result; if (cur) { out[cur.value.id] = cur.value.size; cur.continue(); } };
        t.oncomplete = function () { res(out); };
        t.onerror = function () { rej(t.error); };
      };
    });
  }
  $('filter').oninput = function () { render(have); };
  $('clearRecent').onclick = function () {
    if (!confirm('Son açılanlar listesi ve bu tarayıcıda saklanan dosya kopyaları silinsin mi?')) return;
    localStorage.removeItem('recent');
    ReaderStore.clear().catch(function () { });
    have = {}; render(have);
  };
  window.addEventListener('pageshow', refresh);

  // Gece modu
  function setNightIcon() { $('night').textContent = document.documentElement.classList.contains('night') ? '☀' : '☾'; }
  $('night').onclick = function () {
    var on = !document.documentElement.classList.contains('night');
    document.documentElement.classList.toggle('night', on);
    localStorage.setItem('night', on ? '1' : '0');
    setNightIcon();
  };
  setNightIcon();

  // iPhone'da Safari'deyken "Ana Ekrana Ekle" ipucu
  // kurulum butonu: install.js

  // Masaüstünde sürükle-bırak
  var dz = $('drop'), depth = 0;
  window.addEventListener('dragenter', function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types, 'Files') >= 0) { depth++; dz.hidden = false; } });
  window.addEventListener('dragleave', function () { if (--depth <= 0) { depth = 0; dz.hidden = true; } });
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) { e.preventDefault(); depth = 0; dz.hidden = true; openFile(e.dataTransfer.files[0]); });

  // service worker ve güncelleme bildirimi: update.js
})();
