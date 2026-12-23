# Reader preview

`pnpm reader:preview` serves the **production reader document** to a desktop
browser, so the reader's WebView content can be exercised without building the
Android app (no NDK, SDK, Gradle, Expo or emulator).

```bash
pnpm reader:preview            # http://127.0.0.1:5173/
pnpm reader:preview --port 6000
PORT=6000 HOST=0.0.0.0 pnpm reader:preview
```

Node >= 22.13 (the `engines` floor) is the only requirement: the server uses
Node's standard library and reads the app's own TypeScript directly. No new
dependency is installed.

## What is production and what is simulated

| Piece                                            | Where it comes from                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The reader document                              | `buildReaderDocument()` in `src/screens/reader/utils/readerDocument.ts` — the same function `WebViewReader.tsx` uses, so markup, stylesheet order and script order are the app's.                                                                                                                     |
| Reader JS/CSS/fonts                              | `assets/reader/{js,css,fonts}` served at `/assets/...`, unmodified.                                                                                                                                                                                                                                   |
| Reader settings, custom CSS/JS, document reloads | The preview page builds a session from its controls and the server bakes the settings into the document exactly like the app does (`readerSettings`, `chapterGeneralSettings`, `ln-custom-css`, `ln-custom-js`).                                                                                      |
| Changes after load                               | `preview.js` evaluates `reader.readerSettings.val = {...}` / `reader.generalSettings.val = {...}` in the page — what the app's `injectJavaScript` does.                                                                                                                                               |
| `window.ReactNativeWebView`                      | `bridge.js` defines it before `core.js` runs and forwards `postMessage` JSON to the preview page, which keeps an in-memory progress store (the app's database) and answers `next`/`prev`/`continuous-next` the way the app does.                                                                      |
| Chapter swaps                                    | `reader.setChapter(payload)`, `reader.setAdjacentChapters({...})`, `continuousScroll.append({...})` — same calls and payload shape as the app.                                                                                                                                                        |
| Bundled fonts                                    | `reader-shim.js` rewrites `file:///android_asset/fonts/` to `/assets/fonts/` so the runtime `FontFace` loading in `core.js` also works here.                                                                                                                                                          |
| Chapter markup                                   | Fixtures are chapter HTML as the app receives it; the server then runs the same `prepareChapterHtml()` the app runs after `sanitize-html` (chapter CSS scoped to the chapter, absolute font sizes dropped, leftover local stylesheet links stripped). `sanitize-html`'s own tag filtering is not run. |

Everything the app does that is **not** reproduced: the Android WebView itself.
In particular a preview cannot validate

- the document origin of a WebView page loaded from inline HTML
  (`loadDataWithBaseURL`) — the preview page is `http://127.0.0.1:5173`, a
  secure context, and the app now gives downloaded and local chapters the
  `https://lnreader.local/` origin (issue #1999); whether the WebView really
  honours it for storage, cookies and CORS needs a device;
- `file://` access, `allowFileAccess`, `originWhitelist`, `baseUrl`, custom
  request headers on images, WebView `onMessage` serialisation;
- Chromium (Android WebView) layout: multi-column `scrollWidth` in paged mode is
  engine-specific;
- native modules (TTS, volume buttons, battery, status bar height, back
  button), Android insets/fonts, and the app's own screens.

The preview page shows the document origin, secure-context flag and
`localStorage` state it measured inside the reader, so the difference is
visible instead of assumed.

## What is in the preview page

- Chapter select and "Open at progress (%)" — reopening a chapter with a saved
  progress value, like the app does from the database.
- Scroll / Paged (`pageReader`), no animation, infinite scrolling, vertical
  seekbar, swipe gestures, tap to scroll.
- Text size, line height, padding, alignment, font family, reader theme,
  reading direction.
- Custom CSS and custom JS (they reload the document, as they do in the app).
- A stats strip: current chapter, in-page `chapter.progress`, saved progress,
  seekbar percentage, page/totalPages, scroll position, computed font.
- A log of every `ReactNativeWebView.postMessage` message, and every script the
  preview pushed into the page.

## Fixtures

`fixtures.mjs` holds the novel, the English strings, the settings defaults, the
theme and five chapters:

1. short chapter (a few screens),
2. long chapter (90 paragraphs — several screens, many paged columns),
3. mixed markup (headings, blockquote, list, inline data-URL image, links),
4. EPUB-like chapter with its own `<style>` block — what a local EPUB chapter
   carries, to check that chapter CSS stays inside the chapter and the text-size
   setting still applies (issue #2025),
5. last chapter.

Add a chapter to that array and it appears in the chapter select; `chapters[i]`
order is the reading order infinite scroll and next/prev use.
