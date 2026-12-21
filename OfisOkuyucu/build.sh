#!/usr/bin/env bash
# Gradle olmadan APK derler: aapt2 -> javac -> d8 -> zipalign -> apksigner
set -euo pipefail
cd "$(dirname "$0")"

SDK="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
SDK="$(cygpath -u "$SDK" 2>/dev/null || echo "$SDK")"
BT="$SDK/build-tools/36.0.0"
JAR="$SDK/platforms/android-35/android.jar"
EXE=""; [ -f "$BT/aapt2.exe" ] && EXE=".exe"
BAT=""; [ -f "$BT/d8.bat" ] && BAT=".bat"

rm -rf build && mkdir -p build/gen build/classes build/dex

echo "[1/6] Kaynaklar derleniyor"
"$BT/aapt2$EXE" compile --dir res -o build/res.zip

echo "[2/6] Bağlanıyor"
# APK varlıkları: assets/ + web sürümünün PDF motoru (Android'in PDF çizicisi açamazsa yedek)
mkdir -p build/assets && cp -r assets/. build/assets/ && cp -r web/pdf build/assets/pdf && cp web/pdf-edit.js web/web.css build/assets/
"$BT/aapt2$EXE" link -o build/base.apk -I "$JAR" --manifest AndroidManifest.xml \
  -A build/assets --java build/gen build/res.zip --min-sdk-version 26 --target-sdk-version 35 ${DEBUG:+--debug-mode}

echo "[3/6] Java derleniyor"
javac --release 11 -encoding UTF-8 -nowarn -cp "$JAR" -d build/classes \
  $(find src build/gen -name '*.java')

echo "[4/6] DEX"
"$BT/d8$BAT" --release --min-api 26 --lib "$JAR" --output build/dex $(find build/classes -name '*.class')

echo "[5/6] Paketleniyor"
python - <<'EOF'
import zipfile
# resources.arsc sıkıştırılmamış kalmalı (Android 11+ şartı); her girdiyi aynı türle yeniden yaz
with zipfile.ZipFile('build/base.apk') as src, zipfile.ZipFile('build/unsigned.apk', 'w') as out:
    for info in src.infolist():
        ni = zipfile.ZipInfo(info.filename, date_time=(2026, 1, 1, 0, 0, 0))
        ni.compress_type = info.compress_type
        out.writestr(ni, src.read(info.filename))
    out.write('build/dex/classes.dex', 'classes.dex', zipfile.ZIP_DEFLATED)
EOF
"$BT/zipalign$EXE" -p -f 4 build/unsigned.apk build/aligned.apk

echo "[6/6] İmzalanıyor"
# İmza parolası depoda tutulmaz: signing.env (git'e girmez) ya da READER_KS_PASS ortam değişkeni
[ -f signing.env ] && . ./signing.env
: "${READER_KS_PASS:?READER_KS_PASS ayarlayın (ör. signing.env içinde READER_KS_PASS=...)}"
export READER_KS_PASS
if [ ! -f release.keystore ]; then
  keytool -genkeypair -keystore release.keystore -alias ofis -keyalg RSA -keysize 2048     -validity 10000 -storepass "$READER_KS_PASS" -keypass "$READER_KS_PASS"     -dname "CN=Reader, O=Reader, C=TR" >/dev/null 2>&1
fi
"$BT/apksigner$BAT" sign --ks release.keystore --ks-key-alias ofis --ks-pass env:READER_KS_PASS   --key-pass env:READER_KS_PASS --out Reader.apk build/aligned.apk
"$BT/apksigner$BAT" verify Reader.apk && ls -la Reader.apk
echo "TAMAM: Reader.apk"
