# Reader

Word, Excel, PowerPoint, PDF ve metin dosyalarını **internetsiz, yalnızca cihazda** açan okuyucu.
Android uygulaması (APK) ve iPhone / tarayıcı için kurulabilir web uygulaması (PWA).

- **Word (.docx, .docm):** gerçek sayfa düzeni (sayfa sayfa, Word'deki gibi), içindekiler, arama; **metin düzenleme** (biçim, resim ve tablolar korunur). Eski .doc, .rtf ve OpenDocument .odt de açılır.
- **Excel (.xlsx, .xlsm, .xls, .ods, .csv):** biçimler, birleştirilmiş hücreler, grafikler; **düzenleme** ve canlı formül hesaplama, .xlsx olarak kaydetme. Türkçe sayı biçimi (1.234,50).
- **PowerPoint (.pptx, .ppsx, .pptm, .ppt) ve OpenDocument .odp:** slaytlar, grafikler, sunum modu (kaydırarak geçiş); slayt **metinlerini düzenleme**.
- **PDF:** sayfa sayfa çizim, metin araması, yazdırma. Android'in PDF çizicisi açamazsa uygulamanın kendi PDF motoru devreye girer.
- **Metin, HTML, resim:** .txt / .md / .json / .log düzenlenebilir; HTML betikler çalışmadan gösterilir; PNG, JPG, GIF, WebP, SVG.
- Uzantısı yanlış ya da hiç olmayan dosyalar içeriğinden tanınır; bozuk veya boş dosyalarda anlaşılır bir uyarı çıkar.
- PC görünümü (iki parmakla yakınlaştırma), okuma modu, gece modu, kaldığın yerden devam, son açılanlar.

Uygulamanın internet izni yoktur; dosyalar hiçbir sunucuya gönderilmez. Web sürümünde dosyalar tarayıcının
kendi deposunda (IndexedDB) tutulur.

## Web ve Android üzerinde düzenleme

Word düzenleyicisi telefon genişliğine uyum sağlar. Metin seçerek biçim verin veya paragrafın tamamına uygulamak için içine dokunun. Enter paragrafı böler. PDF’de **Taşı** ile kaydırıp **Araç** ile çizime dönün. iPhone’da kayıttan sonra paylaşım menüsünden **Dosyalara Kaydet** seçilebilir.

Dosyayı açıp üstteki **Düzenle** düğmesini kullanın. Tarayıcıda **Kopyayı kaydet** veya Ctrl+S ile yeni dosya indirilir ve son dosyalara eklenir. Android’de **Kaydet** ile yeni dosyanın konumunu seçin. Asıl dosya değişmez.

- Word'de paragrafın metnini, yazı boyutunu, kalın, italik, altı çizili biçimini ve hizasını değiştirin veya **+ Paragraf** ile altına yazın. Düzenlenen paragrafta karışık biçimler ilk kelimenin biçimine dönüşebilir. Eski .doc dosyalarından yalnızca metin alınarak .docx oluşturulur.
- PDF'de **Metin ekle** ile yazıp sayfaya dokunun. Kalem, elle imza, vurgu veya beyaz kapatma için sürükleyin. Sayfalar arasında gezinmek için **Kaydır** aracına dönün. Kaydetmeden önce geri alabilir ve yineleyebilirsiniz.
- **Metni değiştir** aracını seçip PDF’deki yazıya dokunun. Açılan metin parçasını değiştirin veya boş bırakarak silin. Taranmış görüntüler ve iç içe nesneler desteklenmez. Yeni yazı Noto Sans ile eski alana sığdırılır. Yazı biçimi ve okuma sırası değişebilir.
- **Kare, dikdörtgen, daire veya elips** seçin. Kenar, dolgu veya ikisi için renk belirleyip çapraz sürükleyin.
- Kalem, yeni not ve şekil eklemeleri görüntü olarak kaydedilir. Beyaz kapatma alttaki veriyi silmez. Gizli bilgi sansürlemek için kullanmayın. Çizilen imza elektronik imza değildir.

Metin için @embedpdf/pdfium 2.15.1 ve Noto Sans kullanılır. Lisanslar web/pdf dizinindedir. PDF yazma için pdf-lib 1.17.1 kullanılır (MIT, web/pdf/pdf-lib-LICENSE.md).

## İndir

- **Android:** [Reader.apk (en güncel sürüm)](https://github.com/cdokuro/reader/releases/latest/download/Reader.apk)
- **Web / iPhone:** https://serhatbahar.com/reader/ — sayfadaki buton Android'de bu APK'yı indirir,
  iPhone'da "Ana Ekrana Ekle" adımlarını gösterir (Apple otomatik eklemeye izin vermez).

Tüm sürümler [Releases](../../releases) sayfasında:

- `Reader.apk`: Android 8.0 ve üstü
- `reader-web.zip`: web sürümü; bir HTTPS sitesinin bir klasörüne (ör. `/reader/`) olduğu gibi açılır.
  iPhone'da Safari → Paylaş → **Ana Ekrana Ekle** ile uygulama gibi çalışır.

## Yapı

```
OfisOkuyucu/
  src/, res/, AndroidManifest.xml   Android kabuğu (WebView, yerel PDF çizici, dosya erişimi)
  assets/                           görüntüleyici (HTML/JS) ve derlenmiş motorlar (WebAssembly)
  engine/                           Excel motoru köprüsü (Rust → wasm, GridCraft)
  word-engine/                      Word sayfa düzeni köprüsü (Rust → wasm, WordCraft)
  pdf-engine/                       web için PDF çizici (Rust → wasm, hayro)
  web/                              web sürümünün kabuğu (Android köprüsünün karşılığı, service worker)
vendor/
  gridcraft, wordcraft              git alt modülleri (sabit sürümde)
  hayro-stack/                      craft-libs içindeki yamalı hayro / vello kopyaları
test-samples/                       deneme dosyaları
```

## Derleme

Derlenmiş motorlar (`assets/grid`, `assets/word`, `web/pdf`) depodadır; yalnızca APK için Rust gerekmez.

```bash
git clone --recursive https://github.com/cdokuro/reader
cd reader/OfisOkuyucu

# Android APK (Android SDK build-tools 36, platform 35, JDK 17+; Gradle gerekmez)
echo 'READER_KS_PASS=parolaniz' > signing.env   # ilk derlemede release.keystore oluşturulur
bash build.sh                                   # DEBUG=1 bash build.sh: hata ayıklanabilir sürüm

# Web sürümü -> OfisOkuyucu/web-dist
python web/build-web.py
```

Motorları yeniden derlemek için Rust (`wasm32-unknown-unknown` hedefi) ve `wasm-bindgen` 0.2.129 gerekir:
`engine/build-engine.sh`, `word-engine/build-word.sh`, `pdf-engine/build-pdf.sh`.

`release.keystore` ve `signing.env` depoya girmez. Anahtarı yedekleyin: aynı anahtar olmadan güncellemeler
eski kurulumun üstüne yüklenemez.

## Lisans

MIT veya Apache-2.0 (`LICENSE-MIT`, `LICENSE-APACHE`).

Kullanılan açık kaynak bileşenler: [GridCraft](https://github.com/storytold/gridcraft) ve
[WordCraft](https://github.com/storytold/wordcraft) (Apache-2.0), hayro ve vello (MIT / Apache-2.0,
[craft-libs](https://github.com/storytold/craft-libs) kopyaları), SheetJS Community Edition (Apache-2.0),
mammoth.js (BSD-2-Clause), JSZip (MIT), Inter / Source Sans 3 / Source Serif 4 / JetBrains Mono yazı tipleri (OFL).
Bu proje bu bileşenlerin sahipleriyle bağlantılı değildir.
