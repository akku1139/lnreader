import type { ChapterInfo, NovelInfo } from '@database/types';
import type {
  ChapterGeneralSettings,
  ChapterReaderSettings,
} from '@hooks/persisted/useSettings';
import { buildReaderDocument, serializeForScript } from '../readerDocument';

const chapter = {
  id: 7,
  novelId: 1,
  name: '  Chapter 7 </script> ',
  path: '/c/7',
  progress: 40,
} as ChapterInfo;
const novel = { id: 1, name: 'Novel', pluginId: 'demo' } as NovelInfo;

const readerSettings = {
  theme: '#292832',
  textColor: '#CCCCCC',
  textSize: 18,
  textAlign: 'left',
  padding: 16,
  fontFamily: 'Lora',
  lineHeight: 1.5,
} as ChapterReaderSettings;

const generalSettings = {
  pageReader: false,
  pageReaderDisableAnimation: false,
} as ChapterGeneralSettings;

const theme = {
  primary: '#6750a4',
  onPrimary: '#ffffff',
  secondary: '#625b71',
  tertiary: '#7d5260',
  onTertiary: '#ffffff',
  onSecondary: '#ffffff',
  surface: '#fffbfe',
  surface0_9: 'rgba(255, 251, 254, 0.9)',
  onSurface: '#1d1b20',
  surfaceVariant: '#e7e0ec',
  onSurfaceVariant: '#49454f',
  outline: '#79747e',
  outlineVariant: '#cac4d0',
  rippleColor: 'rgba(0,0,0,0.1)',
};

const strings = {
  finished: 'Finished: Chapter 7',
  noNextChapter: 'There is no next chapter',
  loadingNextChapter: 'Loading the next chapter',
  nextChapterLoadFailed: 'Could not load the next chapter',
  retry: 'Retry',
  removeText: 'Remove',
  replaceText: 'Replace',
  saveImage: 'Save image',
  close: 'Close',
};

const document = (
  overrides: Partial<Parameters<typeof buildReaderDocument>[0]> = {},
) =>
  buildReaderDocument({
    assetsUriPrefix: 'file:///android_asset',
    pluginDir: 'file:///data/Plugins/demo',
    readerDir: 'ltr',
    statusBarHeight: 24,
    theme,
    readerSettings,
    generalSettings,
    novel,
    chapter,
    chapterName: chapter.name,
    chapterHtml: '<p>Chapter body</p>',
    strings,
    nextChapterScreenVisible: false,
    batteryLevel: 0.5,
    debug: false,
    customCSS: '',
    customJS: '',
    ...overrides,
  });

