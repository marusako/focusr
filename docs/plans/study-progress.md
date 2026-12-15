# 予定・ラウンドを、学習の進行管理に入れ替える (プラン)

状態: **承認済み (2026-12-16)。** 全体の進め方は下の「進め方」のとおり。いま着手しているのは ① (`src/study.js`・`src/study-import.js`)。

## 背景
カレンダーの「予定」と「ラウンド」を消し、問題集を期間内に終わらせるための「学習進行管理」に入れ替える。対象は Android 版 (APK)。問題数は、外部の AI に問題集の写真を読ませ、決まった形の文で答えてもらい、アプリに貼り付けて取り込む (アプリと AI は直接つながない)。

決めたこと:
- カレンダーは形 (月の表示・日の選択) だけ残し、予定とラウンドを消す。外部カレンダー (iCal の取り込み) も消す
- 今のデータ (`events`・`timetable`) は、書き出しを案内してから消す
- AI の答えは「貼り付け」で取り込む
- 問題は「章 (単元) ごと + 通し番号」 (例: 1 章 1〜30、2 章 31〜55)
- 休日は学習項目ごとに、カレンダーで 1 日ずつ選ぶ (土日とは関係ない)。1 日あたりの問題数は、休日を除いて計算する
- 自動アップデートは今の仕組み (バナー → アプリがダウンロード → Android の画面で 1 回押す) のまま。今回は変えない

## データの形 (localStorage の `study`。書き出しファイルにも入れる)
```
{ items: [{
  id: 'st-1', title: '数学 青チャート',
  start: '2026-12-01', end: '2027-01-31',          // 期間 (YYYY-MM-DD。両端を含む)
  chapters: [{ name: '1章 方程式', from: 1, to: 30 }],   // 通し番号の範囲 (重ならない・すき間は可)
  restDays: ['2026-12-24'],                         // この項目の休日
  done: [{ date: '2026-12-02', from: 1, to: 10 }],  // 進み具合の記入 (何問目〜何問目)
}] }
```

## ① 外から見える形

### `src/study.js` (画面 (DOM) に依存しない純粋な関数。日付は `YYYY-MM-DD` の文字列 = dateKey)
定数: `MAX_ITEMS = 50`、`MAX_CHAPTERS = 100`、`MAX_DONE = 2000`、`MAX_TITLE_LENGTH = 40`。

- `parseStudy(raw)` → `{ items }`。保存データを確かめて、正しい形のものだけ残す。`raw` が壊れていても (null・配列・文字列など)、`{ items: [] }` を返して投げない
  - item は、次のどれかなら**その item ごと捨てる**: `id` が空の文字列・`title` が (前後の空白を除いて) 空か 40 文字超・`start`/`end` が実在する日付でない・`start > end`
  - 同じ `id` が 2 つあれば、後のものを捨てる
  - `chapters` の要素は、`name` が (前後の空白を除いて) 1〜40 文字・`from`/`to` が整数で `1 <= from <= to` のものだけ残す。ほかの章と範囲が重なる章は、後のものを捨てる。最大 `MAX_CHAPTERS` 件
  - `restDays` は、実在する日付だけ残し、重複を除いて昇順に並べる
  - `done` の要素は、`date` が実在する日付・`from`/`to` が整数で `1 <= from <= to` のものだけ残す。最大 `MAX_DONE` 件 (超えた分は後ろを捨てる)
  - `chapters`・`restDays`・`done` が配列でなければ空の配列にする (item は捨てない)
  - 件数は最大 `MAX_ITEMS`
- `nextStudyId(items)` → `'st-N'`。N は、既存の `st-数字` の最大値 + 1 (なければ 1)
- `totalProblems(item)` → 章の範囲に入る問題の数 (章は重ならない前提で、各章の `to - from + 1` の合計)
- `solvedSet(item)` → `Set<number>`。`done` の範囲の和集合 (重なりは 1 回だけ)。**章の範囲の外の番号も入る**
- `remainingProblems(item, beforeKey = null)` → 章の範囲の問題のうち、まだ解いていない数。`beforeKey` を渡すと、`date < beforeKey` の記入だけを解いたものとして数える。章の範囲の外の記入は数えない
- `chapterProgress(item)` → `[{ name, from, to, solved, total }]` (章の順のまま)。`solved` は、その章の範囲に入る、解いた問題の数
- `studyDays(item, fromKey)` → `fromKey` から `item.end` まで (両端を含む) の日のうち、`restDays` に入らず、`item.start` 以降の日の数。`fromKey > item.end` なら 0
- `dailyQuota(item, todayKey)` → 今日の目標 (整数)
  - `todayKey` が期間の外 (`< start` か `> end`)・今日が休日・残りの日数が 0・今日の始まりの残りが 0 のときは 0
  - それ以外は `ceil(remainingProblems(item, todayKey) / studyDays(item, todayKey))`
  - 今日の記入は、今日の目標を変えない (明日の目標に効く)
