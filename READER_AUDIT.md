# Reader 調査・修正レポート — 2026-12-24

対象: `lnreader/lnreader` master `58804549` (2026-12-23; 調査開始時は `bbddf06a`) と最新 stable release `v2.1.5` (`90e0bd99`, 2026-12-06)。
`main` ブランチは 2.0 書き換え前の 2024-07-13 (`da16d027`) なので、"stable" は最新の release tag を指す。
調査中に upstream master が 4 commit 進んだが、いずれも reader (`assets/reader`, `src/screens/reader`) には触れていないため、以下の実測・判定はそのまま当てはまる。

検証環境: Node v26.13.1 / pnpm 11.20.0 / Firefox Developer Edition (headless, Marionette 直叩き) / jsdom 20.0.3。
判定は Issue の Close 状態ではなく、現行コードの読み出しと実際のテスト・実測にもとづく。

## 1. 最新 upstream の不具合と対応状況（このブランチで修正済み）

| Issue                                             | upstream の状態                                    | 調査時の現行コードでの判定                                                                                                                                                                                                                                                                                                                                                                                                      | このブランチでの対応                                                                                                                                                                                | 確度                                            |
| ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| #1451 Progress bar not calibrated                 | closed 2026-11-28 (コメントで `0327d445` = v2.1.5) | ドラッグ 100% → 最下端は `0327d445` で修正済み。しかし「校正」＝章頭で 0% にならない（450px viewport / 5744px 章で章頭 7%）、seekbar と保存の分母が別（25% スクロールで表示 30 / 保存 31）、100% 復元が最下端の 176px 手前で 97% 表示、が残っていた                                                                                                                                                                             | 進捗を章のスクロール範囲の正規化（0% = 章頭、100% = 章末）に統一し、保存・復元・seekbar・footer・モード切替・paged のすべてが同じ定義を使う (`5c93b951`)                                            | 高                                              |
| #1535 Open chapters exactly where you left off    | closed 2026-11-28                                  | 修正済み。Library の Continue Reading は `History`（`ChapterInfo` 継承）を渡すが、reader は `useChapter.getChapter()` が DB 行を読み直す。既存テスト "uses database progress as the source of truth on initial open"、プレビュー復元実測（progress 50 → 50%）も一致                                                                                                                                                             | 変更なし                                                                                                                                                                                            | 高                                              |
| #884 Logic flaw in the chapter progress bar       | closed 2024-06-11                                  | 旧 VanJS 実装の症状は 2.0 書き換えで消えている。同族の「下端比率・分母不一致」は残っていた → #1451 と同じ修正で解消                                                                                                                                                                                                                                                                                                             | 変更なし（#1451 の修正に含まれる）                                                                                                                                                                  | 高                                              |
| #930 Resume from history isn't resuming correctly | closed 2024-08-10                                  | 復元は動くが、修正前は 100% 復元が最下端より 176px 手前（seekbar 97%）だった                                                                                                                                                                                                                                                                                                                                                    | #1451 の修正で厳密化（100% → `maxScroll` ぴったり）                                                                                                                                                 | 高                                              |
| #1816 Paged reading skips last page               | open (2026-04-14, 2.0.3 報告)                      | Firefox 実測では再現せず `totalPages` は実カラム数と一致（14/14, 4/4, 45/45, 3/3）。ただし `totalPages = floor((scrollWidth + 2*padding)/clientWidth + 0.001)` は multi-column の `scrollWidth` の意味論に依存し、最後のカラムの内容幅しか返さないエンジンでは 1 ページ足りなくなり、そのページが `next` を誘発する（症状と一致）。PR #1914 は未マージで、前提の `currentPage <= totalPages` は現行 `useChapter` には存在しない | `totalPages` を `Range.getClientRects()` で実レイアウトの内容右端から算出（`ceil((contentRight - paddingLeft) / pitch)`）。空の末尾カラムも数えない。`scrollWidth` 方式は計測不能時のフォールバック | 実装済み／Chromium(WebView) 実機確認が残る      |
| #1999 Reader WebView has no origin                | open (2026-08-20)                                  | 未修正。`buildShellKey()` の `baseUrl` は `isDownloaded ? undefined : plugin?.site`。downloaded 章と local EPUB（`isDownloaded: true`）は baseUrl なし → opaque origin で localStorage 等が使えない。PR #2012 未マージ。既存テストが `baseUrl undefined` を固定していた                                                                                                                                                         | downloaded / local 章に `https://lnreader.local/` の baseUrl を与える（online 章は `plugin.site` のまま）                                                                                           | 実装済み／実機確認が残る                        |
| #2025 Local imported ones reader broken           | open (2026-08-30)                                  | 原因を再現。EPUB 章 XHTML の `<style>` が `sanitizeChapterText` を通過し、`#LNReader-chapter.innerHTML` 経由で document 全体に適用。`body{font-size:13px}` が `--readerSettings-textSize` を上書きし、文字サイズ 16→30 でも 13px のまま（Firefox 実測）                                                                                                                                                                         | 章 CSS を `#LNReader-chapter` にスコープし、reader 設定が持つ typography と絶対 `font-size` を落とす。EPUB の外部 stylesheet は import 時に `<style>` へインライン化。プレビューも同じ前処理を通す  | 実装済み（報告者の 16MB EPUB そのものは未確認） |

