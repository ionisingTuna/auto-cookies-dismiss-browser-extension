'use strict';

let writes = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'cookie-banner-handled' || sender.id !== chrome.runtime.id ||
      !sender.tab || sender.frameId !== 0 || !/^https?:\/\//iu.test(sender.url ?? '')) return false;
  writes = writes.catch(() => {}).then(async () => {
    const { handledTotal } = await chrome.storage.local.get('handledTotal');
    const count = typeof handledTotal === 'number' && Number.isSafeInteger(handledTotal) && handledTotal >= 0 ? handledTotal : 0;
    await chrome.storage.local.set({ handledTotal: Math.min(count + 1, Number.MAX_SAFE_INTEGER) });
  });
  writes.then(() => respond(true), () => respond(false));
  return true;
});
