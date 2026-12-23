# Reader 調査レポート — 2026-12-24

対象: `lnreader/lnreader` master `58804549` (2026-12-23; 調査開始時は `bbddf06a`) と最新 stable release `v2.1.5` (`90e0bd99`, 2026-12-06)。
`main` ブランチは 2.0 書き換え前の 2024-07-13 (`da16d027`) なので、"stable" は最新の release tag を指す。
調査中に upstream master が 4 commit 進んだが、いずれも reader (`assets/reader`, `src/screens/reader`) には触れていないため、以下の実測はそのまま当てはまる。

検証環境: Node v26.13.1 / pnpm 11.20.0 / Firefox Developer Edition (headless, Marionette 直叩き) / jsdom 20.0.3。
判定は Issue の Close 状態ではなく、現行コードの読み出しと実際のテスト・実測にもとづく。

## 0. master と v2.1.5 の差

- `assets/reader/js/index.js` は v2.1.5 と master で同一。
- `assets/reader/js/core.js` の差分は TTS テキスト正規化、ページめくりアニメーション、スワイプ閾値、Custom JS の引数だけで、進捗・seekbar・復元の計算は同一。
- したがって以下で測った進捗まわりは master と v2.1.5 の両方に当てはまる。
- v2.1.5 以降の reader 関連 commit: `909a6fc2`(iOS)、`2365f28c`, `c2f78b4c`, `da8f6c73`, `31980740`, `fff872f9`, `5a6e6272`, `80246ab1`, `23b63348`, `79f6f567`, `669160a4`, `0a3b6a88`。

## 1. 最新 upstream の不具合一覧と修正状態

| Issue                                             | upstream の状態                                    | 現行コード + 実測での判定                                                                                                                                                                                                                                                                                                                                                                                                                                   | 確度                                                 |
| ------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| #1451 Progress bar not calibrated                 | closed 2026-11-28 (コメントで `0327d445` = v2.1.5) | 一部修正済み。ドラッグで 100% にすると最下端へ届くのは `0327d445` の効果（実測: 100% → `scrollTop = 9400 = maxScroll`）。しかし「校正」＝章頭で 0% にならないこと、display/保存/復元が別の分母を使うことは未修正だった → 本ブランチで修正。                                                                                                                                                                                                                 | 高                                                   |
| #1535 Open chapters exactly where you left off    | closed 2026-11-28                                  | 修正済み。Library の Continue Reading は `History`（`ChapterInfo` を継承）を渡すが、reader は `useChapter.getChapter()` が DB 行を読み直し、既存テスト "uses database progress as the source of truth on initial open" がそれを固定。プレビュー実測でも progress=50/100 でその位置に復元した。                                                                                                                                                              | 高                                                   |
| #884 Logic flaw in the chapter progress bar       | closed 2024-06-11 ("Fixed in beta")                | 旧 VanJS 実装の症状（50% 指定で 65% 表示、クリックで飛ばない）は 2.0 書き換えで消えた。ただし同族の「下端比率・分母不一致」は残っていた（下記 A）→ 本ブランチで解消。文字サイズ変更後に復元位置がずれるのは % 表現の性質として残る。                                                                                                                                                                                                                        | 高                                                   |
| #930 Resume from history isn't resuming correctly | closed 2024-08-10                                  | 復元自体は動くが、本ブランチ前は 100% 復元が最下端より 176px 手前（seekbar 97%）だった → 本ブランチで厳密化（100% → `maxScroll`）。                                                                                                                                                                                                                                                                                                                         | 高                                                   |
| #1816 Paged reading skips last page               | open (2026-04-14, 2.0.3 で報告)                    | Firefox 実測では再現せず、`totalPages` は実カラム数と一致（14/14, 4/4, 45/45, 3/3）、最終ページに残りの段落も表示された。ただし `totalPages = floor((scrollWidth + 2*padding)/clientWidth + 0.001)` は multi-column の `scrollWidth` の意味論に依存し、エンジン差がありうる。WebView は Chromium なので実機測定が必要。関連 PR #1914 は未マージで、前提の `currentPage <= totalPages` は現行の `useChapter`（source page 境界に名前を流用）には存在しない。 | 低（未検証）                                         |
| #1999 Reader WebView has no origin                | open (2026-08-20)                                  | 未修正。`buildShellKey()` は `baseUrl: isDownloaded ? undefined : plugin?.site`。downloaded 章と local EPUB（`isDownloaded: true`, plugin なし）は baseUrl なし → `loadDataWithBaseURL(null, ...)` で opaque origin。既存テスト `WebViewReader.test.tsx` が「downloaded は baseUrl undefined」を固定。PR #2012 は closed 未マージ。                                                                                                                         | 高                                                   |
| #2025 Local imported ones reader broken           | open (2026-08-30)                                  | 原因を再現: EPUB 章 XHTML の `<style>` が `sanitizeChapterText` を通過して `#LNReader-chapter` の innerHTML に入り、document 全体へ適用される。`body{font-size:13px}` が `body { font-size: var(--readerSettings-textSize) }` を上書きし、文字サイズ 16→30 でも 13px のまま（Firefox 実測）。                                                                                                                                                               | 高（機構）/ 中（報告者の EPUB と同一原因かは未確認） |