## 2. 追加で見つけた問題と対応

| 問題                                                           | 調査時の実測                                                                                                                      | 対応                                                                                                                                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. 進捗が下端比率（章頭が 0% でない）                          | 章頭で seekbar `7%`、25% スクロールで表示 30 / 保存 31、最下端で保存 `103`、100% 復元が `97%`・176px 手前、50% 復元が `48%`       | 正規化スクロール範囲に統一。修正後: 章頭 0%、25% → 25/25、最下端 → 100/100、50% 復元 → `scrollY 2735`(=50%)/50%、100% 復元 → `5470`(=maxScroll)/100% |
| B. Paged で戻るページが保存されない                            | page 1→2→1 で保存が `14, 21, 21` のまま（`newProgress > chapter.progress` 条件）                                                  | page/(totalPages-1) で両方向保存。修正後 `8, 15, 8`                                                                                                  |
| C. モード切替の分母違いドリフト                                | 50% スクロール → Paged → Scroll で 2735 → 2832 (+97px)                                                                            | 同じ範囲定義で変換。修正後 2735 → 2945（最近傍ページへの丸め、最大 ±半ページ ≈ ±210px は離散ページの限界）                                           |
| D. 章切替直後に新章の位置が保存される                          | Chapter 2 へ切替直後に `save data:7`                                                                                              | 章頭 0% になったため `data:0`。保存イベント自体は出る                                                                                                |
| E. `autoSaveInterval` が未使用、unmount / 非表示で保存されない | `core.js` で代入のみ。保存は scrollend / ページ送り / infinite scroll / TTS のみ                                                  | スクロール中は `autoSaveInterval` ごとに最大1回保存、`visibilitychange`(hidden) と `pagehide` で即保存、同位置の重複保存は抑止（jsdom test 3 件）    |
| F. 章名が HTML 未エスケープ                                    | `<div class="transition-chapter">${chapterName}</div>` に素で挿入。`Chapter <1>` の `<1>` がタグとして消える、`</div>` で構造破壊 | `escapeHtml()` で挿入                                                                                                                                |
| G. 既読閾値 97%                                                | 正規化後は「範囲の最後の 3% を残して既読」になる                                                                                  | `percentage >= 100` に変更（= 章末到達でのみ既読）                                                                                                   |
| H. スムーズな % 表示（オペレータ要件）                         | —                                                                                                                                 | 修正後 Firefox 実測: 40 段階スクロールで seekbar/footer が 0→97% まで毎ステップ単調増加・全て異なる値（rAF ごとに更新）                              |

## 3. ソースコード上の原因とテスト結果

