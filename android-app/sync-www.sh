#!/usr/bin/env bash
# 웹 본체(저장소 루트) → android-app/www 로 Capacitor 웹 자산 동기화
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
dst="$here/www"
rm -rf "$dst"
mkdir -p "$dst/assets"
cp "$root/index.html" "$dst/index.html"
cp "$root/net.js" "$dst/net.js"
cp "$root/manifest.webmanifest" "$dst/manifest.webmanifest"
cp "$root/icon-192.png" "$dst/icon-192.png"
cp "$root/icon-512.png" "$dst/icon-512.png"
cp "$root/privacy.html" "$dst/privacy.html"
cp -r "$root/assets/skins" "$dst/assets/skins"
echo "[sync-www] www/ 동기화 완료: $(find "$dst" -type f | wc -l) files, $(du -sh "$dst" | cut -f1)"