補足:

- #1451 の修正 commit `0327d445` は v2.1.5 と master の両方に含まれる (`git merge-base --is-ancestor`)。
- #1816 のクローズ候補 PR #1914 は 2026-07-27、paged layout の書き換え `6548e9a6` は 2026-07-26。PR の対象行は現行コードに無い。

## 2. 追加で見つけた問題と再現手順

「本ブランチで修正」は本調査ブランチの commit を指す。修正前後の実測値は Firefox 1200x900（iframe 内 viewport 1046x450）、fixture chapter 2（長章）での値。

### A. 進捗の定義が下端比率で、章頭が 0% にならない（#1451/#884/#930 の共通根因）— 本ブランチで修正

- 再現: `pnpm reader:preview` → Chapter 2 を progress 0 で開く。
  - 修正前: seekbar `7%`（`450 / 5744`）、`scrollY=0`。
  - 修正後: `0%`。
- 原因: `core.js` の `document.onscrollend` が `(scrollY + layoutHeight - chapterTop) / chapterHeight`、`index.js` の `onScrollRatio` が `(scrollY + layoutHeight - chapterTop) / (seekbarEnd() - chapterTop)`。どちらも「viewport 下端」比率で、viewport 分のオフセットが常に乗る。
- さらに、最後の章では `seekbarEnd()` が `scrollHeight`（body padding と章末コントロールを含む）を返すため、**保存/復元は `chapterHeight`、表示は `scrollHeight`** という別の分母を使っていた:
  - 修正前、25% スクロール: seekbar `30%` / 保存 `31`。
  - 修正前、最下端: seekbar `100%` / 保存 `103`（>100、アプリ側で clamp）。
  - 修正前、progress 50 で再オープン: `scrollY=2422`（下端基準の逆算）/ seekbar `48%`。
  - 修正前、progress 100 で再オープン: `scrollY=5294`（`maxScroll=5470` より 176px 手前）/ seekbar `97%`。
- テスト: `src/screens/reader/utils/__tests__/readerCore.test.ts` の `reader seekbar` に「章頭 0% / 50% / 100%」「保存値と表示が一致」を追加（jsdom）。paged の保存が両方向になったこともテスト。
- 修正後実測: 0%→0、25% スクロール→seekbar 25 / 保存 25、最下端→100 / 100、progress 50→`scrollY 2735`(=50%) / 50%、progress 100→`scrollY 5470`(=maxScroll) / 100%。

### B. Paged モードで戻るページが保存されない — 本ブランチで修正

