import type { ChapterInfo, NovelInfo } from '@database/types';
import type {
  ChapterGeneralSettings,
  ChapterReaderSettings,
} from '@hooks/persisted/useSettings';

/**
 * The reader page the app hands to the WebView, as plain data and strings.
 *
 * The app's WebView and the local preview (`pnpm reader:preview`) both build
 * their document here, so the preview runs the production markup, stylesheet
 * order and script order instead of a copy that would drift. Nothing in this
 * module may import app code at runtime: the preview loads it with Node alone.
 */

/** The subset of the app theme the reader stylesheet consumes. */
export type ReaderThemeColors = {
  primary: string;
  onPrimary: string;
  secondary: string;
  tertiary: string;
  onTertiary: string;
  onSecondary: string;
  surface: string;
  /** `surface` at the opacity the reader paints its controls with. */
  surface0_9: string;
  onSurface: string;
  surfaceVariant: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;
  /** The app's theme leaves this optional. */
  rippleColor?: string;
};

/** Strings the page shows without asking the app first. */
export type ReaderChapterStrings = {
  finished: string;
  noNextChapter: string;
  loadingNextChapter: string;
  nextChapterLoadFailed: string;
  retry: string;
  removeText: string;
  replaceText: string;
  saveImage: string;
  close: string;
};

/** Where Android's WebView serves the reader's own assets from. */
export const ANDROID_ASSET_URI_PREFIX = 'file:///android_asset';
export const ANDROID_FONT_URI_PREFIX = `${ANDROID_ASSET_URI_PREFIX}/fonts`;

/** Progress saves are reported by the page, not polled. */
const AUTO_SAVE_INTERVAL = 2222;

export type ReaderDocumentInput = {
  /** `js/`, `css/` and `fonts/` live directly under this, without a trailing slash. */
  assetsUriPrefix: string;
  /** Where `<fontFamily>.ttf` is loaded from, without a trailing slash. */
  fontsUriPrefix?: string;
  /** The plugin's storage directory, which holds its `custom.css`/`custom.js`. */
  pluginDir: string;
  readerDir: 'ltr' | 'rtl';
  statusBarHeight: number;
  theme: ReaderThemeColors;
  readerSettings: ChapterReaderSettings;
  generalSettings: ChapterGeneralSettings;
  novel: NovelInfo;
  chapter: ChapterInfo;
  chapterName: string;
  chapterHtml: string;
  strings: ReaderChapterStrings;
  nextChapterScreenVisible: boolean;
  batteryLevel: number;
  /** Whether the page logs to the app instead of the (unavailable) console. */
  debug: boolean;
  customCSS: string;
  customJS: string;
  /**
   * Extra script the preview harness needs before the reader's own scripts,
   * to stand in for the `window.ReactNativeWebView` bridge the WebView injects.
   * The app leaves it empty.
   */
  bridgeScript?: string;
};

/**
 * JSON that is also safe inside an inline `<script>`: a `</script>` in a
 * chapter name or body would otherwise end the script element early.
 */
export const serializeForScript = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c');

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Chapter names come from plugins and file names, so they are text, not markup. */
export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, character => HTML_ENTITIES[character] ?? character);

export const buildCustomJSScript = (customJS: string) =>
  customJS
    ? `<script id="ln-custom-js">
      function fn(lnTarget = document.querySelector('#LNReader-chapter'), lnChapter = window.reader.chapter) {
        let chapterName = lnChapter.name;
        let html = lnTarget.innerHTML;
        ${customJS}
        lnTarget.innerHTML = html;
      }
      window.lnApplyCustomJS = fn;
      document.addEventListener('DOMContentLoaded', () => fn());
      </script>`
    : '';

