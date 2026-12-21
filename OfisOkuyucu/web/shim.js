/* Reader (web): Android köprüsünün (window.Android) tarayıcıdaki karşılığı.
   viewer.js Android sürümüyle aynı kalır; yerel çubukların işini web.js'deki HTML arayüz yapar. */
(function () {
  var q = new URLSearchParams(location.search);
  var id = q.get('id') || '', name = q.get('n') || 'dosya';
  var UI = {}; // web.js doldurur
  function call(fn) { var a = [].slice.call(arguments, 1); if (UI[fn]) UI[fn].apply(null, a); else (UI._queue = UI._queue || []).push([fn, a]); }
  window.ReaderUI = UI;
  window.Android = {
    web: true,
    getName: function () { return new URLSearchParams(location.search).get('n') || name; },
    getUri: function () { return 'web:' + (new URLSearchParams(location.search).get('id') || id); },
    isNight: function () { return localStorage.getItem('night') === '1'; },
    load: function (cb) {
      if (!id || !window.ReaderStore) return cb(name, null);
      ReaderStore.get(id).then(function (r) {
        if (!r) return cb(name, null);
        if (r.buf) return cb(r.name || name, r.buf);
        return r.blob.arrayBuffer().then(function (buf) { cb(r.name || name, buf); });
      }).catch(function () { cb(name, null); });
    },
    setEditable: function (on) { call('setEditable', !!on); },
    setDirty: function (on) { call('setDirty', !!on); },
    editCell: function (ref, val) { call('editCell', ref, val); },
    endEdit: function () { call('endEdit'); },
    saveFile: function (b64, suggested, mime) { call('saveFile', b64, suggested, mime); },
    setSearchCount: function (txt) { call('setSearchCount', txt); },
    setPage: function (txt) { call('setPage', txt); },
    setFeatures: function (canPresent, hasOutline) { call('setFeatures', !!canPresent, !!hasOutline); },
    rendered: function () { call('rendered'); },
    exitPresentation: function () { call('exitPresentation'); },
    doPrint: function () { window.print(); }
  };
})();
