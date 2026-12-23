/*
 * Preview-only stand-in for Android's WebView asset origin.
 *
 * The production reader loads its bundled fonts from
 * `file:///android_asset/fonts/<family>.ttf`, a URL only the app can serve.
 * The preview serves the same files from `/assets/fonts/`, so the runtime font
 * swap in core.js is pointed there. Nothing else about the font loading path
 * changes: the same FontFace is loaded, added to document.fonts and re-runs
 * the page calculation.
 */
(() => {
  const ANDROID_FONTS = 'file:///android_asset/fonts/';
  const servedFonts = new URL('/assets/fonts/', window.location.href).href;
  const NativeFontFace = window.FontFace;

  if (typeof NativeFontFace !== 'function') {
    return;
  }

  window.FontFace = class extends NativeFontFace {
    constructor(family, source, descriptors) {
      super(
        family,
        typeof source === 'string'
          ? source.replace(ANDROID_FONTS, servedFonts)
          : source,
        descriptors,
      );
    }
  };
})();
