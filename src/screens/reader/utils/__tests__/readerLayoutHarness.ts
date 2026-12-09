import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

/**
 * Loads the real reader scripts into jsdom. jsdom has no layout engine, so a
 * single-column flow layout is stubbed in: body padding, then every body child
 * in order, each with a known height. That is enough to know where a chapter
 * really starts and ends in the document, independently of how the reader
 * measures it.
 */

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

export const VIEWPORT = { width: 400, height: 800 };
export const PADDING_TOP = 24;
export const DIVIDER_HEIGHT = 120;
export const HEIGHTS: Record<number, number> = {
  1: 6000,
  2: 4000,
  3: 5000,
  4: 3000,
  5: 3500,
  /** Shorter than the screen. */
  6: 500,
};

type Posted = { type: string; data?: number; chapterId?: number };

const strings = {
  finished: 'Finished',
  noNextChapter: 'No next chapter',
  removeText: 'Remove',
  replaceText: 'Replace',
};

export const makeChapter = (id: number, progress: number) => ({
  id,
  novelId: 1,
  name: `Chapter ${id}`,
  progress,
  path: `/chapter-${id}`,
});

/** Windows still open when a test ends, e.g. because an assertion failed. */
const openWindows = new Set<{ close(): void }>();
afterEach(() => {
  openWindows.forEach(window => window.close());
  openWindows.clear();
});

/**
 * `clientHeight` is the height the browser really scrolls within, which can
 * differ from `innerHeight`; `endingHeight` is what follows the last chapter
 * (the chapter-ending controls).
 */
