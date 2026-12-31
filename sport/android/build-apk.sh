#!/usr/bin/env bash
# Baut die APK aus dist/ und android/. Benötigt Java (JDK 17+), Python 3,
# TOOLS=<Ordner> mit android.jar, d8.jar, apksigner.jar und ecj-*.jar (z. B. npm @drxiaozhi/minapk/tools)
# und AAPT2=<Pfad zu aapt2> (z. B. npm aaptjs3/bin/x64/linux/aapt2).
# Symbole: build/icons/mipmap-*/ic_launcher.png (erzeugt make-icons.js). Optional KEYSTORE. Ausgabe: OUT (Standard build/Spielesammlung.apk)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/.."
B="${BUILD:-$ROOT/build}"; OUT="${OUT:-$B/Spielesammlung.apk}"
rm -rf "$B/apk"; mkdir -p "$B/apk/res" "$B/apk/classes" "$B/apk/assets"
cp -r "$ROOT/dist/index.html" "$ROOT/dist/icon.svg" "$ROOT/dist/manifest.webmanifest" "$ROOT/dist/lib" "$B/apk/assets/"
cp -r "$B/icons/"* "$B/apk/res/"
"$AAPT2" compile --dir "$B/apk/res" -o "$B/apk/res.zip"
"$AAPT2" link -I "$TOOLS/android.jar" --manifest "$HERE/AndroidManifest.xml" -A "$B/apk/assets" \
  --min-sdk-version 24 --target-sdk-version 34 -0 gz -o "$B/apk/base.apk" "$B/apk/res.zip"
java -jar "$(ls "$TOOLS"/ecj-*.jar | head -1)" -8 -nowarn -bootclasspath "$TOOLS/android.jar" \
  -d "$B/apk/classes" "$HERE/src"
java -cp "$TOOLS/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$TOOLS/android.jar" \
  --output "$B/apk" $(find "$B/apk/classes" -name '*.class')
(cd "$B/apk" && zip -q -0 base.apk classes.dex)
python3 "$HERE/zipalign.py" "$B/apk/base.apk" "$B/apk/aligned.apk"
# Fester Schlüssel: Nur mit demselben Schlüssel nimmt Android eine neue APK als Update an.
# Er liegt in der privaten Claude-Seite „Spielesammlung“ und gehört NICHT in dieses öffentliche Repository.
KS="${KEYSTORE:-$B/app.keystore}"
SOLL="D4:B8:05:28:72:13:26:73:72:3E:66:B5:89:99:86:B7:59:9F:0F:44:8E:E2:86:CA:9E:65:A5:28:FC:83:00:45"
[ -f "$KS" ] || { echo "Schlüssel fehlt: $KS. Aus der Claude-Seite auslesen (siehe LIESMICH), keinen neuen erzeugen." >&2; exit 1; }
IST="$(keytool -list -v -keystore "$KS" -storepass android -alias app 2>/dev/null | sed -n 's/^.*SHA256: //p' | head -1)"
[ "$IST" = "$SOLL" ] || { echo "Falscher Schlüssel: Diese APK wäre kein Update." >&2; exit 1; }
mkdir -p "$(dirname "$OUT")"
java -jar "$TOOLS/apksigner.jar" sign --ks "$KS" --ks-pass pass:android --ks-key-alias app --key-pass pass:android \
  --min-sdk-version 24 --out "$OUT" "$B/apk/aligned.apk"
java -jar "$TOOLS/apksigner.jar" verify --min-sdk-version 24 "$OUT" && ls -la "$OUT"