- 再現: Chapter 2 を Paged で開き、page 1 → 2 → 1 と移動。
  - 修正前: 保存は `14, 21` のまま（`newProgress > reader.chapter.progress` の条件で戻る移動を無視）。
  - 修正後: `8, 15, 8`（page/(totalPages-1)）。
- 原因: `core.js` `pageReader.movePage` の `if (save && newProgress > reader.chapter.progress)`。scroll モードは `onscrollend` で常に現在位置を保存するので、モード間で意味が食い違っていた。

### C. Paged → Scroll の往復で分母違いのドリフト — 本ブランチで修正（ページ量子化分のみ残る）

- 再現: 50% スクロール → Paged に切替 → Scroll に戻す。
  - 修正前: `2735 → 2832`（+97px、分母違い由来）。
  - 修正後: `2735 → 2945`（14 ページの最近傍ページへ丸めた分。最大 ±半ページ ≈ ±210px は離散ページの限界）。
- 原因: 切替時の比率計算が scroll 側と paged 側でそれぞれ `chapterHeight` / `totalPages` 基準の別式だった（`Math.min(0.99, ...)` などのハックもあった）。

### D. 章を切り替えた直後に新章の位置が保存される — 本ブランチで副作用として解消

- 再現: 修正前、Chapter 1 → 「Next: Chapter 2」で切替えると、切替直後に `{"type":"save","chapterId":2,"data":7}` が飛ぶ（`calculatePages()` → `scrollTo` → `scroll` → `scrollend` → 保存）。修正後は `data: 0`。
- 章頭が 0% になったので害はなくなったが、保存イベント自体は切替直後に出る（アプリは `progress 0` を DB に書く）。

### E. E-ink/短い章は「開いただけ」で高進捗になりうる（本ブランチ後は 0%）

- 修正前は章高が viewport の 1.03 倍未満だと章頭比率が 97% を超え、`useChapter.saveProgress` の `percentage >= 97` で既読になりえた。修正後は章頭 0%。
- 逆に、viewport に収まる章（スクロール範囲なし）は `readerProgress.get()` が 100% を返す（章全体が見えているため）。保存イベントが発生しない限り既読にはならない。

### F. `autoSaveInterval` が使われていない（未修正・設計判断待ち）

- `initialReaderConfig.autoSaveInterval`（2222）は `core.js` で `this.autoSaveInterval` に代入されるだけで、参照箇所が無い。進捗保存は (1) `document.onscrollend`、(2) page 送り、(3) infinite scroll の `activate`、(4) TTS（アプリ側）のみ。
- WebView が破棄される / バックグラウンド化した瞬間にスクロール中だと、最後の `scrollend`（ネイティブまたは polyfill の 100ms デバウンス）が来る前に位置が失われうる。unmount / `visibilitychange` での保存は無い。Android 実機で確認が必要。

### G. 章タイトルが HTML エスケープされずに挿入される（未修正・低）

- `buildReaderDocument()` は `<div class="transition-chapter" ...>${chapterName}</div>` を素のまま埋める。`Chapter <1>` のような名前は `<1>` がタグとして解釈され表示から消える（`buildReaderDocument` の出力で確認済み）。`</div>` を含む名前は DOM 構造を壊す。
- プラグイン/local ファイル名由来なので悪意は前提にしなくてよいが、表示崩れの原因になる。

## 3. 各問題のソースコード上の原因とテスト結果

