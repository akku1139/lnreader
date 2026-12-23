/*
 * Drives the preview: stands in for the app around the reader document.
 *
 * The reader document itself is built by the app's own builder (served at
 * /reader), so everything here mirrors the app: settings are pushed into the
 * page by evaluating `reader.readerSettings.val = ...` (what `injectJavaScript`
 * does), chapters swap with `reader.setChapter`, infinite scroll answers with
 * `continuousScroll.append`, and `postMessage` traffic is handled the way the
 * app handles it.
 */

const THEMES = {
  dark: { theme: '#292832', textColor: '#CCCCCC' },
  light: { theme: '#f5f5fa', textColor: '#111111' },
  white: { theme: '#ffffff', textColor: '#000000' },
  sepia: { theme: '#F7DFC6', textColor: '#593100' },
  black: { theme: '#000000', textColor: '#FFFFFFB3' },
};

const $ = id => document.getElementById(id);
const iframe = $('reader');

const state = {
  meta: null,
  sessionId: null,
  readerSettings: null,
  generalSettings: null,
  customCSS: '',
  customJS: '',
  readerDir: 'ltr',
  themeName: 'dark',
  /** Saved progress by chapter id, what the app keeps in the database. */
  progress: new Map(),
  currentChapterId: 1,
  logLines: 0,
};

/** Mirrors `serializeForScript`: `</script>` in chapter text must not end one. */
const serialize = value => JSON.stringify(value).replace(/</g, '\\u003c');

const log = (direction, text) => {
  const item = document.createElement('li');
  item.dataset.direction = direction;
  item.textContent = `${new Date().toLocaleTimeString()} ${direction === 'to-reader' ? '→' : '←'} ${text}`;
  const list = $('log');
  list.appendChild(item);
  if (++state.logLines > 400) {
    list.removeChild(list.firstChild);
    state.logLines = 400;
  }
  list.scrollTop = list.scrollHeight;
};

const chapterIndex = id =>
  state.meta.chapters.findIndex(chapter => chapter.id === id);

const adjacentChapters = id => {
  const index = chapterIndex(id);
  return {
    prevChapter: index > 0 ? state.meta.chapters[index - 1] : undefined,
    nextChapter:
      index >= 0 && index + 1 < state.meta.chapters.length
        ? state.meta.chapters[index + 1]
        : undefined,
  };
};

const chapterStrings = chapter => ({
  ...state.meta.strings,
  finished: `Finished: ${chapter.name}`,
});

const payloadFor = (chapter, html, progress = 0) => ({
  chapter: { ...chapter, progress },
  novel: state.meta.novel,
  html,
  strings: chapterStrings(chapter),
  nextChapterScreenVisible: false,
});

const readerWindow = () => {
  try {
    return iframe.contentWindow;
  } catch {
    return null;
  }
};

/** What the app's `injectJavaScript` does: run a script inside the page. */
const inject = script => {
  const win = readerWindow();
  if (!win) {
    return;
  }
  log('to-reader', script.replace(/\s+/g, ' ').slice(0, 240));
  try {
    win.eval(script);
  } catch (error) {
    log('to-reader', `error: ${error.message}`);
  }
};