- `solvedOn(item, dateKey)` → その日の記入の和集合の数 (重なりは 1 回だけ。章の範囲の外は数えない)
- `dayPlan(item, dateKey)` → `{ inPeriod, rest, solved }`。`inPeriod`: `start <= dateKey <= end`、`rest`: `restDays` に入るか、`solved`: `solvedOn`
- `toggleRestDay(item, dateKey)` → 新しい item (元は変えない)。入っていれば外し、なければ足す (昇順を保つ)。期間の外の日や、実在しない日付は、元の item をそのまま返す
- `addProgress(item, { date, from, to })` → 新しい item (元は変えない。`done` の最後に足す)。次のどれかなら `null`: `date` が実在しない日付・`from`/`to` が整数でない・`from < 1`・`from > to`・章が 1 つもない・範囲が章の全体の範囲 (最小の `from` 〜 最大の `to`) から出る・`done` が `MAX_DONE` 件
- `removeProgress(item, index)` → 新しい item (元は変えない)。`done` の `index` 番目を消す。範囲外の `index` は元の item をそのまま返す

### `src/study-import.js` (AI の答えを読む。純粋な関数)
- `STUDY_HEADER = 'FOCUSR-STUDY 1'`、`STUDY_FOOTER = 'END'`
- `studyPrompt()` → 「AI への頼み方」の文 (文字列)。`STUDY_HEADER` と `STUDY_FOOTER` と、行の形の例 (`章:` で始まる行) を含む
- `parseStudyImport(text)` → 次のどちらか
  - `{ ok: true, chapters: [{ name, from, to }] }` (行の順のまま)
  - `{ ok: false, error: { reason, line } }`。`line` は貼り付けた文の何行目か (1 から数える。行を特定できないときは `null`)