| 項目  | 原因箇所                                                                                                                                                                                                   | テスト結果                                                                                                                               |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A     | `assets/reader/js/core.js` `document.onscrollend` / `pageReader` 群、`index.js` の `seekbarEnd`/`onScrollRatio`/`Scrollbar`/`Footer`                                                                       | 修正前: jsdom/Firefox で 0% にならず、100% 復元が 97% 表示。修正後: `readerCore.test.ts` 17 tests pass（うち新規 3）、Firefox 実測が一致 |
| B     | `core.js` `pageReader.movePage` の増加条件                                                                                                                                                                 | 新規 jsdom test `saves the page it moved to, in either direction` pass、Firefox 8→15→8                                                   |
| C     | `core.js` `pageReader.repaginate` / モード切替 derive、`calculatePages`                                                                                                                                    | jsdom `paginates the new chapter at its saved page in page reader mode`（page 2/5）pass、Firefox 実測                                    |
| D     | `core.js` `calculatePages()` の `scrollTo` → `scrollend`                                                                                                                                                   | Firefox の postMessage ログで確認                                                                                                        |
| F     | `core.js` `reader.autoSaveInterval` 未使用                                                                                                                                                                 | コード確認のみ（`grep`）                                                                                                                 |
| G     | `src/screens/reader/utils/readerDocument.ts`                                                                                                                                                               | `buildReaderDocument` 出力で確認                                                                                                         |
| #1999 | `src/screens/reader/utils/readerShell.ts` `buildShellKey` の `baseUrl: isDownloaded ? undefined : plugin?.site`                                                                                            | `WebViewReader.test.tsx` `reloads the page when the downloaded state changes` が `baseUrl undefined` を固定（= 未修正の証拠）            |
| #2025 | `src/screens/reader/utils/sanitizeChapterText.ts` は `style` を allowedTags に含む / `core.js` が innerHTML で章を入れる / `index.css` `body { font-size: var(--readerSettings-textSize) }` が上書きされる | プレビュー fixture chapter 4 で Firefox 実測（16→30 にしても 13px のまま）                                                               |
| #1816 | `core.js` `pageReader.repaginate` の `totalPages` 計算                                                                                                                                                     | Firefox 実測で一致（再現せず）。Chromium 実機での確認が必要                                                                              |

全体テスト: `pnpm test` → 166 suites / 1649 tests pass（このブランチ）。`pnpm run check` (format/lint/type-check) pass。

## 4. ローカルプレビューの実装内容

`pnpm reader:preview`（= `node scripts/reader-preview/server.mjs`）。新規依存なし、Node 標準機能のみ。

- `src/screens/reader/utils/readerDocument.ts`（commit 1）: `buildReaderDocument()` を抽出。WebView と preview が同じ関数で HTML を作る。styles/link 順・script 順・`initialReaderConfig` は変更前とバイト一致（切り出し前後で `WebViewReader` の `source.html` を capture して `diff` 0）。`serializeForScript` / `buildCustomJSScript` もここへ移動（`readerShell.ts` から再 export）。
- `scripts/reader-preview/server.mjs`: `node:http` のみ。
  - `/` コントロールページ、`/reader?session=&chapter=&progress=` が本番 HTML（`buildReaderDocument` + プレビュー用ブリッジ）。
  - `/assets/...` は `assets/reader/...` の実ファイル（本番 JS/CSS/fonts）。`/plugins/demo/custom.css|js` は空。
  - `/api/meta`, `/api/chapter/:id`, `POST/PUT /api/session`（タブごとの設定をサーバに保持し、リロード時も本番同様に HTML へ焼き込む）。
- `scripts/reader-preview/bridge.js`: 本番で WebView が注入する `window.ReactNativeWebView.postMessage` を `core.js` より前に定義し、`postMessage` を preview ページへ転送。
- `scripts/reader-preview/preview.js`: アプリ側の模擬。
  - 設定変更は `reader.readerSettings.val = {...}` / `reader.generalSettings.val = {...}` をページ内で eval（= `injectJavaScript`）。
  - `save` はメモリ上の DB 相当（100 で clamp）、`next`/`prev` は `reader.setChapter(payload)`、`chapter-shown`/`chapter-change` で `setAdjacentChapters`、`continuous-next` は `continuousScroll.append/end`、`chapter-swap-failed` はドキュメント再読込。
  - Custom CSS / Custom JS / テーマ / 方向は本番同様にドキュメント再生成。
  - 統計バー（章・ページ内 progress・保存値・seekbar%・page/totalPages・scroll 位置・計算済みフォント・origin/secure/storage）と postMessage ログ。
