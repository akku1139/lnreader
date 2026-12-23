import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildCustomJSScript } from '../readerShell';

/**
 * Loads the real reader page scripts into jsdom. jsdom has no layout engine,
 * so the few measurements the reader takes are stubbed with fixed sizes.
 */

type Posted = { type: string; data?: unknown; chapterId?: number };

type ReaderWindow = Window & {
  reader: any;
  tts: any;
  pageReader: any;
  readerSearch: any;
  continuousScroll: any;
};

const SCRIPTS = [
  'icons.js',
  'van.js',
  'text-vibe.js',
  'core.js',
  'search.js',
  'index.js',
  'textRemover.js',
].map(file =>
  readFileSync(join(process.cwd(), 'assets/reader/js', file), 'utf8'),
);

const VIEWPORT = { width: 400, height: 800 };
const CHAPTER_HEIGHT = 10000;

const makeChapter = (id: number, progress: number) => ({
  id,
  novelId: 1,
  name: `Chapter ${id}`,
  progress,
  path: `/chapter-${id}`,
});

const strings = {
  finished: 'Finished',
  noNextChapter: 'No next chapter',
  removeText: 'Remove',
  replaceText: 'Replace',
};

const settle = (window: ReaderWindow, ms = 40) =>
  new Promise<void>(resolve => window.setTimeout(resolve, ms));

const loadReader = async ({
  pageReader = false,
  customJS = '',
  bionicReading = false,
  pageContentRight = 0,
  scrollWidthPages = 5,
  autoSaveInterval = 2222,
}: {
  pageReader?: boolean;
  customJS?: string;
  bionicReading?: boolean;
  /** Right edge of the laid out paged content, as Range.getClientRects reports it. */
  pageContentRight?: number;
  scrollWidthPages?: number;
  autoSaveInterval?: number;
} = {}) => {
  const posted: Posted[] = [];
  const scrollCalls: number[] = [];
  const listenerCount = { value: 0 };
  const errors: unknown[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', error => errors.push(error));
  virtualConsole.on('jsdomError', error => errors.push(error));
  const chapter = makeChapter(1, 50);

  const dom = new JSDOM(
    `<!DOCTYPE html><html><head>
      <meta name="viewport" content="width=device-width">
    </head><body>
      <div class="transition-chapter">${chapter.name}</div>
      <div id="LNReader-chapter"><p>First chapter</p></div>
      <div id="reader-ui"></div>
      <script>
        var initialPageReaderConfig = { nextChapterScreenVisible: false };
        var initialReaderConfig = ${JSON.stringify({
          readerSettings: { theme: '#000', fontFamily: '', tts: {} },
          chapterGeneralSettings: {
            pageReader,
            bionicReading,
            TTSEnable: true,
            verticalSeekbar: true,
          },
          novel: { id: 1, name: 'Novel' },
          chapter,
          batteryLevel: 1,
          autoSaveInterval,
          DEBUG: false,
          strings,
        })};
      </script>
      ${SCRIPTS.map(code => `<script>${code}</script>`).join('\n')}
      ${buildCustomJSScript(customJS)}
    </body></html>`,
    {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(window) {
        const win = window as any;
        win.ReactNativeWebView = {
          postMessage: (message: string) => posted.push(JSON.parse(message)),
        };
        win.ResizeObserver = class {
          observe() {}
          disconnect() {}
        };
        win.FontFace = class {
          load() {
            return Promise.resolve(this);
          }
        };
        Object.defineProperty(win.document, 'fonts', {
          value: {
            ready: Promise.resolve(),
            add() {},
            delete() {},
            forEach() {},
          },
        });
        Object.defineProperty(win, 'innerWidth', { value: VIEWPORT.width });
        Object.defineProperty(win, 'innerHeight', { value: VIEWPORT.height });
        Object.defineProperty(win, 'scrollY', { value: 0, writable: true });
        win.scrollTo = ({ top }: { top: number }) => {
          scrollCalls.push(top);
          win.scrollY = Math.max(0, top);
        };
        win.scrollBy = () => {};
        win.Element.prototype.scrollIntoView = () => {};
        // jsdom does no layout: a Range over element content reports no rects,
        // which is also the reader's "cannot measure" fallback path. Tests that
        // check the measured column count pass `pageContentRight`.
        win.Range.prototype.getClientRects = function () {
          return pageContentRight
            ? ([
                {
                  right: pageContentRight,
                  left: 0,
                  top: 0,
                  bottom: 0,
                },
              ] as unknown as DOMRectList)
            : ([] as unknown as DOMRectList);
        };
        const isChapter = (el: Element) => el.id === 'LNReader-chapter';
        Object.defineProperty(win.HTMLElement.prototype, 'scrollHeight', {
          get() {
            return isChapter(this) ? CHAPTER_HEIGHT : 0;
          },
        });
        Object.defineProperty(win.HTMLElement.prototype, 'scrollWidth', {
          get() {
            // Five pages worth of columns in page reader mode.
            return isChapter(this) ? VIEWPORT.width * scrollWidthPages : 0;
          },
        });
        Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {
          get() {
            return isChapter(this) ? VIEWPORT.width : 0;
          },
        });
        for (const target of [win, win.document]) {
          const add = target.addEventListener.bind(target);
          target.addEventListener = (...args: any[]) => {
            listenerCount.value++;
            return add(...args);
          };
        }
      },
    },
  );

  const window = dom.window as unknown as ReaderWindow;
  await settle(window);

  const setChapter = async (
    id: number,
    progress: number,
    html: string,
    nextChapterScreenVisible = false,
  ) => {
    window.reader.setChapter({
      chapter: makeChapter(id, progress),
      novel: { id: 1, name: 'Novel' },
      html,
      strings: { ...strings, finished: `Finished: Chapter ${id}` },
      nextChapterScreenVisible,
    });
    await settle(window);
  };

  return {
    window,
    posted,
    scrollCalls,
    listenerCount,
    setChapter,
    chapterElement: () =>
      window.document.querySelector('#LNReader-chapter') as HTMLElement,
    transition: () =>
      window.document.querySelector('.transition-chapter') as HTMLElement & {
        innerText: string;
      },
    close: () => {
      dom.window.close();
      expect(errors).toEqual([]);
    },
  };
};