| 項目      | 原因箇所                                                                                                                                                                                 | テスト                                                                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A / B / C | `assets/reader/js/core.js` の `document.onscrollend` / `pageReader` / モード切替 / `calculatePages`、`index.js` の `seekbarEnd`・`onScrollRatio`・`Scrollbar`・`Footer`                  | 単一定義 `window.readerProgress`（`get` / `scrollTop` / `end` / `range` / `pageFor` / `pageProgress`）へ集約。`readerCore.test.ts` 22 tests（新規/更新含む）                                                                                                                                                                        |
| #2025     | `sanitizeChapterText.ts` は `style` を allowedTags に含み、`core.js` は innerHTML で章を挿入、`index.css` の `body { font-size: var(--readerSettings-textSize) }` が後勝ちで上書きされる | `scopeChapterCss.ts` 新設（11 tests）＋ `sanitizeChapterText` 経由で適用、`inlineStylesheets.ts`（4 tests）、EPUB import で CSS をインライン化。Firefox 実測: fixture 4 の `<style>` は `#LNReader-chapter p { margin: 0; text-indent: 1.5em; }` に変換され、文字サイズ 16→30 で p が 16→30px、indent 24→45px、フォント Lora も適用 |
| #1999     | `readerShell.ts` `buildShellKey`                                                                                                                                                         | `LOCAL_CHAPTER_ORIGIN = 'https://lnreader.local/'`。`readerShell.test.ts` に local origin のテスト追加、`WebViewReader.test.tsx` の downloaded 章の期待値を更新                                                                                                                                                                     |
| #1816     | `core.js` `pageReader.repaginate` の `totalPages` 計算                                                                                                                                   | `contentColumns()` を追加。jsdom で 「scrollWidth が 4 カラムでも内容が 5 カラム目に届くなら 5 ページ」「空の 6 カラム目は数えない」をテスト。Firefox 実測: 14/4/3 ページで最終ページに末尾段落が表示                                                                                                                               |
| E         | `core.js` `saveProgress` / `autoSaveInterval` / `visibilitychange` / `pagehide`                                                                                                          | jsdom: スクロール中の間欠保存、hidden/pagehide 保存、重複抑止                                                                                                                                                                                                                                                                       |
| F         | `readerDocument.ts`                                                                                                                                                                      | `readerDocument.test.ts` にエスケープのテスト                                                                                                                                                                                                                                                                                       |
| G         | `hooks/useChapter.ts` `saveProgress`                                                                                                                                                     | `useChapter.test.ts`: 97 では既読にせず、130 (clamp 100) で既読                                                                                                                                                                                                                                                                     |

全体: `pnpm test` → 168 suites / 1687 tests pass（このブランチ）。`pnpm run check` (format:check + lint + type-check) pass。

## 4. ローカルプレビューの実装内容

`pnpm reader:preview`（= `node scripts/reader-preview/server.mjs`）。新規依存なし、Node 標準機能のみ。

- `src/screens/reader/utils/readerDocument.ts`: `buildReaderDocument()` を抽出。WebView と preview が同じ関数で HTML を作り、styles/link 順・script 順・`initialReaderConfig` は切り出し前後でバイト一致（`WebViewReader` の `source.html` を capture して diff 0）。`serializeForScript` / `buildCustomJSScript` もここへ移動（`readerShell.ts` から再 export）。
- `scripts/reader-preview/server.mjs`: `node:http` のみ。
  - `/` コントロールページ、`/reader?session=&chapter=&progress=` が本番 HTML（`buildReaderDocument` + プレビュー用ブリッジ）。
  - `/assets/...` は `assets/reader/...` の実ファイル（本番 JS/CSS/fonts）。`/plugins/demo/custom.css|js` は空。
  - `/api/meta`, `/api/chapter/:id`, `POST/PUT /api/session`（タブごとの設定をサーバに保持し、リロード時も本番同様に HTML へ焼き込む）。
  - fixture の章 HTML は本番と同じ `prepareChapterHtml()`（CSS スコープ・絶対 font-size 除去・残った file: stylesheet link 除去）を通す。`sanitize-html` のタグ除去だけは通さない。