describe('buildReaderDocument', () => {
  it('loads the reader scripts in the order the page depends on', () => {
    const html = document();

    const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(
      match => match[1],
    );

    expect(scripts).toEqual([
      'file:///android_asset/js/polyfill-onscrollend.js',
      'file:///android_asset/js/icons.js',
      'file:///android_asset/js/van.js',
      'file:///android_asset/js/text-vibe.js',
      'file:///android_asset/js/core.js',
      'file:///android_asset/js/search.js',
      'file:///android_asset/js/index.js',
      'file:///android_asset/js/textRemover.js',
      'file:///data/Plugins/demo/custom.js',
    ]);
    // The scripts run after the markup they read, and before the config that
    // has to exist when core.js executes.
    expect(html.indexOf('initialReaderConfig')).toBeLessThan(
      html.indexOf('js/polyfill-onscrollend.js'),
    );
    expect(html.indexOf('id="LNReader-chapter"')).toBeLessThan(
      html.indexOf('initialReaderConfig'),
    );
  });

  it('loads the reader stylesheets and the plugin stylesheet in order', () => {
    const html = document();

    const stylesheets = [
      ...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g),
    ].map(match => match[1]);

    expect(stylesheets).toEqual([
      'file:///android_asset/css/index.css',
      'file:///android_asset/css/pageReader.css',
      'file:///android_asset/css/toolWrapper.css',
      'file:///android_asset/css/tts.css',
      'file:///data/Plugins/demo/custom.css',
    ]);
  });

  it('carries the settings the reader stylesheet reads', () => {
    const html = document();

    expect(html).toContain('--StatusBar-currentHeight: 24px;');
    expect(html).toContain('--readerSettings-textSize: 18px;');
    expect(html).toContain('--readerSettings-fontFamily: Lora;');
    expect(html).toContain('--theme-surface-0-9: rgba(255, 251, 254, 0.9);');
    expect(html).toContain('src: url("file:///android_asset/fonts/Lora.ttf");');
  });

  it('loads fonts from another origin when the assets are served locally', () => {
    expect(
      document({
        assetsUriPrefix: '/assets',
        fontsUriPrefix: '/assets/fonts',
      }),
    ).toContain('src: url("/assets/fonts/Lora.ttf");');
  });

  it('puts the page in the reading mode it was opened in', () => {
    const html = document({
      generalSettings: {
        ...generalSettings,
        pageReader: true,
        pageReaderDisableAnimation: true,
      },
      nextChapterScreenVisible: true,
    });

    expect(html).toContain('<html dir="ltr" class="no-animation">');
    expect(html).toContain('class="page-reader no-animation"');
    expect(html).toContain('transform: translateX(-100%)');
    expect(html).not.toContain('display: none');
  });

  it('hides the next-chapter screen while the chapter is being read', () => {
    const html = document({ nextChapterScreenVisible: false });

    expect(html).toContain('transform: translateX(0%)');
    expect(html).toContain('display: none');
    expect(html.match(/"nextChapterScreenVisible":false/)).not.toBeNull();
  });

  it('serialises the chapter so it cannot break out of the script', () => {
    const html = document();

    expect(serializeForScript({ a: '</script>' })).toBe(
      '{"a":"\\u003c/script>"}',
    );
    const config = html.slice(
      html.indexOf('var initialReaderConfig = ') +
        'var initialReaderConfig = '.length,
    );
    const inlineScript = config.slice(0, config.indexOf('\n'));
    expect(inlineScript).not.toContain('</script>');
    expect(JSON.parse(inlineScript)).toMatchObject({
      chapter: { id: 7, name: chapter.name },
      novel: { id: 1, name: 'Novel' },
      readerSettings: { textSize: 18 },
      chapterGeneralSettings: { pageReader: false },
      batteryLevel: 0.5,
      autoSaveInterval: 2222,
      DEBUG: false,
      strings,
    });
  });

  it('applies the user custom CSS and JS inside the page', () => {
    const html = document({
      customCSS: 'p { color: red }',
      customJS: 'html = html.replace("a", "b");',
    });

    expect(html).toContain(
      '<style id="ln-custom-css">p { color: red }</style>',
    );
    expect(html).toContain('<script id="ln-custom-js">');
    expect(html).toContain('html = html.replace("a", "b");');
    expect(html).toContain('window.lnApplyCustomJS = fn;');
  });

  it('omits the custom JS script when there is none', () => {
    expect(document()).not.toContain('ln-custom-js');
  });

  it('inserts the preview bridge before any reader script runs', () => {
    const bridge = '<script>window.ReactNativeWebView = {};</script>';
    const html = document({ bridgeScript: bridge });

    expect(html).toContain(bridge);
    expect(html.indexOf(bridge)).toBeLessThan(html.indexOf('js/core.js'));
  });

  it('does not change the document when no bridge is given', () => {
    const html = document();

    expect(html).not.toContain('ReactNativeWebView');
    expect(html).toContain(
      'maximum-scale=1.0">\n              <link rel="stylesheet"',
    );
  });

  it('shows the chapter name as text, not as markup', () => {
    const html = document({
      chapterName: 'Chapter <1> & "two" </div>',
    });

    expect(html).toContain(
      '">Chapter &lt;1&gt; &amp; &quot;two&quot; &lt;/div&gt;</div>',
    );
  });
});