/**
 * Where a chapter at `progress` starts: the scroll range runs from the
 * chapter's top (0%) to its end at the bottom of the viewport (100%).
 */
const restoredTop = (progress: number, scrollHeight = CHAPTER_HEIGHT) =>
  ((scrollHeight - VIEWPORT.height) * progress) / 100;

it('accepts a shorter horizontal swipe without treating diagonal scrolling as navigation', async () => {
  const page = await loadReader();
  const { reader, document } = page.window;
  reader.generalSettings.val = {
    ...reader.generalSettings.val,
    swipeGestures: true,
  };
  const swipe = (endY: number) => {
    for (const [type, screenX, screenY] of [
      ['touchstart', 300, 250],
      ['touchend', 180, endY],
    ] as const) {
      const event = document.createEvent('Event');
      event.initEvent(type, true, true);
      Object.defineProperty(event, 'changedTouches', {
        value: [{ screenX, screenY }],
      });
      page.chapterElement().dispatchEvent(event);
    }
  };

  swipe(335);
  expect(page.posted).not.toContainEqual({ type: 'next' });
  swipe(260);
  expect(page.posted).toContainEqual({ type: 'next' });
  page.close();
});

describe('reader seekbar', () => {
  it('reaches 100 percent when the chapter-ending controls are in view', async () => {
    const { window, scrollCalls, close, setChapter } = await loadReader();
    const { document } = window;
    const { Event } = document.defaultView!;
    const documentHeight = CHAPTER_HEIGHT + 160;
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: documentHeight,
    });
    await setChapter(2, 100, '<p>Second chapter</p>');
    window.reader.setAdjacentChapters({
      nextChapter: makeChapter(3, 0),
      strings: { nextChapter: 'Next chapter' },
    });
    expect(scrollCalls.at(-1)).toBe(documentHeight - VIEWPORT.height);
    window.dispatchEvent(new Event('scroll'));
    await settle(window);

    expect(document.getElementById('reader-percentage')?.textContent).toBe(
      '100%',
    );

    const slider = document.getElementById('scrollbar-slider')!;
    Object.defineProperty(slider, 'clientHeight', { value: 100 });
    const thumb = document.getElementById('scrollbar-thumb-wrapper')!;
    thumb.dispatchEvent(new Event('touchstart'));
    thumb.dispatchEvent(
      Object.assign(new Event('touchmove'), {
        changedTouches: [{ clientY: 100 }],
      }),
    );
    thumb.dispatchEvent(new Event('touchend'));
    window.dispatchEvent(new Event('scroll'));
    await settle(window);

    expect(scrollCalls.at(-1)).toBe(documentHeight - VIEWPORT.height);
    expect(document.getElementById('reader-percentage')?.textContent).toBe(
      '100%',
    );
    const nextButton =
      document.querySelector<HTMLButtonElement>('.next-button');
    expect(nextButton?.textContent).toBe('Next chapter');
    close();
  });

  it('reads 0 percent at the top of a chapter and 100 percent at its end', async () => {
    const { window, close, setChapter, scrollCalls } = await loadReader();
    const { Event } = window.document.defaultView!;

    await setChapter(2, 0, '<p>Second chapter</p>');
    window.dispatchEvent(new Event('scroll'));
    await settle(window);
    expect(scrollCalls.at(-1)).toBe(0);
    expect(
      window.document.getElementById('reader-percentage')?.textContent,
    ).toBe('0%');

    await setChapter(3, 50, '<p>Third chapter</p>');
    expect(scrollCalls.at(-1)).toBe(restoredTop(50));
    window.dispatchEvent(new Event('scroll'));
    await settle(window);
    expect(
      window.document.getElementById('reader-percentage')?.textContent,
    ).toBe('50%');
    close();
  });

  it('saves the same normalised position the seekbar shows', async () => {
    const { window, posted, close } = await loadReader();
    window.scrollTo({ top: restoredTop(25) });

    window.document.onscrollend?.({} as Event);

    expect(posted).toContainEqual({ type: 'save', chapterId: 1, data: 25 });
    close();
  });
});