export const buildReaderDocument = ({
  assetsUriPrefix,
  fontsUriPrefix = ANDROID_FONT_URI_PREFIX,
  pluginDir,
  readerDir,
  statusBarHeight,
  theme,
  readerSettings,
  generalSettings,
  novel,
  chapter,
  chapterName,
  chapterHtml,
  strings,
  nextChapterScreenVisible,
  batteryLevel,
  debug,
  customCSS,
  customJS,
  bridgeScript = '',
}: ReaderDocumentInput) => `
        <!DOCTYPE html>
          <html dir="${readerDir}" class="${
            generalSettings.pageReaderDisableAnimation ? 'no-animation' : ''
          }">
            <head>
              <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">${
                bridgeScript ? `\n              ${bridgeScript}` : ''
              }
              <link rel="stylesheet" href="${assetsUriPrefix}/css/index.css">
              <link rel="stylesheet" href="${assetsUriPrefix}/css/pageReader.css">
              <link rel="stylesheet" href="${assetsUriPrefix}/css/toolWrapper.css">
              <link rel="stylesheet" href="${assetsUriPrefix}/css/tts.css">
              <style>
              :root {
                --StatusBar-currentHeight: ${statusBarHeight}px;
                --readerSettings-theme: ${readerSettings.theme};
                --readerSettings-padding: ${readerSettings.padding}px;
                --readerSettings-textSize: ${readerSettings.textSize}px;
                --readerSettings-textColor: ${readerSettings.textColor};
                --readerSettings-textAlign: ${readerSettings.textAlign};
                --readerSettings-lineHeight: ${readerSettings.lineHeight};
                --readerSettings-fontFamily: ${readerSettings.fontFamily};
                --theme-primary: ${theme.primary};
                --theme-onPrimary: ${theme.onPrimary};
                --theme-secondary: ${theme.secondary};
                --theme-tertiary: ${theme.tertiary};
                --theme-onTertiary: ${theme.onTertiary};
                --theme-onSecondary: ${theme.onSecondary};
                --theme-surface: ${theme.surface};
                --theme-surface-0-9: ${theme.surface0_9};
                --theme-onSurface: ${theme.onSurface};
                --theme-surfaceVariant: ${theme.surfaceVariant};
                --theme-onSurfaceVariant: ${theme.onSurfaceVariant};
                --theme-outline: ${theme.outline};
                --theme-outlineVariant: ${theme.outlineVariant};
                --theme-rippleColor: ${theme.rippleColor};
                }
                </style>
                <style id="ln-font">
                @font-face {
                  font-family: ${readerSettings.fontFamily};
                  src: url("${fontsUriPrefix}/${readerSettings.fontFamily}.ttf");
                }
				</style>
              <link rel="stylesheet" href="${pluginDir}/custom.css">
              <style id="ln-custom-css">${customCSS}</style>
            </head>
            <body class="${generalSettings.pageReader ? 'page-reader' : ''} ${
              generalSettings.pageReaderDisableAnimation ? 'no-animation' : ''
            }">
              <div class="transition-chapter" style="transform: ${
                nextChapterScreenVisible
                  ? 'translateX(-100%)'
                  : 'translateX(0%)'
              };
              ${generalSettings.pageReader ? '' : 'display: none'}"
              ">${escapeHtml(chapterName)}</div>
              <div id="LNReader-chapter">
                ${chapterHtml}
              </div>
              <div id="reader-ui"></div>
              </body>
              <script>
                var initialPageReaderConfig = ${serializeForScript({
                  nextChapterScreenVisible,
                })};


                var initialReaderConfig = ${serializeForScript({
                  readerSettings,
                  chapterGeneralSettings: generalSettings,
                  novel,
                  chapter,
                  batteryLevel,
                  autoSaveInterval: AUTO_SAVE_INTERVAL,
                  DEBUG: debug,
                  strings,
                })}
              </script>
              <script src="${assetsUriPrefix}/js/polyfill-onscrollend.js"></script>
              <script src="${assetsUriPrefix}/js/icons.js"></script>
              <script src="${assetsUriPrefix}/js/van.js"></script>
              <script src="${assetsUriPrefix}/js/text-vibe.js"></script>
              <script src="${assetsUriPrefix}/js/core.js"></script>
              <script src="${assetsUriPrefix}/js/search.js"></script>
              <script src="${assetsUriPrefix}/js/index.js"></script>
              <script src="${assetsUriPrefix}/js/textRemover.js"></script>
              <script src="${pluginDir}/custom.js"></script>
              ${buildCustomJSScript(customJS)}
          </html>
          `;