- `scripts/reader-preview/bridge.js`: 本番で WebView が注入する `window.ReactNativeWebView.postMessage` を `core.js` より前に定義し、preview ページへ転送。
- `scripts/reader-preview/preview.js`: アプリ側の模擬。設定変更は `reader.readerSettings.val = {...}` をページ内で eval（= `injectJavaScript`）。`save` はメモリ上の DB 相当（100 で clamp）、`next`/`prev` は `reader.setChapter(payload)`、`chapter-change`/`chapter-shown` で `setAdjacentChapters`、`continuous-next` は `continuousScroll.append/end`、`chapter-swap-failed` は再読込。Custom CSS/JS/テーマ/方向は本番同様にドキュメント再生成。統計バー（章・progress・保存値・seekbar%・page/totalPages・scroll 位置・フォント・origin/secure/storage）と postMessage ログ。
- `scripts/reader-preview/reader-shim.js`: `file:///android_asset/fonts/` → `/assets/fonts/` の `FontFace` ラッパ。
- `scripts/reader-preview/fixtures.mjs`: 5 章（短章 / 長章 90 段落 / 混在マークアップ+画像+リンク / EPUB 風 `<style>` 付き / 最終章）。
- `load-reader-document.mjs`: 本番 TS を Node に読み込む（`module.stripTypeScriptTypes` + data URL import、Node 22.13+。Node 26 は native import も可）。
- ドキュメント: `scripts/reader-preview/README.md`、`AGENTS.md` に追記。

## 5. NDK / SDK なしでの起動ログ

`android/` も `eas` も呼ばない。Android の環境変数を全部落として起動:

```
$ env -i PATH="$PATH" HOME="$HOME" PORT=5200 pnpm reader:preview
$ node scripts/reader-preview/server.mjs
LNReader reader preview: http://127.0.0.1:5200/
serving assets/reader at /assets (production reader JS/CSS)

$ curl -s -o /dev/null -w "%{http_code} %{size_download}B\n" http://127.0.0.1:5200/
200 4536B
$ curl -s -o /dev/null -w "%{http_code} %{size_download}B\n" "http://127.0.0.1:5200/reader?chapter=2&progress=50"
200 24912B
$ curl -s -o /dev/null -w "%{http_code} %{size_download}B\n" http://127.0.0.1:5200/assets/js/core.js
200 53368B
```

`package.json` への追加は `"reader:preview"` の 1 行のみ（新しい dependency なし）。

## 6. Firefox で確認できた挙動と、native で追加検証が必要な事項

### Firefox (headless) で確認したもの

- 本番 JS/CSS/font をそのまま読み込み、`window.reader` / `pageReader` / `continuousScroll` が初期化される（script src 順 11、link 順 5）。
- Scroll: 章頭 0% / 25% / 最下端 100%、`scrollend` 保存値と表示一致、progress 50/100 からの復元、seekbar ドラッグで最下端、スクロール中の % が 40 サンプルすべて単調増加（0→97%）。
- Paged: `totalPages`（内容ベース計測）・ページ移動・前後章への切替（`setChapter`、ドキュメントは再読込されない）、最終ページからの `next`、`prev`。
- モード切替（Scroll↔Paged）、文字サイズ 16→30、フォント Lora / Noto Sans（`document.fonts` に loaded）、padding / line height 等の CSS 変数反映。
- 章 CSS のスコープ（EPUB fixture）と、EPUB の文字サイズ・フォント設定の反映。
- Infinite scroll: `continuous-next` → `continuousScroll.append` → `chapter-change` → 通過章に 100 保存 → `trim`（`chapters-dropped`）。
- Custom CSS / Custom JS が文書再生成で効く。章末ボタン `Next: Chapter 2` → `setChapter`、中央タップで `hide` postMessage。

### プレビューでは検証できない / native で追加検証が必要なもの

