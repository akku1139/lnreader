/*
 * Stands in for the WebView's native `window.ReactNativeWebView` object.
 * Loaded before core.js, like the real bridge exists before any page script.
 *
 * `postMessage` takes the same JSON string the app receives and hands it to
 * the preview page, which answers the way the app does (next/prev chapter,
 * infinite scroll, progress saving).
 */
(() => {
  const send = message => {
    window.parent.postMessage(
      { source: 'lnreader-preview', kind: 'message', message },
      window.location.origin,
    );
  };

  window.ReactNativeWebView = { postMessage: send };

  // The app receives these on `onMessage`; surfacing them here makes a missing
  // bridge obvious instead of silently swallowing the reader's posts.
  send(JSON.stringify({ type: 'preview-ready', data: window.location.href }));
})();