export const loadReader = async ({
  infiniteScroll = true,
  clientHeight = VIEWPORT.height,
  endingHeight = 0,
}: {
  infiniteScroll?: boolean;
  clientHeight?: number;
  endingHeight?: number;
} = {}) => {
  const posted: Posted[] = [];
  const errors: unknown[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', error => errors.push(error));
  virtualConsole.on('jsdomError', error => errors.push(error));
  const chapter = makeChapter(1, 0);

  const dom = new JSDOM(
    `<!DOCTYPE html><html><head>
      <meta name="viewport" content="width=device-width">
      <style>body { padding-top: ${PADDING_TOP}px; }</style>
    </head><body>
      <div class="transition-chapter">${chapter.name}</div>
      <div id="LNReader-chapter"><p>First chapter</p></div>
      <div id="reader-ui"></div>
      <script>
        var initialPageReaderConfig = { nextChapterScreenVisible: false };
        var initialReaderConfig = ${JSON.stringify({
          readerSettings: { theme: '#000', fontFamily: '', tts: {} },
          chapterGeneralSettings: {
            pageReader: false,
            infiniteScroll,
            bionicReading: false,
            TTSEnable: true,
            verticalSeekbar: true,
          },
          novel: { id: 1, name: 'Novel' },
          chapter,
          batteryLevel: 1,
          autoSaveInterval: 2222,
          DEBUG: false,
          strings,
        })};
      </script>
      ${SCRIPTS.map(code => `<script>${code}</script>`).join('\n')}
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

        const heightOf = (el: Element): number => {
          if (el.classList.contains('continuous-chapter-divider')) {
            return DIVIDER_HEIGHT;
          }
          if (el.classList.contains('LNReader-chapter-continued')) {
            return HEIGHTS[Number((el as HTMLElement).dataset.chapterId)];
          }
          if (el.id === 'reader-ui') {
            return endingHeight;
          }
          if (el.id === 'LNReader-chapter') {
            return (el as HTMLElement).style.display === 'none'
              ? 0
              : HEIGHTS[win.reader?.hostSegment?.chapter.id ?? 1];
          }
          return 0;
        };
        const isFlowElement = (el: Element) =>
          el.classList.contains('continuous-chapter-divider') ||
          el.classList.contains('LNReader-chapter-continued');
        const documentOffset = (el: Element) => {
          let top = PADDING_TOP;
          for (const child of Array.from(win.document.body.children)) {
            if (child === el) {
              return top;
            }
            top += heightOf(child as Element);
          }
          return 0;
        };
        const documentHeight = () =>
          PADDING_TOP +
          Array.from(win.document.body.children).reduce(
            (sum: number, child) => sum + heightOf(child as Element),
            0,
          );
        win.scrollTo = ({ top }: { top: number }) => {
          win.scrollY = Math.max(
            0,
            Math.min(top, documentHeight() - clientHeight),
          );
        };
        win.scrollBy = () => {};
        win.Element.prototype.scrollIntoView = () => {};
        win.HTMLElement.prototype.getBoundingClientRect = function () {
          // Only the chapters take part in the layout; the rest of the page is
          // fixed to the screen and does not move when scrolling.
          if (this.id !== 'LNReader-chapter' && !isFlowElement(this)) {
            return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
          }
          const top = documentOffset(this) - win.scrollY;
          return { top, bottom: top + heightOf(this) } as DOMRect;
        };
        Object.defineProperty(win.HTMLElement.prototype, 'scrollHeight', {
          get() {
            if (this === win.document.documentElement) {
              return documentHeight();
            }
            return heightOf(this);
          },
        });
        Object.defineProperty(win.HTMLElement.prototype, 'clientHeight', {
          get() {
            return this === win.document.documentElement ? clientHeight : 0;
          },
        });
        Object.defineProperty(win.HTMLElement.prototype, 'scrollWidth', {
          get() {
            return 0;
          },
        });
        Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', {
          get() {
            return 0;
          },
        });
        win.__documentOffset = documentOffset;
        win.__heightOf = heightOf;
      },
    },
  );

  openWindows.add(dom.window);
  const window = dom.window as any;
  const settle = (ms = 30) =>
    new Promise<void>(resolve => window.setTimeout(resolve, ms));
  await settle();

  /** Where the chapter's own text starts and how tall it is, per the layout. */
  const chapterBox = (chapterId: number) => {
    const element =
      window.reader.segments.find(
        (segment: any) => segment.chapter.id === chapterId,
      )?.element ?? null;
    if (!element) {
      throw new Error(`Chapter ${chapterId} is not on the page`);
    }
    return {
      top: window.__documentOffset(element) as number,
      height: window.__heightOf(element) as number,
    };
  };

  /** The reading position as a fraction of the chapter, by the real layout. */
  const positionIn = (chapterId: number) => {
    const { top, height } = chapterBox(chapterId);
    return (window.scrollY + VIEWPORT.height - top) / height;
  };

  const scrollTo = async (top: number) => {
    window.scrollTo({ top });
    window.dispatchEvent(new window.Event('scroll'));
    window.document.onscrollend?.();
    await settle(0);
  };

  const appendNext = async () => {
    const last = window.reader.segments.at(-1).chapter.id;
    // The request is made while the end is close; answer it unconditionally.
    window.continuousScroll.status.val = 'loading';
    window.continuousScroll.append({
      afterChapterId: last,
      chapter: makeChapter(last + 1, 0),
      html: `<p>Chapter ${last + 1}</p>`,
    });
    await settle(0);
  };

  /** The latest value saved for a chapter. */
  const savedFor = (chapterId: number) =>
    posted.filter(m => m.type === 'save' && m.chapterId === chapterId).at(-1)
      ?.data;

  /** Shows a chapter on its own, as opening it afresh does. */
  const open = async (id: number, progress: number) => {
    window.reader.setChapter({
      chapter: makeChapter(id, progress),
      novel: { id: 1, name: 'Novel' },
      html: `<p>Chapter ${id}</p>`,
      strings,
      nextChapterScreenVisible: false,
    });
    await settle();
  };

  return {
    window,
    posted,
    settle,
    chapterBox,
    positionIn,
    scrollTo,
    appendNext,
    savedFor,
    open,
    close: () => {
      expect(errors).toEqual([]);
    },
  };
};
