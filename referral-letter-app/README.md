# 紹介状アプリ（iPad・iPhone 用・Web 不要）

診療情報提供書（紹介状）を作る iPad・iPhone のアプリです。**インターネットに公開せず、院内の端末だけで使えます。**

- 画面は `referral-letter/`（Web 版）と同じです。アプリの中に入れてあり、ネットにはつながずに動きます
- 入力内容・定型文・紹介先の候補・当院の情報は、**アプリ専用の保存場所**にだけ保存します（iPad のロック中は暗号化。Safari のように時間がたって消えることはありません）
- 印刷は AirPrint の画面が開きます（印刷画面の共有ボタンから PDF の保存・送信もできます）
- 定型文などの書き出しは共有画面（AirDrop・「ファイル」に保存）。別の iPad へ移すときやバックアップに使います

## iPad に入れる（Mac を使う・おすすめ）

必要なもの：Mac、Xcode（Mac の App Store から無料）、Apple ID、iPad と Mac をつなぐケーブル

1. **このフォルダを Mac に用意する**
   GitHub のこのリポジトリの画面で、ブランチを `claude/loving-johnson-202qgq`（マージ後はマージ先）にして「Code」→「Download ZIP」。展開した中の `referral-letter-app/ReferralLetter.swiftpm` を使います
2. **`ReferralLetter.swiftpm` をダブルクリック**して Xcode で開く（初回は読み込みに少し時間がかかります）
3. Xcode のメニュー「Xcode」→「Settings…」→「Accounts」で、＋ から Apple ID を追加
4. 左の一覧のいちばん上（ReferralLetter）を選び、「**Signing & Capabilities**」の **Team** で自分の Apple ID（Personal Team）を選ぶ
   - 「Bundle Identifier が使えない」と出たら、`jp.miraidental.referralletter` の最後に `2` などを足してください
5. iPad をケーブルで Mac につなぎ、iPad で「このコンピュータを信頼」
6. Xcode 上部の実行先で **自分の iPad** を選び、▶（Run）を押す
   - iPad に「デベロッパモード」を求められたら：iPad の「設定」→「プライバシーとセキュリティ」→「デベロッパモード」をオンにして再起動し、もう一度 ▶
   - 初回は iPad の「設定」→「一般」→「VPN とデバイス管理」で、自分の Apple ID を「信頼」
7. iPad のホーム画面に「紹介状」アプリが入ります。以後は Mac がなくても使えます

### 使える期間について

| Apple ID の種類 | アプリが使える期間 | 期限が切れたら |
|---|---|---|
| 無料の Apple ID | **7日間** | Mac につないで ▶ をもう一度押す（**入力内容・定型文は消えません**） |
| Apple Developer Program（有料・年額） | 1年間 | 同じく ▶ をもう一度押す |

毎週つなぐのが手間なら、Apple Developer Program への登録をおすすめします。登録すると TestFlight を使って、ケーブルなしで院内の iPad・iPhone に配ることもできます（App Store には公開されません）。

## Mac なしで iPad だけで試す（Swift Playgrounds）

1. iPad に「**Swift Playgrounds**」（Apple 製・無料）を入れる
2. `ReferralLetter.swiftpm` を iPad の「ファイル」に入れる（Mac から AirDrop など）
3. 「ファイル」で `ReferralLetter.swiftpm` をタップすると Swift Playgrounds で開く → ▶ で起動

Swift Playgrounds の中で動かす形になります（ホーム画面にアイコンは出ません）。まず試すときに向いています。

## iPhone にも入れたいとき

手順は iPad と同じです（手順6で iPhone を選ぶ）。

## 画面を直したとき（開発者向け）

アプリの画面は `referral-letter/index.html` のコピーです。Web 版を直したら、取り込んでからビルドしてください。

```
referral-letter-app/sync-web.sh
node referral-letter-app/test/app-bridge-test.js   # アプリとのつなぎ部分の確認
```

`app-bridge-test.js` は、Swift のファイルから「画面の読み込み前に実行するスクリプト」を取り出してブラウザで動かし、保存・復元・印刷用ページ（A4 で1枚に収まるか）・書き出しを確認します。Xcode でのビルドそのものは Mac で行ってください。

## ファイル構成

| ファイル | 内容 |
|---|---|
| `ReferralLetter.swiftpm/Package.swift` | アプリの設定（名前「紹介状」・アイコン・対応端末） |
| `ReferralLetter.swiftpm/ReferralLetterApp.swift` | アプリ本体（画面の表示、保存、印刷、書き出し、確認画面） |
| `ReferralLetter.swiftpm/Web/` | 画面（`referral-letter/` のコピー） |
| `ReferralLetter.swiftpm/Assets.xcassets` | アプリのアイコン |