- 読み方
  - 各行は、まず Unicode の NFKC で正規化する (全角の数字・コロン・縦線・波線・ハイフンを半角にそろえる)。前後の空白は除く
  - 正規化した行が `STUDY_HEADER` と等しい最初の行から、次の `STUDY_FOOTER` と等しい行までだけを読む。その前後の文 (AI の前置き・説明・```の囲み) は読まない。空行は飛ばす
  - 章の行は `章: 名前 | 始まり-終わり` の形 (正規表現で `^章:\s*(.+?)\s*\|\s*(\d+)\s*[-~〜]\s*(\d+)$`)。名前は 1〜40 文字
  - エラーの `reason` と `line`:
    - `'no-header'` (`line: null`): ヘッダーの行がない
    - `'no-end'` (`line: null`): ヘッダーのあとに `END` の行がない
    - `'bad-line'` (その行): 空行でも章の行でもない行。名前が 40 文字を超える行も
    - `'bad-range'` (その行): `from < 1` か `from > to`
    - `'overlap'` (あとの方の行): それまでの章と範囲が重なる
    - `'too-many'` (101 つ目の章の行): 章が `MAX_CHAPTERS` を超える
    - `'empty'` (`line: null`): 章が 1 つもない
  - 複数のエラーがあるときは、**上の行から順に読んで、最初に見つけたもの**を返す (`no-end` は、行を全部読んだあとに分かる)

### 問題番号の上限 (2026-12-16 に追加)
章の範囲を 1 問ずつ数えるため、AI の読み間違い (例: `1-99999999999`) で画面が固まらないように、通し番号に上限を置く。
- `study.js` に `MAX_PROBLEM = 10000` を named export で足す
- 「正しい範囲」の条件に `to <= MAX_PROBLEM` を足す: `parseStudy` の章と記入 (`done`) は、超えるものを捨てる。`addProgress` は超えると `null`
- `parseStudyImport` は、`to > MAX_PROBLEM` の行を `bad-range` にする (その行の番号)。`MAX_PROBLEM` ちょうどは通る

### tester の報告から受け入れた前提 (2026-12-16)
- `MAX_ITEMS`・`MAX_CHAPTERS`・`MAX_DONE`・`MAX_TITLE_LENGTH`・`STUDY_HEADER`・`STUDY_FOOTER` は named export
- `parseStudy`: `id` が文字列でない item も捨てる。`done` の上限は、不正な要素を除いたあとの先頭 `MAX_DONE` 件。重なる章の比較は、先に残った章とだけ行う
- `chapterProgress` は `{ name, from, to, solved, total }` だけ、`dayPlan` は `{ inPeriod, rest, solved }` だけのオブジェクト (余計なキーを足さない)
- `toggleRestDay`・`removeProgress` の「元の item をそのまま返す」は、同じ参照を返す (`assert.equal`)。`toggleRestDay` は、期間の初日と最終日は足せて、前日と翌日は足さない
- `addProgress` は、`from`/`to` が数値でない (文字列 `'1'` など) ときも `null`
- `studyDays` は、`fromKey` が `start` より前でも、`start` からの日数を返す
- `parseStudyImport`: `line` は、正規化や空行の読み飛ばしの前の、貼り付けた文の元の行番号 (前置きの行も数える)。章が 100 件ちょうどなら通り、101 件目で `too-many`。名前の前後の空白は除く。改行は `\n` と `\r\n` のどちらも使える。全角のヘッダー (`ＦＯＣＵＳＲ－ＳＴＵＤＹ　１`) も、NFKC で通る
- 日付の扱いのテストは、子プロセスで `TZ` を変えて確かめる。`study.js` は `src/calendar.js` の `parseDateKey` などを import してよい

## テストのコマンド
- ① だけ: `node --test test/study.test.js test/study-import.test.js`
- 全部: `npm test` (終了コード 0)

## 受け入れ条件 (①)
1. 上の「外から見える形」の各関数・各エラーに、テストがある (境界: 期間の初日・最終日・休日・残り 0・重なる記入・章の外の記入・全角の貼り付け・コードの囲み・前置きの文)
2. 日付は、ローカルの暦の日として扱う (タイムゾーンで 1 日ずれない。例: `new Date('2026-12-01')` の UTC 解釈に頼らない)
3. 既存の `src/calendar.js` の `parseDateKey`・`toDateKey`・`dateKeysBetween` は使ってよい (名前と動きは変えない)。`study.js` が、画面・localStorage・`Date.now()` を直接使わない (今日は引数で受け取る)

## ② 画面を足す (古いものは消さない。消すのは ③)

### 方針
- カレンダーのパネルの上のタブ (今は「カレンダー」「記録」) に、3 つ目の **「学習」** を足す。古いカレンダーのタブには触らない。③ で古いタブを消すときに、「学習」を中心にする
- 学習の画面の組み立ては、`renderer.js` (すでに 3500 行) に足さず、新しい `src/study-panel.js` (`createStudyPanel(deps)`。`wheel-picker.js` の `createWheelPicker` と同じ、部品を返す形) に書く。`renderer.js` からは、データ・保存・言語・今日の日付を渡して呼ぶだけにする
- データは localStorage の `study` (`{ items }`)。`parseStudy(load('study', null))` で読み、変えたら `save('study', study)`。書き出し・読み込みの `DATA_KEYS` (`data-file.js`) に `study` を足す (`events`・`timetable` は ③ まで残す)
- 文言は、`src/i18n.js` の en・ja・ko と `src/locales/*.js` の 7 言語の**すべて**に、同じ項目を足す (テスト `test/i18n.test.js` が、項目と差し込み部分の一致を確かめている)。項目の名前は `study` で始める

### ②-1 計算部分 (テストで確かめる)。`src/study.js` に足す
- `makeItem({ title, start, end, chapters }, id)` → `{ ok: true, item } | { ok: false, reason }`
  - `reason` は、上から順に見て最初に当てはまるもの: `'title'` (前後の空白を除いて空か 40 文字超)・`'period'` (`start`/`end` が実在する日付でない、または `start > end`)・`'no-chapters'` (`chapters` が配列でないか空)・`'chapter'` (章の `name` が前後の空白を除いて 1〜40 文字でない、`from`/`to` が `isRange` の条件 (整数・`1 <= from <= to <= MAX_PROBLEM`) を満たさない)・`'overlap'` (章の範囲が、先に出てきた章と重なる)・`'too-many'` (章が `MAX_CHAPTERS` 超)
  - `ok` のときの `item` は `{ id, title (前後の空白を除く), start, end, chapters (name は前後の空白を除く。順は入力どおり), restDays: [], done: [] }`
- `updateItem(item, { title, start, end, chapters })` → `{ ok, item } | { ok: false, reason }`。検証は `makeItem` と同じ。`ok` のとき、`id` と `done` は元のまま、`restDays` は新しい期間の中のものだけ残す
- `suggestRange(item, dateKey)` → 「進み具合の記入」のフォームの初めの値 `{ from, to } | null`
  - `from` は、章の範囲の問題のうち、まだ解いていない (`done` 全体の和集合に入らない) 最小の番号。なければ (章がない・全部解いた) `null`
  - `to` は、`from` を含む章の最後の番号と、`from + max(1, dailyQuota(item, dateKey)) - 1` の小さいほう

### ②-2 画面 (`src/study-panel.js` と `index.html`・`style.css`・`renderer.js` の最小の変更・翻訳)
1. **一覧**: 項目ごとのカード。名前・期間・全体の進み具合のバー (解いた数 / 全体)・「今日の目標 N 問」(期間の外・休日・終わったときは、それぞれ別の文言)。いちばん下に「＋ 学習項目を追加」。項目がなければ、使い方の短い説明 (AI に頼む → 貼り付ける)
2. **追加・編集のフォーム**: 名前・始まり・終わり (`input type="date"`)・章の行 (名前・から・まで。行の追加と削除)。「AI の答えを貼り付ける」の入力欄と「読み取る」ボタン (`parseStudyImport`。成功したら章の行に入れる (すでにある章は置き換える)。失敗したら `error.reason` と `error.line` に合わせた文言を出す)。「AI への頼み方をコピー」ボタン (`studyPrompt()` をクリップボードへ。コピーできない環境では、文を入力欄に出す)。「保存」は `makeItem` / `updateItem` が `ok` のときだけ。失敗は `reason` ごとの文言を出す。編集には「この項目を削除」(確認をはさむ)
3. **項目の画面** (カードを押して開く): 章ごとの進み具合のバー (`chapterProgress`)・今日の目標 (`dailyQuota`)・月のカレンダー (期間は色、休日は印、解いた日は点 (`dayPlan`)。日を押すと、その日の「休日にする / 休日をやめる」ボタンを出し、`toggleRestDay`)・進み具合の記入 (日付 (初めは今日)・から・まで。初めの値は `suggestRange`。`addProgress` が `null` なら、範囲が章の外であることを文言で伝える)・記入の一覧 (新しい順。× で `removeProgress`)・「編集」ボタン
4. 保存のたびに、画面を描き直す。今日の日付は `toDateKey(new Date())` を、描き直すときに取る (`study.js` には渡すだけ)
5. 日付と数の表示は、`Intl` で、選んでいる言語に合わせる (既存の `formatDate` と同じ方針)

### ② の受け入れ条件
1. `npm test` が通る (終了コード 0)。新しい計算 (`makeItem`・`updateItem`・`suggestRange`) と、`data-file` の `study` の書き出し・読み込みに、テストがある
2. `test/i18n.test.js` が通る (新しい文言が 10 言語すべてにある)
3. `npm run dev` で開いた画面で、(開発者が確かめる) 項目の追加 → AI の答えの貼り付け → 記入 → 休日の切り替え → 再読み込みしても残る、が動く。古いカレンダーのタブは、今までどおり動く

### ② の進め方
- ②-1: tester が `makeItem`・`updateItem`・`suggestRange` と `data-file` のテストを書く → implementer が実装
- ②-2: 画面は自動テストの仕組みがない (DOM のテストの道具を入れない)。implementer が `study-panel.js` などを書き、`npm test` と、`npm run dev` が起動して `index.html` と `study-panel.js` を配ること (HTTP 200) まで確かめる。見た目の確認は開発者
- ②-1 のコミットと ②-2 のコミットを分ける

## ③ 古いものを消す (段階ごとにテストを通し、コミットを分ける)

調べた結果 (2026-12-16): `renderer.js` が予定・ラウンド・外部カレンダーの部品をほぼすべて使っている (`calendar.js`・`schedule.js`・`round-timer.js`・`card-face.js`・`web-feeds.js`)。`focus-log.js` は `schedule.js` と `calendar.js`、`lock-screen.js` は `round-timer.js`、`settings.js` は `schedule.js` を使う。`calendar.js` の日付の道具 (`toDateKey`・`parseDateKey`・`monthDays`・`dateKeysBetween` など) は、`study.js`・`study-panel.js`・`focus-stats.js` も使うので残す。`renderer.js` は DOM のテストがなく、消し残しの参照 (未定義の名前) が実行するまで分からないため、ESLint の `no-undef` と `no-unused-vars` で確かめる (プロジェクトには入れない。作業用の一時フォルダーに入れて使う)。

- **③-1 画面と renderer を外す**: `index.html`・`style.css`・`renderer.js` から、予定・ラウンド・外部カレンダー・「次の予定」の行・ラウンドのカードの表と裏・予定とラウンドの通知とアラーム・「予定の前に知らせる」を外す。`calendar.js` などの部品の**ファイルと、そのテストは、まだ消さない** (どこからも使われなくなるだけ)。「カレンダー」のタブは、月のカレンダー (月の移動・日を選ぶ・選んだ日の見出し) の「形」だけ残し、予定の点・予定の一覧・下の引き出し・時間割の道具・外部カレンダーは消す。「記録」と「学習」のタブは、そのまま
- **③-2 使われなくなった部品を消す**: `schedule.js`・`round-timer.js`・`card-face.js`・`ical-feed.js`・`feed-store.js`・`web-feeds.js`・`vendor/ical.js` (とライセンスの文章)・`calendar.js` の予定の部分と、それぞれのテストを消す。`focus-log.js` は予定ごとの記録をやめて日の合計だけにし、`lock-screen.js`・`app-block.js` はラウンドの区切りをなくし、`settings.js` は `scheduleReminder`・`timetableGenerate` を消す (古い保存データに残っていても読まない)。`mobile/UrlVault.java` と `MainActivity.java` の登録、`package.json` の `ical.js`・ワークフローの記述も消す。変わるテストは、新しい形に合わせて直す
- **③-3 文言と文書を片付ける**: 使われなくなった文言を 10 言語から消す (記録のタブの「予定ごと」の説明も直す)。README・ROADMAP を直す
- ④ (初回の案内と書き出し) と、`data-file.js` の `DATA_KEYS` から `events`・`timetable` を外すのは、③ のあと

## 全体の進め方 (承認済み)
- 順番: ① `study.js`・`study-import.js` → ② 新しい画面を足す → ③ 古いものを層ごとに消す → ④ 初回の案内と書き出し。①〜④ のそれぞれで止めて、ユーザーに見てもらう。コミットは層ごとに分ける
- ② に入る前に、費用 (全体で $20〜40 の見込み。推測) をもう一度確かめる
- 消す層 (③): 画面 (index.html・style.css) → renderer.js の予定・ラウンド・外部カレンダーの節 → 本体 (schedule.js・round-timer.js・card-face.js・ical-feed.js・feed-store.js・web-feeds.js・vendor/ical.js・mobile/UrlVault.java・calendar.js の予定の部分・それぞれのテスト) → つながりの付け替え (focus-log.js は日の合計だけにする・lock-screen.js と app-block.js はラウンドの区切りをなくす・settings.js の scheduleReminder と生成の既定値・data-file.js の DATA_KEYS) → 翻訳 (10 言語)
- 今のデータ: 更新後の初回起動に、`events`・`timetable` に中身があれば案内を 1 回出す。「書き出す」(前の版で読み込めば戻せる形) と「消す」を置く
- 気をつけること: 記録の画面の合計とレベル (xp) は壊さない。ラウンドの区切りを使っていたアプリ制限は、通常のタイマーの時間帯だけになる