describe('paged reader columns', () => {
  it('counts the columns the content reaches, not what scrollWidth reports', async () => {
    // An engine that reports only the last column's content would make
    // scrollWidth say four columns while the text runs into a fifth (issue
    // #1816: the last page could never be shown).
    const page = await loadReader({
      pageReader: true,
      scrollWidthPages: 4,
      pageContentRight: 4 * VIEWPORT.width + 100,
    });
    expect(page.window.pageReader.totalPages.val).toBe(5);

    page.window.pageReader.movePage(4);
    expect(page.window.pageReader.page.val).toBe(4);
    expect(page.posted.filter(event => event.type === 'next')).toEqual([]);
    page.close();
  });

  it('does not count an empty column past the content', async () => {
    const page = await loadReader({
      pageReader: true,
      scrollWidthPages: 6,
      pageContentRight: 4 * VIEWPORT.width + 100,
    });
    expect(page.window.pageReader.totalPages.val).toBe(5);
    page.close();
  });
});

describe('reader progress saving', () => {
  it('saves while scrolling, at most once per autoSaveInterval', async () => {
    const { window, posted, close } = await loadReader({
      autoSaveInterval: 30,
    });
    window.scrollTo({ top: restoredTop(25) });

    window.dispatchEvent(new window.document.defaultView!.Event('scroll'));
    await settle(window, 80);

    expect(posted).toContainEqual({ type: 'save', chapterId: 1, data: 25 });
    close();
  });

  it('saves the position reached when the page is hidden or unloaded', async () => {
    const { window, posted, close } = await loadReader();
    window.scrollTo({ top: restoredTop(40) });
    Object.defineProperty(window.document, 'hidden', {
      value: true,
      configurable: true,
    });

    window.document.dispatchEvent(
      new window.document.defaultView!.Event('visibilitychange'),
    );
    expect(posted).toContainEqual({ type: 'save', chapterId: 1, data: 40 });

    posted.length = 0;
    window.scrollTo({ top: restoredTop(70) });
    window.dispatchEvent(new window.document.defaultView!.Event('pagehide'));
    expect(posted).toContainEqual({ type: 'save', chapterId: 1, data: 70 });
    close();
  });

  it('does not report the same position twice', async () => {
    const { window, posted, close } = await loadReader();
    window.scrollTo({ top: restoredTop(30) });

    window.document.onscrollend?.({} as Event);
    window.document.onscrollend?.({} as Event);

    expect(posted.filter(event => event.type === 'save')).toHaveLength(1);
    close();
  });
});