- `scripts/reader-preview/reader-shim.js`: `file:///android_asset/fonts/` を `/assets/fonts/` に差し替える `FontFace` ラッパ（ランタイムのフォント切替をプレビューでも動かすため）。フォントの読み込み経路自体は本番と同じ。
- `scripts/reader-preview/fixtures.mjs`: 5 章（短章/長章 90 段落/混在マークアップ+画像+リンク/EPUB 風 `<style>` 付き/最終章）。母数は /api/meta の `defaults` として本番初期値をそのまま。
- `load-reader-document.mjs`: 本番 TS を Node に読み込む（`module.stripTypeScriptTypes` + data URL import、Node 22.13+ 動作。Node 26 は native も可）。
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
- Scroll: 章頭 0% / 25% / 最下端 100%、`scrollend` 保存値と表示一致、progress 50/100 からの復元、seekbar ドラッグで最下端。
- Paged: `totalPages`・ページ移動・前後章への切替（`setChapter`、ドキュメントは再読込されない）、最終ページからの `next`、`prev`。
- モード切替（Scroll↔Paged）、文字サイズ 16→30、フォント Lora / Noto Sans（`document.fonts` に loaded が入る）、padding/line height 等の CSS 変数反映。
- Infinite scroll: `continuous-next` → `continuousScroll.append` → `chapter-change` → 通過章に 100 保存 → `trim`（`chapters-dropped`）。
- Custom CSS（`#ln-custom-css`）と Custom JS（`ln-custom-js`）が文書再生成で効く。
- 章末ボタン `Next: Chapter 2` → `next` postMessage → `setChapter`、中央タップで `hide` postMessage。
- NPR: EPUB `<style>` が document 全体に効く（#2025 再現）。

### プレビューでは検証できない / native で追加検証が必要なもの

- **Android WebView の origin**: プレビューは `http://127.0.0.1` の secure context なので `localStorage` が使える。downloaded / local 章の opaque origin（#1999）、`baseUrl` 変更時の Origin ヘッダ・CORS・相対 URL 解決、`navigator.clipboard` は実機でのみ確認できる。
- **`file://` / `android_asset`**: 本番は `file:///android_asset`（release）または `http://localhost:8081/assets`（dev）、iOS は `inlineReaderAssets()` で CSS/JS/画像を data URI にインライン化。プレビューは `/assets` なので、iOS インライン化と `allowFileAccess`、`file://` 画像、plugin の `imageRequestInit` ヘッダは未検証。
- **Chromium の multi-column**: `scrollWidth` / `column-width` の算出はエンジン依存。`totalPages` の妥当性（#1816）は WebView で `pageReader.totalPages.val` と実カラム数を突き合わせる必要がある。
- **`scrollend`**: 実機 Chromium でネイティブ対応なら `document.onscrollend`、未対応なら `polyfill-onscrollend.js` の 100ms デバウンス経路。プレビュー Firefox はネイティブ。両経路の差（保存タイミング）は実機確認。
- **バックグラウンド / 画面消灯**: WebView の timer 抑制で `scrollend`（polyfill 経路）が来ない場合の保存落ち（F）、`autoSaveInterval` が未使用であること。
- **WebView の他の契約**: `onShouldStartLoadWithRequest` によるリンク処理・`lnreader://refresh-chapter`、`onOpenWindow`、`save-image`（`file://` のパス検証）、`onRenderProcessGone` 後の reload、`hidden` 時の chrome 切替。
- **ネイティブモジュール**: TTS（`nitro-tts`）・音量ボタン・バッテリー・`StatusBar.currentHeight`・safe-area。プレビューは battery=1, statusBar=0 固定。
- **ステータスバー高さ / フォント**: プレビューは `@font-face` の URL を `/assets/fonts/` に差し替えている（Android は `file:///android_asset/fonts/`）。

