# 開発版 (Android) の自動アップデート

状態: 着手 (2026-12-16 の依頼。開発者が、置き場所と新旧の見分け方を選んだ)。

## 背景
完成版は、起動したときに GitHub の最新の Release を見て、新しい APK があればバナーを出し、アプリがダウンロードして、インストールは Android に任せる (docs/plans/in-app-update.md)。開発版は、次の 2 つの理由で、更新の確認をしていない。
1. APK が**下書き (draft) の Release「dev」**にあり、ログインしていないアプリからは見えない
2. 開発版は、版の番号 (`package.json`) が変わらないまま main の push ごとに作り直されるので、「版が上がったか」では新旧を見分けられない

開発者が決めたこと: ① 開発版の APK は、**公開のプレリリース**に置く (リポジトリはすでに PUBLIC で、同じ鍵で署名している)。② 新旧は、**ビルドの通し番号** (GitHub Actions の実行番号) で見分ける。

インストールまで自動にはしない (完成版と同じ。Play プロテクトに止められた経緯があるため。権限 `REQUEST_INSTALL_PACKAGES` は足さない)。

## 新しい動き
- main への push で作る開発版の APK を、Release「dev」(公開のプレリリース。「最新」には入らない) に `focusr-dev-<N>.apk` として置く。`<N>` は `github.run_number`。置いたあと、前の `focusr-dev*.apk` は消す (新しいものを置いてから消す)
- 開発版の APK の `versionCode` は `1000000 + N`、`versionName` は `<package.json の version>-dev.<N>`。いま入っている開発版の `versionCode` (完成版と同じ作り方の 20xxxx) より大きいので、入れ直しは要らない (推測。実機では未確認)
- 開発版のアプリは、起動したとき `https://api.github.com/repos/marusako/focusr/releases/tags/dev` を見て、自分の通し番号より大きい `focusr-dev-<N>.apk` があれば、完成版と同じバナーを出す。ダウンロードと、インストールを Android に任せる流れも同じ
- 自分の通し番号は、`getInfo().build` (versionCode) から `build - 1000000` で求める。1000000 未満 (前の作りの開発版) は 0 として扱う
- 完成版の更新の確認は、変えない (`releases/latest` のまま。プレリリースは混ざらない)

## 外から見える形

### `src/mobile-update.js` に足す (既存の関数・動きは変えない)
- `DEV_CODE_BASE = 1000000` (named export)
- `devVersionCode(runNumber)` → `DEV_CODE_BASE + runNumber`。`runNumber` が 1 以上 899999 以下の整数でなければ `Error` を投げる (`versionCode` と同じく、投げて止める)
- `devApkUpdate(release, currentBuild)` → `{ version: 'dev-<N>', page, apk }` か `null`
  - `release`: GitHub の API の答え (`releases/tags/dev`)。`currentBuild`: 自分の `versionCode` (文字列か数値)
  - 次のどれかなら `null`: `release` が空・`draft` が true・`prerelease` が true でない・`assets` が配列でない・`html_url` がこのリポジトリの `releases/tag/` で始まらない・`currentBuild` が 0 以上の整数にできない
  - 資産 (asset) の名前が `^focusr-dev-(\d+)\.apk$` で、`browser_download_url` がこのリポジトリの `releases/download/` で始まるものだけを見る。`N` が自分の通し番号 (`max(0, currentBuild - DEV_CODE_BASE)`) より**大きい**もののうち、最大の `N` を選ぶ。なければ `null`
  - 戻り値: `version` は `dev-<N>`、`page` は `release.html_url`、`apk` は選んだ資産の URL

### `mobile/AppUpdate.java`
- `download` の `version` の形に、`dev-<数字>` も許す (`[0-9]+\.[0-9]+\.[0-9]+` か `dev-[0-9]+`)。保存する名前は今までどおり `focusr-<version>.apk`。URL の絞り込み (`releases/download/`) は変えない

### `src/renderer.js` (`checkMobileUpdate`)
- 開発版 (`isDevAppId(id)`) は、`releases/tags/dev` を取って `devApkUpdate(json, build)` で調べる。完成版は今までどおり `releases/latest` と `apkUpdate`。`getInfo()` の `build` を使う
- 見つかったあとの動き (`dispatchUpdate({ type: 'available', ... })`) は同じ。バナーの文言は変えない (「新しいバージョン dev-57 があります」)

### ビルド (`.github/workflows/android-build.yml`)
- 開発版のとき: `versionCode` は `devVersionCode(run_number)`、`versionName` は `<版>-dev.<run_number>`、APK の名前は `focusr-dev-<run_number>.apk`
- Release「dev」を、公開のプレリリースにする (`--draft=false --prerelease --latest=false`)。ない場合は `gh release create dev --prerelease` で作る。`focusr-dev-<N>.apk` を置いたあと、ほかの `focusr-dev*.apk` を `gh release delete-asset` で消す
- `android.yml`・`release.yml` など、ほかのワークフローが `release` のイベントで動かないことを確かめる (公開したときに、意図しない動きが起きないように)

### 文書
- `README.md` の開発版の説明 (下書きの Release・更新の知らせは出ない) を、新しい動きに直す

## テストのコマンド
- 新しい分: `node --test test/mobile-update-dev.test.js`
- 全部: `npm test` (終了コード 0。既存の `mobile-update.test.js` などを壊さない)

## 受け入れ条件
1. `devVersionCode` と `devApkUpdate` の各条件 (上の「null になる条件」の 1 つずつ、`N` が自分と同じ・小さい・大きい、資産が複数のとき最大を選ぶ、名前や URL がおかしい資産は無視、`currentBuild` が文字列・数値・前の作りの値) にテストがある
2. `npm test` が通る
3. (Actions と実機。開発者が確かめる) main に push すると Release「dev」が公開のプレリリースになり、`focusr-dev-<N>.apk` だけが残る。前の開発版を入れた端末で、起動するとバナーが出て、ダウンロードして更新できる。完成版の「最新」は v0.2.0 のまま

## 進め方
- tester が受け入れテストを先に書く → 本体が落ちることを確かめる → implementer が実装する → `npm test` の終了コードで判定。コミットは、ビルドの流れの変更なので、テストが通ってから 1 つにまとめる。push は開発者が決める (push すると開発版のビルドが動き、Release「dev」が公開になる)
- 費用の見込み (推測): $3〜5
