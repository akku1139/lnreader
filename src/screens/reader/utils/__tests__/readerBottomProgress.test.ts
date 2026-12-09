import {
  HEIGHTS,
  PADDING_TOP,
  VIEWPORT,
  loadReader,
} from './readerLayoutHarness';

/**
 * The seekbar has to read 100% once the page cannot scroll any further. The
 * browser stops at `scrollHeight - clientHeight`, which is not necessarily
 * `scrollHeight - innerHeight`, and a scroll position need not be a whole
 * number of pixels.
 */

const ENDING = 160;
const percentage = (window: any) =>
  window.document.getElementById('reader-percentage')?.textContent;

const scrollTo = async (
  window: any,
  settle: () => Promise<void>,
  top: number,
) => {
  window.scrollTo({ top });
  window.dispatchEvent(new window.Event('scroll'));
  await settle();
};

describe('reader progress at the bottom of the page', () => {
  it.each([
    ['innerHeight equals clientHeight', VIEWPORT.height],
    ['clientHeight is 1px taller than innerHeight', VIEWPORT.height + 1],
    ['clientHeight is 3px taller than innerHeight', VIEWPORT.height + 3],
  ])(
    'reads 100%% at the lowest scroll position when %s',
    async (_, clientHeight) => {
      const { window, settle, close } = await loadReader({
        clientHeight,
        endingHeight: ENDING,
      });
      const documentHeight = PADDING_TOP + HEIGHTS[1] + ENDING;

      await scrollTo(window, settle, Number.MAX_SAFE_INTEGER);

      expect(window.scrollY).toBe(documentHeight - clientHeight);
      expect(percentage(window)).toBe('100%');
      close();
    },
  );

  it('reads 100% when the lowest scroll position is a fraction of a pixel short', async () => {
    const { window, settle, close } = await loadReader({
      endingHeight: ENDING,
    });
    const lowest = PADDING_TOP + HEIGHTS[1] + ENDING - VIEWPORT.height;

    await scrollTo(window, settle, lowest - 0.4);

    expect(percentage(window)).toBe('100%');
    close();
  });

  it('does not read 100% while the page can still be scrolled a screenful', async () => {
    const { window, settle, close } = await loadReader({
      clientHeight: VIEWPORT.height + 1,
      endingHeight: ENDING,
    });
    const lowest = PADDING_TOP + HEIGHTS[1] + ENDING - VIEWPORT.height - 1;

    await scrollTo(window, settle, lowest - VIEWPORT.height);

    expect(percentage(window)).not.toBe('100%');
    close();
  });

  it('scrolls exactly to the lowest position when the seekbar is dragged to the end', async () => {
    const clientHeight = VIEWPORT.height + 2;
    const { window, settle, close } = await loadReader({
      clientHeight,
      endingHeight: ENDING,
    });
    const { document } = window;
    const documentHeight = PADDING_TOP + HEIGHTS[1] + ENDING;

    const slider = document.getElementById('scrollbar-slider')!;
    Object.defineProperty(slider, 'clientHeight', { value: 100 });
    const thumb = document.getElementById('scrollbar-thumb-wrapper')!;
    thumb.dispatchEvent(new window.Event('touchstart'));
    thumb.dispatchEvent(
      Object.assign(new window.Event('touchmove'), {
        changedTouches: [{ clientY: 100 }],
      }),
    );
    thumb.dispatchEvent(new window.Event('touchend'));
    await scrollTo(window, settle, window.scrollY);

    expect(window.scrollY).toBe(documentHeight - clientHeight);
    expect(percentage(window)).toBe('100%');
    close();
  });
});