## 7. 今後の最小修正計画

### 承認待ち（`akku1139/lnreader` は Issues が無効なのでここに記録）

1. **#2025 EPUB の `<style>` の扱い**（下の 1）: 取り込み時にセレクタをスコープ化 / `<style>` を落とす / 設定を `!important` で優先、のどれにするか。EPUB の見た目が変わるため判断が必要。
2. **#1999 downloaded/local 章の origin**（下の 2）: `baseUrl` に local origin フォールバックを入れるか（相対 URL 解決と既存テスト 2 件が変わる）。
3. **保存タイミング**（下の 4）: `autoSaveInterval` を使うか、page 側 `visibilitychange`/`pagehide` で保存するか。
4. **既読閾値**（下の 6）: 97% のままか 100% にするか。
5. 記録: 進捗の新定義（章頭 0% / 末尾 100%）を適用済み。既存 DB 値は移行しない方針で決定済み（下の 7）。

6. **#2025（EPUB の CSS がリーダー設定を上書き）— 要判断**
   - 案 1: local EPUB 取り込み時に `<style>` と `<link rel=stylesheet>` の `html`/`body` セレクタを `#LNReader-chapter` スコープへ書き換える（`EpubParser`/`sanitizeChapterText` のどちらか）。
   - 案 2: `#LNReader-chapter` 内の `<style>` を `sanitizeChapterText` で落とす（EPUB の意図的書式は消える）。
   - 案 3: `body { font-size: var(--readerSettings-textSize) }` を `!important` 的に優先（他の EPUB 書式との衝突が残る）。
   - いずれも local EPUB の見た目が変わるため承認が必要。
7. **#1999（downloaded/local 章の origin）— 要判断**
   - `buildShellKey` の `baseUrl` に、downloaded / local 章用の固定 local origin フォールバックを入れる（例 `https://lnreader.local/`）。既存テスト 2 件の更新と、相対 `src` の画像解決・`delayed` 画像経路の実機確認が必要。
8. **#1816 — 実機測定が先**
   - WebView で `el.scrollWidth`, `el.clientWidth`, `getComputedStyle(el).columnWidth/Gap`, `pageReader.totalPages.val`, 最終ページの表示を採取。`scrollWidth` が最終カラムの内容幅しか返さないエンジンなら、`totalPages` を `Math.round` ではなく実カラム境界から算出する（`(maxDescendantRight - paddingLeft) / pitch` の ceil）。
9. **保存タイミング（F）— 要判断**
   - `autoSaveInterval` を使うか、ページ側で `visibilitychange`/`pagehide` の保存を追加するか。app 側の `saveProgress` に届く経路を増やすので副作用（既読判定）を確認。
10. **章タイトルのエスケープ（G）**
    - `buildReaderDocument` の `chapterName` を HTML エスケープ（`& < > "`）。`buildAdjacentChapterScript` は `JSON.stringify` 済みなので影響なし。テスト追加容易。
11. **既読判定の閾値**
    - 現行 `percentage >= 97`。正規化後は「最後の 3% を残して既読」になる。100% 到達で既読にするかはプロダクト判断。
12. **既存 DB progress の扱い（決定済み: 移行しない）**
    - 旧値は「下端比率」で、新定義の同数値は別位置。章高/viewport を保存していないため厳密な移行は不可能。デフォルトは「一度だけ位置がずれる」を許容（README/PR 説明に明記）。必要なら将来 `progressFormatVersion` を章に持つ。

## 付録: このブランチのコミット

- `refactor(reader): build the reader document in one pure function`
- `feat(reader): preview the reader WebView content without an Android build`
- `fix(reader): normalise reading progress across saving, restore and paged mode`
- `docs: reader audit report`（本ファイル）