- **Android WebView の origin**: プレビューは `http://127.0.0.1` の secure context。`https://lnreader.local/` の baseUrl が実際に origin を作り、`localStorage` / cookies / IndexedDB / `navigator.clipboard` が使えるか、相対 URL と `#fn` アンカー、`Origin` ヘッダが期待通りかは実機確認。
- **`file://` / `android_asset`**: 本番は `file:///android_asset`（release）または `http://localhost:8081/assets`（dev）、iOS は `inlineReaderAssets()` で CSS/JS/画像を data URI にインライン化。プレビューは `/assets` なので、iOS インライン化、`allowFileAccess`、`file://` 画像、plugin の `imageRequestInit` ヘッダは未検証。
- **Chromium の multi-column**: 内容ベースの `totalPages` 計測（Range.getClientRects）は Firefox でのみ実測。WebView で `pageReader.totalPages.val` と実カラム数、最終ページの表示を突き合わせる必要がある（#1816）。
- **`scrollend` と保存**: 実機 Chromium のネイティブ scrollend と polyfill（100ms デバウンス）の両経路、`visibilitychange` / `pagehide` が WebView の破棄・バックグラウンド化で発火するか、`autoSaveInterval` の間欠保存が timer 抑制下でどうなるか。
- **WebView の他の契約**: `onShouldStartLoadWithRequest` のリンク処理・`lnreader://refresh-chapter`、`onOpenWindow`、`save-image`（`file://` のパス検証）、`onRenderProcessGone` 後の reload、`hidden` 時の chrome 切替。
- **ネイティブモジュール**: TTS（`nitro-tts`）・音量ボタン・バッテリー・`StatusBar.currentHeight`・safe-area。プレビューは battery=1, statusBar=0 固定。
- **既存 DB progress**: 旧値は下端比率のまま残るため、更新後の初回オープンで一度だけ位置がずれうる（移行しない決定）。

## 7. 今後の作業（残り）

1. **#1816 実機測定**: WebView で `pageReader.totalPages.val`, `el.scrollWidth`, `el.clientWidth`, `columnWidth/Gap`, 最終ページの内容表示を採取し、内容ベース計測が Chromium でも一致することを確認。
2. **#1999 実機確認**: downloaded / local 章で `location.origin` が `https://lnreader.local/` になり、`localStorage` が例外を投げず、相対 URL の画像と `#anchor` リンクが従来どおり動くこと。
3. **#2025 見え方の確認**: 既に import 済みの EPUB（外部 stylesheet link が残るもの）は link が除去されるため、その書式は失われる。新規 import はインライン化＋スコープされる。必要なら既存 local 章の再処理（再 import 案内）を検討。
4. **#2025 の残課題**: 章 CSS の `font-family` / `line-height` / `color` は `p` 等の要素セレクタでは残す（root セレクタのみ除去）。EPUB が `p { font-size: 13px }` のような絶対サイズを子要素に書いていた場合は落とす仕様なので、意図的に大きい見出し（`font-size: 24px`）も落ちる点は仕様として確認する。
5. **保存タイミングの追加検証**: 画面消灯・アプリ終了時の `visibilitychange` / `pagehide` 発火と、WebView 破棄直前の保存が間に合うか（必要なら app 側 unmount での inject）。
6. **既読閾値**: 100% 到達でのみ既読に変更済み。infinite scroll の通過章・TTS 完了は従来どおり 100 を送る。

## 付録: このブランチのコミット（すべて upstream master `58804549` 上）

- `refactor(reader): build the reader document in one pure function`
- `feat(reader): preview the reader WebView content without an Android build`
- `fix(reader): normalise reading progress across saving, restore and paged mode`
- `fix(reader): keep EPUB chapter CSS inside the chapter`
- `fix(reader): give downloaded and local chapters a local WebView origin`
- `fix(reader): count paged columns from the laid out content`
- `fix(reader): keep the reading position saved while scrolling`
- `fix(reader): show the chapter name as text in the reader document`
- `fix(reader): mark a chapter read only at the end of its scroll range`
- `docs: record the reader audit report`（本ファイル）とプレビュー README

upstream PR 用ブランチ（`origin` に push 済み。すべて upstream master `58804549` 上の cherry-pick）:

- `reader-document-builder` — HTML 生成関数の抽出（単独）
- `reader-epub-css-scope` — #2025（単独）
- `reader-local-origin` — #1999（単独）
- `reader-chapter-name-escaping` — 章名エスケープ（単独）
- `reader-progress-calibration` — #1451/#884/#930 の進捗正規化（単独）
- `reader-paged-columns` — 進捗正規化 + #1816 のカラム計測
- `reader-progress-save` — 進捗正規化 + #1816 + 保存タイミング
- `reader-read-threshold` — 進捗正規化 + 既読閾値 100
- `reader-preview` — HTML 生成抽出 + プレビュー + #2025 の CSS スコープ（fixture の前処理に必要）+ 監査レポート
- `reader-audit-report` — 本レポート

確認事項と上流 PR のドラフト（カバーレター）は `akku1139/lnreader` の issue #1 / #2 に置いてある。
