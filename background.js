// Service worker: does the work that must not depend on the popup staying open
// (badge, downloads, opening magnets, saving history).

const HISTORY_LIMIT = 30;
const ALLOWED_PROTOCOLS = ['magnet:', 'http:', 'https:', 'file:'];

function isSafeUrl(href) {
  try {
    return ALLOWED_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

async function addHistory({ url, name }) {
  const { history = [] } = await chrome.storage.local.get('history');
  const rest = history.filter((item) => item.url !== url);
  rest.unshift({ url, name, time: Date.now() });
  await chrome.storage.local.set({ history: rest.slice(0, HISTORY_LIMIT) });
}

// Message types: scanDone, copy, download, openMagnet
async function handle(message) {
  if (message.type === 'scanDone') {
    await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
    await chrome.action.setBadgeText({ tabId: message.tabId, text: message.count ? String(message.count) : '' });
    return;
  }

  if (!isSafeUrl(message.url)) throw new Error('Invalid link');

  if (message.type === 'download') {
    await chrome.downloads.download({ url: message.url });
  } else if (message.type === 'openMagnet') {
    // The browser hands magnet: links to the installed torrent program.
    await chrome.tabs.update(message.tabId, { url: message.url });
  }

  // Reached only if the action above did not fail.
  await addHistory(message);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message).then(
    () => sendResponse({ ok: true }),
    (error) => sendResponse({ ok: false, error: error.message }),
  );
  return true; // keep the channel open for the async answer
});
