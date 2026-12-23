import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  chapters,
  fonts,
  generalSettings,
  novel,
  readerDirs,
  readerSettings,
  strings,
  theme,
} from './fixtures.mjs';
import {
  loadChapterStyles,
  loadReaderDocument,
} from './load-reader-document.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
/** Where the app serves the reader's own css/js/fonts from on Android. */
const readerAssets = path.join(repoRoot, 'assets', 'reader');
const previewDir = here;

const MIME_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.ttf', 'font/ttf'],
]);

const { buildReaderDocument } = await loadReaderDocument();
const { prepareChapterHtml } = await loadChapterStyles();

/** One preview tab's reader settings, so a document reload keeps them. */
const sessions = new Map();

const sessionState = body => ({
  readerSettings: { ...readerSettings, ...body?.readerSettings },
  generalSettings: { ...generalSettings, ...body?.generalSettings },
  customCSS: typeof body?.customCSS === 'string' ? body.customCSS : '',
  customJS: typeof body?.customJS === 'string' ? body.customJS : '',
  readerDir: readerDirs.includes(body?.readerDir) ? body.readerDir : 'ltr',
});

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
};

const sendJson = (res, body, status = 200) =>
  send(res, status, JSON.stringify(body), {
    'Content-Type': 'application/json; charset=utf-8',
  });

/** Serves one file from a directory, refusing anything outside it. */
const sendFile = (res, root, relative) => {
  const file = path.resolve(root, relative);
  if (
    !file.startsWith(`${root}${path.sep}`) ||
    !existsSync(file) ||
    !statSync(file).isFile()
  ) {
    return send(res, 404, 'Not found');
  }
  res.writeHead(200, {
    'Content-Type':
      MIME_TYPES.get(path.extname(file)) ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  createReadStream(file).pipe(res);
};

const readBody = req =>
  new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });

const chapterById = id => chapters.find(chapter => chapter.id === id);

/** A chapter row as the app's database holds it: no chapter text in it. */
const chapterRow = ({ html: _html, ...chapter }) => chapter;

const buildDocument = ({ session, chapter, progress }) => {
  const state = sessions.get(session) ?? sessionState();
  return buildReaderDocument({
    assetsUriPrefix: '/assets',
    fontsUriPrefix: '/assets/fonts',
    pluginDir: '/plugins/demo',
    readerDir: state.readerDir,
    statusBarHeight: 0,
    theme,
    readerSettings: state.readerSettings,
    generalSettings: state.generalSettings,
    novel,
    chapter: { ...chapterRow(chapter), progress },
    chapterName: chapter.name,
    // The app runs the chapter through sanitize-html first; the preview keeps
    // the fixtures as they are and applies the same preparation that follows.
    chapterHtml: prepareChapterHtml(chapter.html),
    strings,
    nextChapterScreenVisible: false,
    batteryLevel: 1,
    debug: false,
    customCSS: state.customCSS,
    customJS: state.customJS,
    // The WebView injects `window.ReactNativeWebView` natively; the preview
    // has to supply it before core.js runs.
    bridgeScript:
      '<script src="/preview/bridge.js"></script><script src="/preview/reader-shim.js"></script>',
  });
};

const handle = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const { pathname } = url;

  if (req.method === 'GET' && pathname === '/') {
    return sendFile(res, previewDir, 'preview.html');
  }

  if (req.method === 'GET' && pathname === '/api/meta') {
    return sendJson(res, {
      novel,
      strings,
      chapters: chapters.map(chapterRow),
      fonts,
      readerDirs,
      defaults: { readerSettings, generalSettings, theme },
    });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/chapter/')) {
    const chapter = chapterById(Number(pathname.slice('/api/chapter/'.length)));
    if (!chapter) {
      return sendJson(res, { error: 'unknown chapter' }, 404);
    }
    return sendJson(res, {
      chapter: chapterRow(chapter),
      html: prepareChapterHtml(chapter.html),
    });
  }

  if (req.method === 'POST' && pathname === '/api/session') {
    const id = Math.random().toString(36).slice(2, 10);
    sessions.set(id, sessionState(await readBody(req)));
    return sendJson(res, { id });
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/session/')) {
    const id = pathname.slice('/api/session/'.length);
    if (!sessions.has(id)) {
      return sendJson(res, { error: 'unknown session' }, 404);
    }
    sessions.set(id, sessionState(await readBody(req)));
    return sendJson(res, { id });
  }

  if (req.method === 'GET' && pathname === '/reader') {
    const chapter = chapterById(Number(url.searchParams.get('chapter') ?? 1));
    if (!chapter) {
      return send(res, 404, 'Unknown chapter');
    }
    const progress = Number(url.searchParams.get('progress') ?? 0);
    return send(
      res,
      200,
      buildDocument({
        session: url.searchParams.get('session') ?? '',
        chapter,
        progress: Number.isFinite(progress) ? progress : 0,
      }),
      { 'Content-Type': 'text/html; charset=utf-8' },
    );
  }

  if (req.method === 'GET' && pathname.startsWith('/preview/')) {
    return sendFile(res, previewDir, pathname.slice('/preview/'.length));
  }

  if (req.method === 'GET' && pathname.startsWith('/assets/')) {
    return sendFile(res, readerAssets, pathname.slice('/assets/'.length));
  }

  // The reader asks for the plugin's own custom.css/js; a plugin that ships
  // neither still points at these URLs.
  if (
    req.method === 'GET' &&
    /^\/plugins\/[^/]+\/(custom\.css|custom\.js)$/.test(pathname)
  ) {
    return send(
      res,
      200,
      pathname.endsWith('.css') ? '' : '/* plugin custom.js */',
      {
        'Content-Type': pathname.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : 'text/javascript; charset=utf-8',
      },
    );
  }

  return send(res, 404, 'Not found');
};

const port = Number(
  process.argv.includes('--port')
    ? process.argv[process.argv.indexOf('--port') + 1]
    : (process.env.PORT ?? 5173),
);
const host = process.env.HOST ?? '127.0.0.1';

const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    console.error(error);
    if (!res.headersSent) {
      send(res, 500, String(error?.stack ?? error));
    }
  });
});

server.listen(port, host, () => {
  console.log(
    `LNReader reader preview: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/`,
  );
  console.log(
    `serving ${path.relative(repoRoot, readerAssets)} at /assets (production reader JS/CSS)`,
  );
});
