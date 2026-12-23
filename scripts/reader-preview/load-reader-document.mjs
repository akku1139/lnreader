import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUILDER = path.resolve(
  here,
  '../../src/screens/reader/utils/readerDocument.ts',
);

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
 * Loads the *production* reader document builder into Node.
 *
 * The types come off with `module.stripTypeScriptTypes` (Node 22.13+, the
 * floor in `engines`) and the result is imported from a data URL, so the
 * preview shares the app's builder with no build step and no dependency.
 * Node versions that import `.ts` by themselves are used as a fallback.
 */
export async function loadReaderDocument() {
  const strip = await import('node:module').then(
    module => module.stripTypeScriptTypes,
    () => undefined,
  );
  if (!strip || process.env.READER_PREVIEW_NATIVE_TS) {
    try {
      return await import(pathToFileURL(BUILDER).href);
    } catch (error) {
      if (error?.code !== 'ERR_UNKNOWN_FILE_EXTENSION') {
        throw error;
      }
    }
  }

  if (!strip) {
    throw new Error(
      'This Node cannot load the reader document builder; use Node 22.13 or newer.',
    );
  }
  const source = readFileSync(BUILDER, 'utf8');
  const javascript = strip(source, { mode: 'strip' });
  const url = `data:text/javascript;base64,${Buffer.from(javascript).toString(
    'base64',
  )}`;
  return await import(url);
}
