import {
  HEIGHTS,
  PADDING_TOP,
  VIEWPORT,
  loadReader,
} from './readerLayoutHarness';

/**
 * The percentage shown in the reader is how far through the scrollable range
 * of the chapter the reader is: 0% with the chapter's first line at the top of
 * the screen, 100% once the screen cannot go any further through it. It is not
 * the value saved to restore the position, which is measured at the bottom of
 * the screen.
 */

const ENDING = 160;
const percentage = (window: any) =>
  window.document.getElementById('reader-percentage')?.textContent;

describe('reader progress display', () => {
  it('reads 0% with the first line of the chapter at the top of the screen', async () => {
    const { window, scrollTo, settle, close } = await loadReader({
      endingHeight: ENDING,
    });

    await scrollTo(PADDING_TOP);
    await settle();

    expect(percentage(window)).toBe('0%');
    close();
  });

  it('reads the share of the scrollable range that has been scrolled', async () => {
    const { window, scrollTo, settle, close } = await loadReader({
      endingHeight: ENDING,
    });
    const range = HEIGHTS[1] + ENDING - VIEWPORT.height;

    await scrollTo(PADDING_TOP + range / 2);
    await settle();
    expect(percentage(window)).toBe('50%');

    await scrollTo(PADDING_TOP + range);
    await settle();
    expect(percentage(window)).toBe('100%');
    close();
  });

  it('does not change what is saved to restore the position', async () => {
    const { scrollTo, savedFor, close } = await loadReader({
      endingHeight: ENDING,
    });

    await scrollTo(PADDING_TOP);

    // The bottom of the screen is a screenful into the chapter.
    expect(savedFor(1)).toBe(Math.round((VIEWPORT.height / HEIGHTS[1]) * 100));
    close();
  });

  it('measures an appended chapter between its own first line and its end', async () => {
    const { window, chapterBox, appendNext, scrollTo, settle, close } =
      await loadReader({ endingHeight: ENDING });
    await appendNext();
    await appendNext();
    const { top, height } = chapterBox(2);

    await scrollTo(top);
    await settle();
    expect(window.reader.chapter.id).toBe(2);
    expect(percentage(window)).toBe('0%');

    await scrollTo(top + height - VIEWPORT.height);
    await settle();
    expect(window.reader.chapter.id).toBe(2);
    expect(percentage(window)).toBe('100%');
    close();
  });

  it('reads 100% for a chapter that fits on the screen', async () => {
    const { window, open, settle, close } = await loadReader();

    await open(6, 0);
    await settle();

    expect(percentage(window)).toBe('100%');
    close();
  });

  it.each([0, 0.25, 0.5, 0.75, 1])(
    'scrolls to where dragging the seekbar to %f says, and shows the same percentage',
    async ratio => {
      const { window, settle, close } = await loadReader({
        endingHeight: ENDING,
      });
      const { document } = window;
      const range = HEIGHTS[1] + ENDING - VIEWPORT.height;

      const slider = document.getElementById('scrollbar-slider')!;
      Object.defineProperty(slider, 'clientHeight', { value: 100 });
      const thumb = document.getElementById('scrollbar-thumb-wrapper')!;
      thumb.dispatchEvent(new window.Event('touchstart'));
      thumb.dispatchEvent(
        Object.assign(new window.Event('touchmove'), {
          changedTouches: [{ clientY: ratio * 100 }],
        }),
      );
      thumb.dispatchEvent(new window.Event('touchend'));
      window.dispatchEvent(new window.Event('scroll'));
      await settle();

      expect(window.scrollY).toBe(PADDING_TOP + range * ratio);
      expect(percentage(window)).toBe(`${ratio * 100}%`);
      close();
    },
  );
});
