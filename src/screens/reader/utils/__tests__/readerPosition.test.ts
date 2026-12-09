import {
  HEIGHTS,
  PADDING_TOP,
  VIEWPORT,
  loadReader,
} from './readerLayoutHarness';

/** At most this much of a chapter may be lost to storing whole percents. */
const TOLERANCE = 0.005 + 1e-9;

describe('reader position save and restore', () => {
  it('measures a single chapter from where its text starts', async () => {
    const { window, chapterBox, close } = await loadReader();
    expect(window.reader.paddingTop).toBe(PADDING_TOP);
    expect(window.reader.chapterTop).toBe(chapterBox(1).top);
    expect(window.reader.chapterHeight).toBe(chapterBox(1).height);
    close();
  });

  it.each([5, 37, 50, 82, 99, 100])(
    'puts a single chapter back where %i percent of it was read',
    async percent => {
      const { window, scrollTo, savedFor, positionIn, open, close } =
        await loadReader();
      const bottomOfChapter = PADDING_TOP + HEIGHTS[1] - VIEWPORT.height;
      await scrollTo((bottomOfChapter * percent) / 100);
      const before = positionIn(1);
      const saved = savedFor(1)!;
      expect(saved).toBeDefined();

      await open(1, saved);

      expect(Math.abs(positionIn(1) - before)).toBeLessThanOrEqual(TOLERANCE);
      expect(window.scrollY).toBeGreaterThanOrEqual(0);
      close();
    },
  );

  it('does not count the chapter divider as part of the chapter below it', async () => {
    const { window, chapterBox, appendNext, close } = await loadReader();
    await appendNext();
    const { top, height } = chapterBox(2);
    await window.scrollTo({ top: top - 10 });
    window.continuousScroll.update();

    expect(window.reader.chapter.id).toBe(2);
    expect(window.reader.chapterTop).toBe(top);
    expect(window.reader.chapterHeight).toBe(height);
    close();
  });

  it('measures the current chapter correctly after the first chapters are trimmed', async () => {
    const { window, chapterBox, appendNext, scrollTo, close } =
      await loadReader();
    for (let i = 0; i < 3; i++) {
      await appendNext();
    }
    // Into chapter 4, which trims chapters 1 and 2 (one is kept behind).
    await scrollTo(chapterBox(4).top + 500);
    window.continuousScroll.trim();
    await scrollTo(window.scrollY);

    expect(window.reader.segments.map((s: any) => s.chapter.id)).toEqual([
      3, 4,
    ]);
    expect(window.reader.chapter.id).toBe(4);
    expect(window.reader.chapterTop).toBe(chapterBox(4).top);
    expect(window.reader.chapterHeight).toBe(chapterBox(4).height);
    close();
  });

  it.each([
    [0, 'with its first line at the top of the screen'],
    [45, 'in the middle'],
    [100, 'with its last line at the bottom of the screen'],
  ])(
    'keeps the position in an appended chapter scrolled %i percent through, when it is reopened alone (%s)',
    async (percent: number) => {
      const { window, chapterBox, appendNext, scrollTo, savedFor, open } =
        await loadReader();
      await appendNext();
      const { top, height } = chapterBox(2);
      await scrollTo(top + ((height - VIEWPORT.height) * percent) / 100);
      expect(window.reader.chapter.id).toBe(2);

      const saved = savedFor(2)!;
      const relative = (window.scrollY + VIEWPORT.height - top) / height;
      await open(2, saved);

      const reopened = chapterBox(2);
      const after =
        (window.scrollY + VIEWPORT.height - reopened.top) / reopened.height;
      expect(Math.abs(after - relative)).toBeLessThanOrEqual(TOLERANCE);
    },
  );

  it('keeps the position of a chapter that was reached after trimming', async () => {
    const { window, chapterBox, appendNext, scrollTo, savedFor, open } =
      await loadReader();
    for (let i = 0; i < 3; i++) {
      await appendNext();
    }
    const box = chapterBox(4);
    await scrollTo(box.top + box.height * 0.4);
    window.continuousScroll.trim();
    await scrollTo(window.scrollY);
    expect(window.reader.chapter.id).toBe(4);

    const trimmed = chapterBox(4);
    const relative =
      (window.scrollY + VIEWPORT.height - trimmed.top) / trimmed.height;
    const saved = savedFor(4)!;
    await open(4, saved);

    const reopened = chapterBox(4);
    const after =
      (window.scrollY + VIEWPORT.height - reopened.top) / reopened.height;
    expect(Math.abs(after - relative)).toBeLessThanOrEqual(TOLERANCE);
  });
});
