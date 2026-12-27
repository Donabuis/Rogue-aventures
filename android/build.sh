#!/usr/bin/env bash
# Builds the Android app from app/ and the unmodified native wrapper.
#
#   android/build.sh preview   A test build that installs NEXT TO the real app.
#   android/build.sh release   The real app, unsigned and ready for your key.
#
# To sign a release that can update an installed copy, pass the ORIGINAL key:
#   KEYSTORE=original.jks KEY_ALIAS=name android/build.sh release
# apksigner asks for the passwords. Any other certificate is refused, because
# Android would reject the update and players would have to uninstall, which
# deletes their saved worlds.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION_NAME=2.11.0
VERSION_CODE=114 # 112 = 2.09.0, 113 = 2.10.0
RELEASE_CERT=dc461bb79b29e4c873bed737f0097629030803b2776587bbcdded18256673abe

kind=${1:-preview}
case $kind in
  preview) package=com.commonatlas.conquest.preview label="Atlas Preview" ;;
  release) package=com.commonatlas.conquest label="Common Atlas" ;;
  *) echo "usage: android/build.sh preview|release" >&2; exit 2 ;;
esac

# --- Tools: use an installed SDK, or fetch the two official packages needed.
cache=build/sdk
tools=${BUILD_TOOLS:-$(ls -d "${ANDROID_HOME:-/nonexistent}"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)}
platform=${ANDROID_JAR:-$(ls "${ANDROID_HOME:-/nonexistent}"/platforms/*/android.jar 2>/dev/null | sort -V | tail -1 || true)}
fetch() { mkdir -p $cache; [ -f "$cache/$1" ] || curl -fsSL --retry 3 -o "$cache/$1" "https://dl.google.com/android/repository/$1"; }
if [ -z "$tools" ]; then fetch build-tools_r35_linux.zip; unzip -qo $cache/build-tools_r35_linux.zip -d $cache; tools=$cache/android-15; fi
if [ -z "$platform" ]; then fetch platform-35_r02.zip; unzip -qo $cache/platform-35_r02.zip android-35/android.jar -d $cache; platform=$cache/android-35/android.jar; fi

# --- The wrapper serves only these names. Anything else would fail in the app.
bad=$(ls app | grep -vE '^([a-z][a-z0-9-]*\.(mjs|css|json)|europe\.html|conquest\.html|gorge\.html)$' || true)
[ -z "$bad" ] || { echo "The Android wrapper will not serve: $bad" >&2; exit 1; }
grep -q "Common Atlas · $VERSION_NAME" app/europe.html || { echo "app/europe.html does not say $VERSION_NAME" >&2; exit 1; }

work=build/$kind; rm -rf "$work"; mkdir -p "$work/res/values"
cp -r android/res/. "$work/res/"
printf '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="app_name">%s</string>\n</resources>\n' "$label" > "$work/res/values/strings.xml"
sed "s/package=\"com.commonatlas.conquest\"/package=\"$package\"/" android/AndroidManifest.xml > "$work/AndroidManifest.xml"
sed "s/^com.commonatlas.conquest:/$package:/" android/stable-ids.txt > "$work/ids.txt"

"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link -o "$work/base.apk" -I "$platform" --manifest "$work/AndroidManifest.xml" --stable-ids "$work/ids.txt" \
  --version-code $VERSION_CODE --version-name $VERSION_NAME -A app "$work/res.zip"
zip -q0Xj "$work/base.apk" android/prebuilt/classes.dex
name=$([ $kind = preview ] && echo Common-Atlas-Preview || echo Common-Atlas)-$VERSION_NAME
"$tools/zipalign" -f -p 4 "$work/base.apk" "$work/aligned.apk"

if [ $kind = preview ]; then
  # A throwaway key: it can never sign or replace the real app.
  key=build/preview.keystore
  [ -f $key ] || keytool -genkeypair -keystore $key -storepass preview -keypass preview -alias preview -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "CN=Common Atlas Preview (not for release)" >/dev/null 2>&1
  "$tools/apksigner" sign --ks $key --ks-pass pass:preview --out "build/$name.apk" "$work/aligned.apk"
  "$tools/apksigner" verify "build/$name.apk"; out=build/$name.apk
elif [ -n "${KEYSTORE:-}" ]; then
  out=build/$name.apk
  "$tools/apksigner" sign --ks "$KEYSTORE" ${KEY_ALIAS:+--ks-key-alias "$KEY_ALIAS"} --out "$out" "$work/aligned.apk"
  found=$("$tools/apksigner" verify --print-certs "$out" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)
  [ "$found" = $RELEASE_CERT ] || { rm -f "$out"; echo "That key is not the one that signed 2.09.0 (got $found). Nothing was kept." >&2; exit 1; }
else
  out=build/$name-unsigned.apk; cp "$work/aligned.apk" "$out"
fi
rm -f "build/$name.apk.idsig"
echo "$out  $(du -h "$out" | cut -f1)  $package $VERSION_NAME ($VERSION_CODE)"
