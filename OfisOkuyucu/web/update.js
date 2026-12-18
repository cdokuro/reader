/* Reader (web): service worker kaydı ve "yeni sürüm" bildirimi.
   Yeni sürüm sunucuya konunca service worker arka planda iner ve devralır; açık sayfa hâlâ eski
   kodla çalışır. Bu durumda altta "Yeni sürüm hazır · Yenile" çubuğu çıkar. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var hadController = !!navigator.serviceWorker.controller; // ilk kurulumda bildirim gösterme
  var shown = false;

  function show() {
    if (shown || !hadController) return;
    shown = true;
    var bar = document.createElement('div');
    bar.id = 'updateBar';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));' +
      'z-index:2147483000;display:flex;align-items:center;gap:12px;max-width:calc(100% - 24px);box-sizing:border-box;' +
      'padding:10px 10px 10px 16px;border-radius:12px;background:#1F3A5F;color:#fff;font:14px/1.3 system-ui,-apple-system,sans-serif;' +
      'box-shadow:0 6px 24px rgba(0,0,0,.25)';
    var txt = document.createElement('span');
    txt.textContent = 'Reader güncellendi. Yeni sürümü kullanmak için sayfayı yenileyin.';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Yenile';
    btn.style.cssText = 'flex:none;border:0;border-radius:8px;padding:8px 14px;background:#fff;color:#1F3A5F;font:600 14px system-ui,-apple-system,sans-serif;cursor:pointer';
    btn.onclick = function () {
      var dirty = window.ReaderUI && window.ReaderUI.isDirty && window.ReaderUI.isDirty();
      if (dirty && !confirm('Kaydedilmemiş değişiklikler var. Yine de yenilensin mi?')) return;
      location.reload();
    };
    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Kapat');
    close.textContent = '×';
    close.style.cssText = 'flex:none;border:0;background:none;color:#fff;font-size:20px;line-height:1;padding:4px 6px;cursor:pointer;opacity:.8';
    close.onclick = function () { bar.remove(); };
    bar.appendChild(txt); bar.appendChild(btn); bar.appendChild(close);
    document.body.appendChild(bar);
  }

  // yeni service worker devraldı -> sayfa eski sürüm
  navigator.serviceWorker.addEventListener('controllerchange', show);

  navigator.serviceWorker.register('sw.js').then(function (reg) {
    function check() { reg.update().catch(function () { }); }
    // ana ekrandan açılan uygulama günlerce açık kalabilir: geri dönüldüğünde ve saatte bir denetle
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 60 * 60 * 1000);
  }).catch(function () { });
})();
