/* "Uygulamayı indir" butonu (yalnızca web sürümünde).
   - Android: GitHub'daki en güncel sürümün APK'sını indirir (releases/latest).
   - iPhone / iPad: Apple sitelerin kendini ana ekrana eklemesine izin vermez; adım adım "Ana Ekrana Ekle" rehberi açar.
   - Bilgisayar (Chrome / Edge): tarayıcının kendi "Yükle" penceresini açar.
   Ayarlar <script src="install.js" data-name="…" data-apk="…"> üzerinden gelir. */
(function () {
  var me = document.currentScript;
  var NAME = me.getAttribute('data-name') || 'Uygulama';
  var APK = me.getAttribute('data-apk');
  var ua = navigator.userAgent;
  var ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  var standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (window.Android || standalone) return; // zaten uygulama içindeyiz

  var css = '.ainst{display:flex;flex-direction:column;align-items:center;gap:6px;margin:14px auto 4px;text-align:center}' +
    '.ainst .abtn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:12px;padding:11px 20px;font:600 15px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;text-decoration:none;background:#2e7d32;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18)}' +
    '.ainst .abtn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.ainst small{font:12.5px/1.35 system-ui,-apple-system,sans-serif;color:#8a94a3;max-width:340px}' +
    '.aios{position:fixed;inset:0;z-index:99;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center}' +
    '.aios .asheet{width:min(460px,100%);background:#fff;color:#1c2430;border-radius:18px 18px 0 0;padding:20px 20px calc(18px + env(safe-area-inset-bottom));font:15px/1.45 system-ui,-apple-system,sans-serif;box-shadow:0 -8px 30px rgba(0,0,0,.3)}' +
    '.aios h3{margin:0 0 4px;font-size:18px}.aios p{margin:0 0 12px;color:#56606e;font-size:14px}' +
    '.aios ol{margin:0 0 14px;padding:0;list-style:none;counter-reset:s}.aios li{counter-increment:s;display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid #eef0f3}' +
    '.aios li:before{content:counter(s);flex:none;width:26px;height:26px;border-radius:13px;background:#1e88e5;color:#fff;font-weight:700;display:grid;place-items:center;font-size:14px}' +
    '.aios .ico{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:7px;background:#eef3fb;color:#1e88e5;vertical-align:middle}' +
    '.aios .ico svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.aios .aok{width:100%;border:0;border-radius:12px;padding:12px;background:#1e88e5;color:#fff;font:600 16px system-ui,-apple-system,sans-serif}' +
    '@media (prefers-color-scheme:dark){.aios .asheet{background:#1d2229;color:#e8ecf1}.aios p{color:#9aa4b2}.aios li{border-color:#2a3039}.aios .ico{background:#26344a}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var DL = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
  var SHARE = '<svg viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
  var PLUS = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';

  function slot() {
    var s = document.getElementById('appInstall');
    if (!s) { s = document.createElement('div'); s.id = 'appInstall'; document.body.appendChild(s); }
    s.className = 'ainst';
    return s;
  }

  function iosGuide() {
    var o = document.createElement('div');
    o.className = 'aios';
    o.innerHTML = '<div class="asheet"><h3>' + NAME + ' · Ana ekrana ekle</h3>' +
      '<p>iPhone, sitelerin kendini otomatik eklemesine izin vermiyor; iki dokunuşla sen ekleyebilirsin. Sonra ' + NAME + ' ana ekranda simgesiyle, tam ekran ve internetsiz açılır.</p>' +
      '<ol><li><span>Safari\'nin alt çubuğundaki <span class="ico">' + SHARE + '</span> <b>Paylaş</b> butonuna dokun</span></li>' +
      '<li><span>Listeyi aşağı kaydırıp <span class="ico">' + PLUS + '</span> <b>Ana Ekrana Ekle</b>\'yi seç</span></li>' +
      '<li><span>Sağ üstteki <b>Ekle</b>\'ye dokun</span></li></ol>' +
      '<button class="aok">Tamam</button></div>';
    o.addEventListener('click', function (e) { if (e.target === o || e.target.className === 'aok') o.remove(); });
    document.body.appendChild(o);
  }

  if (android && APK) {
    var s = slot();
    s.innerHTML = '<a class="abtn" href="' + APK + '" rel="noopener">' + DL + 'Android uygulamasını indir</a>' +
      '<small>GitHub\'daki en güncel sürüm. İndirince dosyayı açıp yükle; telefon "bilinmeyen uygulamalar" izni isteyebilir.</small>';
  } else if (ios) {
    var s2 = slot();
    s2.innerHTML = '<button class="abtn" type="button">' + PLUS + 'Ana ekrana ekle</button><small>Uygulama gibi açılır, internetsiz de çalışır.</small>';
    s2.querySelector('button').onclick = iosGuide;
  } else {
    // Bilgisayar: tarayıcı kurulum penceresi sunarsa buton görünür
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      var s3 = slot();
      s3.innerHTML = '<button class="abtn" type="button">' + DL + 'Uygulamayı yükle</button><small>Bilgisayarında ayrı pencerede, internetsiz açılır.</small>';
      s3.querySelector('button').onclick = function () { e.prompt(); e.userChoice.then(function () { s3.innerHTML = ''; }); };
    });
    window.addEventListener('appinstalled', function () { var x = document.getElementById('appInstall'); if (x) x.innerHTML = ''; });
  }
})();