const syncSession = async () => {
  if (!state.sessionId) {
    return;
  }
  await fetch(`/api/session/${state.sessionId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      readerSettings: state.readerSettings,
      generalSettings: state.generalSettings,
      customCSS: state.customCSS,
      customJS: state.customJS,
      readerDir: state.readerDir,
    }),
  });
};

const loadDocument = async () => {
  await syncSession();
  const progress = state.progress.get(state.currentChapterId) ?? 0;
  $('open-progress').value = String(progress);
  const url = `/reader?session=${encodeURIComponent(
    state.sessionId ?? '',
  )}&chapter=${state.currentChapterId}&progress=${progress}`;
  log('to-reader', `load ${url}`);
  iframe.src = url;
};

const pushSettings = async () => {
  inject(
    `reader.readerSettings.val = ${serialize(state.readerSettings)}; true;`,
  );
  inject(
    `reader.generalSettings.val = ${serialize(state.generalSettings)}; true;`,
  );
  await syncSession();
};

const pushAdjacentChapters = chapterId => {
  const { nextChapter, prevChapter } = adjacentChapters(chapterId);
  inject(
    `window.reader?.setAdjacentChapters?.(${serialize({
      nextChapter,
      prevChapter,
      strings: {
        finished: `Finished: ${state.meta.chapters[chapterIndex(chapterId)].name}`,
        nextChapter: nextChapter ? `Next: ${nextChapter.name}` : undefined,
      },
    })}); true;`,
  );
};

const fetchChapter = async id => {
  const response = await fetch(`/api/chapter/${id}`);
  if (!response.ok) {
    throw new Error(`chapter ${id}: ${response.status}`);
  }
  return response.json();
};

/** Swaps a chapter into the loaded document, like the app's setChapter. */
const swapChapter = async id => {
  try {
    const { chapter, html } = await fetchChapter(id);
    state.currentChapterId = id;
    inject(
      `window.reader?.setChapter?.(${serialize(
        payloadFor(chapter, html, state.progress.get(id) ?? 0),
      )}); true;`,
    );
    $('open-progress').value = String(state.progress.get(id) ?? 0);
    $('chapter').value = String(id);
  } catch (error) {
    log('to-reader', `swap failed: ${error.message}`);
  }
};

/** Answers infinite scrolling's request for the chapter after `chapterId`. */
const appendChapterAfter = async afterChapterId => {
  const { nextChapter } = adjacentChapters(afterChapterId);
  if (!nextChapter) {
    inject(
      `window.continuousScroll?.end?.(${JSON.stringify(afterChapterId)}); true;`,
    );
    return;
  }
  try {
    const { chapter, html } = await fetchChapter(nextChapter.id);
    inject(
      `window.continuousScroll?.append?.(${serialize({
        afterChapterId,
        chapter,
        html,
      })}); true;`,
    );
  } catch (error) {
    inject(
      `window.continuousScroll?.fail?.(${JSON.stringify(
        afterChapterId,
      )}, ${JSON.stringify(`preview: ${error.message}`)}); true;`,
    );
  }
};

let swapTimeout;

const handleMessage = async message => {
  log('from-reader', JSON.stringify(message));
  switch (message.type) {
    case 'save':
      if (typeof message.chapterId === 'number') {
        // The app caps what the page reports (`useChapter.saveProgress`).
        state.progress.set(message.chapterId, Math.min(100, message.data));
      }
      break;
    case 'next': {
      const { nextChapter } = adjacentChapters(state.currentChapterId);
      if (nextChapter) {
        await swapChapter(nextChapter.id);
      }
      break;
    }
    case 'prev': {
      const { prevChapter } = adjacentChapters(state.currentChapterId);
      if (prevChapter) {
        await swapChapter(prevChapter.id);
      }
      break;
    }
    case 'continuous-next':
      await appendChapterAfter(message.chapterId);
      break;
    case 'chapter-change':
      if (typeof message.chapterId === 'number') {
        state.currentChapterId = message.chapterId;
        $('chapter').value = String(message.chapterId);
        $('open-progress').value = String(
          state.progress.get(message.chapterId) ?? 0,
        );
        pushAdjacentChapters(message.chapterId);
      }
      break;
    case 'chapter-shown':
      clearTimeout(swapTimeout);
      pushAdjacentChapters(message.chapterId);
      break;
    case 'chapter-swap-failed':
      // The app reloads the page when a swap cannot be shown.
      await loadDocument();
      break;
    default:
      break;
  }
};

window.addEventListener('message', event => {
  if (event.origin !== window.location.origin) {
    return;
  }
  const data = event.data;
  if (!data || data.source !== 'lnreader-preview' || data.kind !== 'message') {
    return;
  }
  let message;
  try {
    message = JSON.parse(data.message);
  } catch {
    return;
  }
  handleMessage(message).catch(error =>
    log('from-reader', `handler error: ${error.message}`),
  );
});

iframe.addEventListener('load', () => {
  // The app pushes the adjacent chapters once the page has reported itself
  // loaded (onLoadEnd).
  const win = readerWindow();
  const chapterId = win?.reader?.chapter?.id;
  if (chapterId !== undefined) {
    pushAdjacentChapters(chapterId);
  }
});

const readStats = () => {
  const win = readerWindow();
  if (!win || !win.reader || !win.document) {
    return null;
  }
  try {
    const doc = win.document;
    const reader = win.reader;
    const chapter = reader.chapter;
    const scroller = doc.scrollingElement ?? doc.documentElement;
    let storage;
    try {
      win.localStorage.setItem('lnreader-preview-probe', '1');
      win.localStorage.removeItem('lnreader-preview-probe');
      storage = 'available';
    } catch (error) {
      storage = `throws ${error.name}`;
    }
    return {
      chapterId: chapter.id,
      chapterName: chapter.name,
      chapterProgress: chapter.progress,
      saved: state.progress.get(chapter.id),
      seekbarPercent: doc.getElementById('scrollbar-percentage')?.textContent,
      page: win.pageReader?.page?.val,
      totalPages: win.pageReader?.totalPages?.val,
      scrollY: Math.round(win.scrollY),
      scrollHeight: scroller.scrollHeight,
      clientHeight: win.innerHeight,
      fontSize: win.getComputedStyle(doc.body).fontSize,
      fontFamily: win.getComputedStyle(doc.body).fontFamily,
      segments: reader.segments?.length,
      origin: win.location.origin,
      secure: win.isSecureContext,
      storage,
    };
  } catch (error) {
    return { error: error.message };
  }
};

const setStat = (label, value) => {
  const span = document.createElement('span');
  const strong = document.createElement('b');
  strong.textContent = label;
  span.append(strong, ` ${value ?? '—'}`);
  return span;
};

const renderStats = () => {
  const stats = readStats();
  const target = $('stats');
  target.textContent = '';
  if (!stats) {
    target.appendChild(setStat('reader', 'not loaded'));
    return;
  }
  if (stats.error) {
    target.appendChild(setStat('reader', `error: ${stats.error}`));
    return;
  }
  const entries = [
    ['chapter', `${stats.chapterId} (${stats.chapterName})`],
    ['page.progress', stats.chapterProgress],
    ['saved', stats.saved ?? '—'],
    ['seekbar', stats.seekbarPercent],
    ['page', `${stats.page ?? '—'} / ${stats.totalPages ?? '—'}`],
    ['scrollY', stats.scrollY],
    ['scrollHeight', stats.scrollHeight],
    ['viewport', stats.clientHeight],
    ['font', `${stats.fontSize} ${stats.fontFamily}`],
    ['segments', stats.segments],
    ['origin', `${stats.origin} secure=${stats.secure}`],
    ['localStorage', stats.storage],
  ];
  for (const [label, value] of entries) {
    target.appendChild(setStat(label, value));
  }
};

const buildControls = () => {
  const chapterSelect = $('chapter');
  for (const chapter of state.meta.chapters) {
    const option = document.createElement('option');
    option.value = String(chapter.id);
    option.textContent = `${chapter.id}. ${chapter.name}`;
    chapterSelect.appendChild(option);
  }
  chapterSelect.value = String(state.currentChapterId);

  const fontSelect = $('font-family');
  for (const font of state.meta.fonts) {
    const option = document.createElement('option');
    option.value = font.fontFamily;
    option.textContent = font.name;
    fontSelect.appendChild(option);
  }
  fontSelect.value = state.readerSettings.fontFamily;

  const settings = state.readerSettings;
  $('text-size').value = settings.textSize;
  $('line-height').value = settings.lineHeight;
  $('padding').value = settings.padding;
  $('text-align').value = settings.textAlign;
  $('theme').value = state.themeName;
  $('reader-dir').value = state.readerDir;

  const general = state.generalSettings;
  $('page-reader').checked = general.pageReader;
  $('no-animation').checked = general.pageReaderDisableAnimation;
  $('infinite-scroll').checked = general.infiniteScroll;
  $('vertical-seekbar').checked = general.verticalSeekbar;
  $('swipe').checked = general.swipeGestures;
  $('tap-to-scroll').checked = general.tapToScroll;

  $('custom-css').value = state.customCSS;
  $('custom-js').value = state.customJS;

  renderValueLabels();
};

const renderValueLabels = () => {
  $('text-size-value').textContent = `${state.readerSettings.textSize}px`;
  $('line-height-value').textContent = state.readerSettings.lineHeight;
  $('padding-value').textContent = `${state.readerSettings.padding}px`;
};

const onSetting = async (mutate, { reload = false } = {}) => {
  mutate();
  renderValueLabels();
  if (reload) {
    await loadDocument();
  } else {
    await pushSettings();
  }
};

const wireControls = () => {
  $('chapter').addEventListener('change', event => {
    state.currentChapterId = Number(event.target.value);
    loadDocument();
  });

  $('open-chapter').addEventListener('click', () => {
    state.currentChapterId = Number($('chapter').value);
    state.progress.set(
      state.currentChapterId,
      Number($('open-progress').value) || 0,
    );
    loadDocument();
  });

  $('reload').addEventListener('click', () => loadDocument());
  $('clear-log').addEventListener('click', () => {
    $('log').textContent = '';
    state.logLines = 0;
  });

  for (const [id, key] of [
    ['page-reader', 'pageReader'],
    ['no-animation', 'pageReaderDisableAnimation'],
    ['infinite-scroll', 'infiniteScroll'],
    ['vertical-seekbar', 'verticalSeekbar'],
    ['swipe', 'swipeGestures'],
    ['tap-to-scroll', 'tapToScroll'],
  ]) {
    $(id).addEventListener('change', event => {
      state.generalSettings[key] = event.target.checked;
      pushSettings();
    });
  }

  $('text-size').addEventListener('input', event => {
    state.readerSettings.textSize = Number(event.target.value);
    onSetting(() => {}, { reload: false });
  });
  $('line-height').addEventListener('input', event => {
    state.readerSettings.lineHeight = Number(event.target.value);
    onSetting(() => {}, { reload: false });
  });
  $('padding').addEventListener('input', event => {
    state.readerSettings.padding = Number(event.target.value);
    onSetting(() => {}, { reload: false });
  });
  $('text-align').addEventListener('change', event => {
    state.readerSettings.textAlign = event.target.value;
    onSetting(() => {}, { reload: false });
  });
  $('font-family').addEventListener('change', event => {
    state.readerSettings.fontFamily = event.target.value;
    onSetting(() => {}, { reload: false });
  });
  $('theme').addEventListener('change', event => {
    state.themeName = event.target.value;
    Object.assign(state.readerSettings, THEMES[state.themeName]);
    // The document bakes its background into the page, so reload like the app.
    onSetting(() => {}, { reload: true });
  });
  $('reader-dir').addEventListener('change', event => {
    state.readerDir = event.target.value;
    onSetting(() => {}, { reload: true });
  });
  $('apply-custom-code').addEventListener('click', () => {
    state.customCSS = $('custom-css').value;
    state.customJS = $('custom-js').value;
    // Custom code is part of the document the app builds, so this reloads.
    loadDocument();
  });
};

const init = async () => {
  const meta = await (await fetch('/api/meta')).json();
  state.meta = meta;
  state.readerSettings = structuredClone(meta.defaults.readerSettings);
  state.generalSettings = structuredClone(meta.defaults.generalSettings);
  state.currentChapterId = meta.chapters[0]?.id ?? 1;

  const session = await (
    await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        readerSettings: state.readerSettings,
        generalSettings: state.generalSettings,
        customCSS: state.customCSS,
        customJS: state.customJS,
        readerDir: state.readerDir,
      }),
    })
  ).json();
  state.sessionId = session.id;

  buildControls();
  wireControls();
  await loadDocument();
  setInterval(renderStats, 400);
  renderStats();
};

init().catch(error => {
  document.body.textContent = `Preview failed to start: ${error.message}`;
});

// Handy from the browser console and for scripted checks: the preview state
// the app keeps in its database and settings (progress by chapter, settings,
// session id).
window.__lnpreview = state;
