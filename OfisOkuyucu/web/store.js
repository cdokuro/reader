/* Reader (web): açılan dosyalar yalnızca bu cihazdaki tarayıcı deposunda (IndexedDB) tutulur.
   Hiçbir dosya sunucuya gönderilmez. */
(function () {
  var DB_NAME = 'reader', STORE = 'files', KEEP = 15;
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, mode), st = t.objectStore(STORE), out;
        var r = fn(st);
        if (r) r.onsuccess = function () { out = r.result; };
        t.oncomplete = function () { res(out); };
        t.onerror = t.onabort = function () { rej(t.error || new Error('Depolama hatası')); };
      });
    });
  }
  function hash(s) { // kısa, kararlı kimlik (aynı dosya yeniden açılınca kaldığı yerden devam eder)
    var h1 = 0x811c9dc5, h2 = 0;
    for (var i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = (h2 * 31 + s.charCodeAt(i)) | 0; }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  function readBuf(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { rej(fr.error); }; fr.readAsArrayBuffer(blob); });
  }
  window.ReaderStore = {
    idFor: function (f) { return hash(f.name + '|' + f.size + '|' + (f.lastModified || 0)); },
    // Dosya Blob yerine ham bayt (ArrayBuffer) olarak saklanır: Safari/WebKit'in bazı sürümleri
    // IndexedDB'ye Blob yazamıyor ("Depolama hatası"); ArrayBuffer her tarayıcıda çalışır.
    put: function (id, name, blob) {
      return readBuf(blob).then(function (buf) {
        return tx('readwrite', function (st) { return st.put({ id: id, name: name, buf: buf, type: blob.type || '', size: buf.byteLength, t: Date.now() }); });
      }).then(function () { return ReaderStore.prune(); });
    },
    get: function (id) {
      return tx('readonly', function (st) { return st.get(id); }).then(function (r) {
        if (r && r.buf && !r.blob) r.blob = new Blob([r.buf], { type: r.type || 'application/octet-stream' });
        return r;
      });
    },
    remove: function (id) { return tx('readwrite', function (st) { return st.delete(id); }); },
    clear: function () { return tx('readwrite', function (st) { return st.clear(); }); },
    // en yeni KEEP dosyayı tut, gerisini sil (telefonun depolaması dolmasın)
    prune: function () {
      return tx('readonly', function (st) { return st.getAll(); }).then(function (all) {
        all = (all || []).sort(function (a, b) { return b.t - a.t; });
        var old = all.slice(KEEP);
        if (!old.length) return;
        return tx('readwrite', function (st) { old.forEach(function (r) { st.delete(r.id); }); });
      });
    }
  };
})();
