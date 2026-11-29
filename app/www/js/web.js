/* Only for the web version (iPhone, or any browser). The Android app has its own bridge and skips all of this. */
(function () {
  'use strict';
  if (window.Native) return;
  // opens without a connection, and updates itself when the published files change
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => { /* still works online */ });
  // ask the browser not to clear what the person has saved when space runs low
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
