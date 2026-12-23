/**
 * Data the preview serves to the reader page. Chapters are plain HTML the way
 * the app hands them to the WebView - already sanitised by
 * `sanitizeChapterText` - so the preview exercises the reader, not the network.
 */

export const novel = {
  id: 1,
  name: 'Preview Novel',
  path: '/preview-novel',
  pluginId: 'demo',
  inLibrary: true,
  isLocal: false,
  totalPages: 0,
};

/** Mirrors the English strings the app bakes into a reader chapter payload. */
export const strings = {
  finished: 'Finished',
  noNextChapter: "There's no next chapter",
  loadingNextChapter: 'Loading the next chapter…',
  nextChapterLoadFailed: "Couldn't load the next chapter",
  retry: 'Retry',
  removeText: 'Remove',
  replaceText: 'Replace',
  saveImage: 'Save image',
  close: 'Close',
};

const paragraph = (chapter, index) =>
  `<p>${chapter} paragraph ${index}. The quick brown fox jumps over the lazy dog, ` +
  'and the reader keeps its place between them while the page is re-laid out. ' +
  'A sentence long enough to wrap on a phone-sized viewport and on a desktop one.</p>';

const paragraphs = (chapter, count) =>
  Array.from({ length: count }, (_, index) =>
    paragraph(chapter, index + 1),
  ).join('\n');

const image = `<figure><img alt="preview" width="320" height="200" src="data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#6750a4"/><text x="160" y="110" font-size="20" text-anchor="middle" fill="#fff">image</text></svg>',
)}"><figcaption>Inline image (data URL)</figcaption></figure>`;

export const chapters = [
  {
    id: 1,
    name: 'Chapter 1 — Short',
    html: `${paragraphs('Short', 8)}`,
  },
  {
    id: 2,
    name: 'Chapter 2 — Long',
    html: `${paragraphs('Long', 90)}`,
  },
  {
    id: 3,
    name: 'Chapter 3 — Mixed markup',
    html: `<h2>Mixed markup</h2>
${paragraphs('Mixed', 12)}
<blockquote><p>Quoted text from the chapter.</p></blockquote>
<ul><li>First item</li><li>Second item</li></ul>
${image}
<p>See <a href="https://example.com/">an external link</a> and a <a href="#mixed-markup">footnote-style anchor</a>.</p>
${paragraphs('Mixed', 6)}`,
  },
  {
    id: 4,
    name: 'Chapter 4 — EPUB with its own CSS',
    // What a local EPUB chapter looks like after sanitizeChapterText: the XHTML
    // <style> block survives the sanitiser and lands inside #LNReader-chapter,
    // where its rules apply to the whole reader document.
    html: `<style>
body { font-size: 13px; font-family: serif; line-height: 1.2; }
p { margin: 0; text-indent: 1.5em; }
</style>
${paragraphs('EPUB', 20)}`,
  },
  {
    id: 5,
    name: 'Chapter 5 — Last',
    html: `${paragraphs('Last', 16)}`,
  },
].map((chapter, index) => ({
  ...chapter,
  novelId: novel.id,
  path: `/preview-novel/chapter-${chapter.id}`,
  position: index,
  progress: 0,
  isDownloaded: false,
}));

/** The reader's fonts, by filename, as `readerFonts` in the app names them. */
export const fonts = [
  { fontFamily: '', name: 'Original' },
  { fontFamily: 'lora', name: 'Lora' },
  { fontFamily: 'nunito', name: 'Nunito' },
  { fontFamily: 'noto-sans', name: 'Noto Sans' },
  { fontFamily: 'open-sans', name: 'Open Sans' },
  { fontFamily: 'arbutus-slab', name: 'Arbutus Slab' },
  { fontFamily: 'domine', name: 'Domine' },
  { fontFamily: 'lato', name: 'Lato' },
  { fontFamily: 'pt-serif', name: 'PT Serif' },
  { fontFamily: 'OpenDyslexic3-Regular', name: 'OpenDyslexic' },
];

/** The app's `initialChapterReaderSettings`. */
export const readerSettings = {
  theme: '#292832',
  textColor: '#CCCCCC',
  textSize: 16,
  textAlign: 'left',
  padding: 16,
  fontFamily: '',
  lineHeight: 1.5,
  customCSS: '',
  customJS: '',
  customThemes: [],
  tts: { rate: 1, pitch: 1, autoPageAdvance: false, scrollToTop: true },
  epubLocation: '',
  epubUseAppTheme: false,
  epubUseCustomCSS: false,
  epubUseCustomJS: false,
  epubIncludeChapterNumber: false,
  replaceText: {},
  removeText: [],
  codeSnippetsCSS: [],
  codeSnippetsJS: [],
};

/** The app's `initialChapterGeneralSettings`. */
export const generalSettings = {
  keepScreenOn: true,
  fullScreenMode: true,
  pageReader: false,
  swipeGestures: false,
  showScrollPercentage: true,
  useVolumeButtons: false,
  volumeButtonsOffset: null,
  showBatteryAndTime: false,
  autoScroll: false,
  autoScrollInterval: 10,
  autoScrollOffset: null,
  verticalSeekbar: true,
  removeExtraParagraphSpacing: false,
  bionicReading: false,
  tapToScroll: false,
  TTSEnable: true,
  invertVolumeButtons: false,
  pageReaderDisableAnimation: false,
  infiniteScroll: false,
};

/** The app theme fields the reader stylesheet reads (a dark Material 3 theme). */
export const theme = {
  primary: '#d0bcff',
  onPrimary: '#381e72',
  secondary: '#ccc2dc',
  tertiary: '#efb8c8',
  onTertiary: '#492532',
  onSecondary: '#332d41',
  surface: '#1c1b1f',
  surface0_9: 'rgba(28, 27, 31, 0.9)',
  onSurface: '#e6e1e5',
  surfaceVariant: '#49454f',
  onSurfaceVariant: '#cac4d0',
  outline: '#938f99',
  outlineVariant: '#49454f',
  rippleColor: 'rgba(230, 225, 229, 0.2)',
};

export const readerDirs = ['ltr', 'rtl'];
