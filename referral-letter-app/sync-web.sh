#!/bin/sh
# referral-letter/（画面）の最新をアプリに取り込む。画面を直したら実行してからアプリをビルドする
set -e
cd "$(dirname "$0")"
DST=ReferralLetter.swiftpm/Web
mkdir -p "$DST/icons"
cp ../referral-letter/index.html ../referral-letter/manifest.webmanifest "$DST/"
cp ../referral-letter/icons/*.png "$DST/icons/"
echo "取り込みました: $DST"
