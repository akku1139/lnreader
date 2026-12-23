import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Loading the app's TypeScript in Node triggers two harmless warnings: the
// repo is not a `type: module` package, and type stripping is experimental.
// The preview is a developer tool, so keep its first output about itself.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  const name = String(
    (typeof warning === 'object' ? warning?.name : rest[0]) ?? '',
  );
  if (
    name === 'MODULE_TYPELESS_PACKAGE_JSON' ||
    name === 'ExperimentalWarning'
  ) {
    return;
  }
  emitWarning.call(process, warning, ...rest);
};

/**
 * Loads one of the app's pure TypeScript modules into Node.
 *
 * The types come off with `module.stripTypeScriptTypes` (Node 22.13+, the
 * floor in `engines`) and the result is imported from a data URL, so the
 * preview shares app code with no build step and no dependency. Node versions
 * that import `.ts` by themselves are used as a fallback. The module may only
 * have type imports: a data URL cannot resolve runtime imports.
 */
export async function loadTypeScriptModule(relativePath) {
  const file = path.resolve(here, relativePath);
  const strip = await import('node:module').then(
    module => module.stripTypeScriptTypes,
    () => undefined,
  );
  if (!strip || process.env.READER_PREVIEW_NATIVE_TS) {
    try {
      return await import(pathToFileURL(file).href);
    } catch (error) {
      if (error?.code !== 'ERR_UNKNOWN_FILE_EXTENSION') {
        throw error;
      }
    }
  }

  if (!strip) {
    throw new Error(
      'This Node cannot load the app TypeScript modules; use Node 22.13 or newer.',
    );
  }
  const source = readFileSync(file, 'utf8');
  const javascript = strip(source, { mode: 'strip' });
  const url = `data:text/javascript;base64,${Buffer.from(javascript).toString(
    'base64',
  )}`;
  return await import(url);
}

/** The production reader document builder. */
export const loadReaderDocument = () =>
  loadTypeScriptModule('../../src/screens/reader/utils/readerDocument.ts');

/** The production chapter markup preparation (CSS scoping). */
export const loadChapterStyles = () =>
  loadTypeScriptModule('../../src/screens/reader/utils/scopeChapterCss.ts');