describe('reader.setChapter', () => {
  it('bolds word prefixes without changing HTML tags, attributes, comments, or entities', async () => {
    const page = await loadReader({ bionicReading: true });

    await page.setChapter(
      2,
      0,
      '<p title="chapter title">First &amp; second <!-- keep comment --> <em>third</em> &#169; fourth</p>',
    );

    expect(page.chapterElement().innerHTML).toBe(
      '<p title="chapter title"><b>Fir</b>st &amp; <b>seco</b>nd <!-- keep comment --> <em><b>thi</b>rd</em> © <b>four</b>th</p>',
    );
    page.close();
  });

  it('replaces the chapter and restores its reading position', async () => {
    const page = await loadReader();
    expect(page.scrollCalls.at(-1)).toBe(restoredTop(50));

    const changes: unknown[] = [];
    page.window.document.addEventListener('ln:chapter-change', e =>
      changes.push((e as CustomEvent).detail.chapter.id),
    );
    await page.setChapter(2, 30, '<p>Second chapter</p>');

    expect(page.chapterElement().innerHTML).toBe('<p>Second chapter</p>');
    expect(page.transition().innerText).toBe('Chapter 2');
    expect(page.window.reader.chapter.id).toBe(2);
    expect(page.window.reader.strings.finished).toBe('Finished: Chapter 2');
    expect(page.window.reader.nextChapter).toBeUndefined();
    expect(page.scrollCalls.at(-1)).toBe(restoredTop(30));
    expect(changes).toEqual([2]);
    expect(page.posted).toContainEqual({ type: 'chapter-shown', chapterId: 2 });
    expect(page.window.document.body.textContent).toContain(
      'Finished: Chapter 2',
    );
    page.close();
  });

  it('drops the chapters infinite scrolling appended', async () => {
    const page = await loadReader();
    const { continuousScroll, document } = page.window;
    continuousScroll.status.val = 'loading';
    continuousScroll.append({
      afterChapterId: 1,
      chapter: makeChapter(2, 0),
      html: '<p>Appended chapter</p>',
    });
    expect(page.window.reader.segments).toHaveLength(2);
    continuousScroll.status.val = 'loading';

    await page.setChapter(5, 0, '<p>Fifth chapter</p>');

    expect(
      document.querySelectorAll(
        '.LNReader-chapter-continued, .continuous-chapter-divider',
      ),
    ).toHaveLength(0);
    expect(page.window.reader.segments).toHaveLength(1);
    expect(page.window.reader.segments[0].chapter.id).toBe(5);
    expect(page.window.reader.chapterElement).toBe(page.chapterElement());
    expect(page.chapterElement().innerHTML).toBe('<p>Fifth chapter</p>');
    expect(continuousScroll.status.val).toBe('idle');
    page.close();
  });

  it('never saves progress of the replaced chapter under the new one', async () => {
    const page = await loadReader({ pageReader: true });
    page.window.reader.setAdjacentChapters({
      nextChapter: makeChapter(2, 0),
    });
    // Paging past the last page schedules a delayed request for the next
    // chapter; a chapter swapped in meanwhile must cancel it.
    page.window.pageReader.movePage(page.window.pageReader.totalPages.val);
    await page.setChapter(3, 0, '<p>Third chapter</p>');
    await settle(page.window, 250);

    expect(page.posted.filter(event => event.type === 'next')).toEqual([]);

    page.posted.length = 0;
    page.window.pageReader.movePage(3);
    expect(page.posted).toContainEqual({
      type: 'save',
      data: 75,
      chapterId: 3,
    });
    page.close();
  });

  it('saves the page it moved to, in either direction', async () => {
    const page = await loadReader({ pageReader: true });
    const { pageReader, reader } = page.window;
    const saves = () =>
      page.posted
        .filter(event => event.type === 'save')
        .map(event => event.data);

    pageReader.movePage(4);
    expect(saves().at(-1)).toBe(100);
    expect(reader.chapter.progress).toBe(100);

    pageReader.movePage(0);
    expect(saves().at(-1)).toBe(0);
    expect(reader.chapter.progress).toBe(0);
    page.close();
  });

  it('tags scroll-mode saves with the chapter on screen', async () => {
    const page = await loadReader();
    await page.setChapter(2, 10, '<p>Second chapter</p>');
    page.posted.length = 0;

    page.window.document.onscrollend?.({} as Event);

    expect(page.posted).toContainEqual(
      expect.objectContaining({ type: 'save', chapterId: 2 }),
    );
    page.close();
  });

  it('paginates the new chapter at its saved page in page reader mode', async () => {
    const page = await loadReader({ pageReader: true });
    expect(page.window.pageReader.totalPages.val).toBe(5);

    await page.setChapter(2, 50, '<p>Second chapter</p>');

    // Round 50% of the four page steps (pages 0..4).
    expect(page.window.pageReader.page.val).toBe(2);
    expect(page.chapterElement().style.transform).toBe('translateX(-200%)');
    expect(page.window.pageReader.chapterEndingVisible.val).toBe(false);
    page.close();
  });

  it('keeps the next-chapter screen up when the app asks for it', async () => {
    const page = await loadReader({ pageReader: true });

    await page.setChapter(2, 50, '<p>Second chapter</p>', true);

    expect(page.window.pageReader.chapterEndingVisible.val).toBe(true);
    expect(page.window.pageReader.page.val).toBe(0);
    expect(page.chapterElement().style.transform).toBe('');
    page.close();
  });

  it('resets TTS and search state that pointed into the old chapter', async () => {
    const page = await loadReader();
    page.window.tts.setPlaybackState('playing');
    page.window.tts.setActiveIndex(0);
    page.window.readerSearch.query = 'chapter';
    page.window.readerSearch.index = 0;

    await page.setChapter(2, 0, '<p>Second chapter</p>');

    expect(page.window.tts.started).toBe(false);
    expect(page.window.tts.currentElement).toBe(page.chapterElement());
    expect(page.window.readerSearch.query).toBe('');
    expect(page.window.readerSearch.index).toBe(-1);
    // Resetting must not tell the app to stop TTS: auto page advance keeps
    // playing across the chapter change.
    expect(page.posted).not.toContainEqual(
      expect.objectContaining({ type: 'tts-command' }),
    );
    page.close();
  });

  it('provides the rendered chapter name to Custom JS', async () => {
    const page = await loadReader({
      customJS: 'html = `<h4>${chapterName}</h4>${html}`;',
    });
    const { continuousScroll, document, reader } = page.window;

    expect(page.chapterElement().querySelector('h4')?.textContent).toBe(
      'Chapter 1',
    );

    await page.setChapter(2, 0, '<p>Second chapter</p>');

    expect(page.chapterElement().innerHTML).toBe(
      '<h4>Chapter 2</h4><p>Second chapter</p>',
    );
    expect(reader.rawHTML).toBe('<p>Second chapter</p>');

    continuousScroll.status.val = 'loading';
    continuousScroll.append({
      afterChapterId: 2,
      chapter: makeChapter(3, 0),
      html: '<p>Third chapter</p>',
    });

    expect(
      document.querySelector('.LNReader-chapter-continued')?.innerHTML,
    ).toBe('<h4>Chapter 3</h4><p>Third chapter</p>');
    expect(reader.chapter.id).toBe(2);
    page.close();
  });

  it('reports a failed swap so the app can reload the page', async () => {
    const page = await loadReader();

    page.window.reader.setChapter({ chapter: null });

    expect(page.posted).toContainEqual(
      expect.objectContaining({ type: 'chapter-swap-failed' }),
    );
    page.close();
  });

  it('reports a failed scroll restore without marking the chapter shown', async () => {
    const page = await loadReader();
    const refresh = page.window.reader.refresh;
    page.window.reader.refresh = () => {
      page.window.reader.refresh = refresh;
      throw new Error('Layout failed');
    };

    await page.setChapter(2, 30, '<p>Second chapter</p>');

    expect(page.posted).toContainEqual({
      type: 'chapter-swap-failed',
      chapterId: 2,
      error: 'Layout failed',
    });
    expect(page.posted).not.toContainEqual({
      type: 'chapter-shown',
      chapterId: 2,
    });
    page.close();
  });

  it('does not add listeners per chapter', async () => {
    const page = await loadReader();
    const listenersAfterLoad = page.listenerCount.value;

    for (let id = 2; id < 27; id++) {
      await page.setChapter(id, id % 100, `<p>Chapter ${id}</p>`);
    }

    expect(page.listenerCount.value).toBe(listenersAfterLoad);
    expect(
      page.posted.filter(event => event.type === 'chapter-shown'),
    ).toHaveLength(25);
    page.close();
  });
});
