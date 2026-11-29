// The popup: asks the page for its links, ranks them and shows the result.
// All page text is inserted with textContent, never innerHTML, so a page cannot inject code here.

const $ = (id) => document.getElementById(id);
const ICONS = { magnet: '🧲', torrent: '📄', file: '📦' };
let tabId = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, onClick) {
  const node = el('button', '', label);
  node.addEventListener('click', onClick);
  return node;
}

// Send a message to background.js and throw if it reports a problem.
async function send(message) {
  const answer = await chrome.runtime.sendMessage(message);
  if (!answer?.ok) throw new Error(answer?.error || 'No answer from the extension');
}

async function copyLink(link) {
  try {
    await navigator.clipboard.writeText(link.href);
    await send({ type: 'copy', url: link.href, name: link.name });
    $('status').textContent = 'Link copied.';
  } catch (error) {
    $('status').textContent = 'Copy failed: ' + error.message;
  }
}

async function openLink(link) {
  const isMagnet = link.type === 'magnet';
  try {
    await send({ type: isMagnet ? 'openMagnet' : 'download', url: link.href, name: link.name, tabId });
    $('status').textContent = isMagnet ? 'Sent to your torrent program.' : 'Download started.';
  } catch (error) {
    $('status').textContent = (isMagnet ? 'Could not open the magnet: ' : 'Download failed: ') + error.message;
  }
}

function resultItem(link, withWhy) {
  const item = el('li');
  item.title = link.href; // hover to see where it really goes
  item.append(
    el('div', 'name', `${ICONS[link.type]} ${link.name}`),
    el('div', 'info', `${formatSize(link.size)} · score ${link.score}`),
  );
  if (withWhy) item.append(el('div', 'info', 'Why? ' + link.reasons.join(' · ')));

  const actions = el('div', 'actions');
  actions.append(
    button('Copy', () => copyLink(link)),
    button(link.type === 'magnet' ? 'Open' : 'Download', () => openLink(link)),
  );
  item.append(actions);
  return item;
}

// Hidden links get no buttons on purpose.
function hiddenItem(link) {
  const item = el('li');
  item.title = link.href;
  item.append(el('div', 'name', link.name), el('div', 'reason', link.reason), el('div', 'info', link.href.slice(0, 120)));
  return item;
}

function fillBox(boxId, listId, title, items) {
  const box = $(boxId);
  box.hidden = items.length === 0;
  box.querySelector('summary').textContent = `${title} (${items.length})`;
  $(listId).replaceChildren(...items);
}

async function loadSettings() {
  try {
    return await chrome.storage.sync.get(DEFAULT_SETTINGS);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

async function scan() {
  $('status').textContent = 'Scanning…';
  $('top').replaceChildren();
  fillBox('others-box', 'others', 'Other links', []);
  fillBox('hidden-box', 'hidden', 'Hidden', []);

  let data;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab.id;
    const [injection] = await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    data = injection.result;
    if (!data) throw new Error('No data');
  } catch {
    $('status').textContent = 'This page can\'t be scanned (browser pages and the Web Store are off limits). For local files, enable "Allow access to file URLs".';
    return;
  }

  const settings = await loadSettings();
  const { top, others, hidden } = rankLinks(data.links, data.page, settings);

  $('host').textContent = data.page.host || 'Local file';
  $('top').replaceChildren(...top.map((link) => resultItem(link, true)));
  fillBox('others-box', 'others', 'Other links', others.map((link) => resultItem(link, false)));
  fillBox('hidden-box', 'hidden', 'Hidden', settings.showHidden ? hidden.map(hiddenItem) : []);
  $('status').textContent = top.length ? '' : 'No download links found on this page.';

  // The badge is cosmetic, so a failure here is ignored.
  send({ type: 'scanDone', tabId, count: top.length + others.length }).catch(() => {});
}

async function showHistory() {
  let history = [];
  try {
    ({ history = [] } = await chrome.storage.local.get('history'));
  } catch {
    $('status').textContent = 'Could not read the history.';
  }
  const items = history.map((entry) => {
    const item = el('li');
    item.title = entry.url;
    const actions = el('div', 'actions');
    actions.append(button('Copy', () => copyLink({ href: entry.url, name: entry.name })));
    item.append(el('div', 'name', entry.name), el('div', 'info', new Date(entry.time).toLocaleString()), actions);
    return item;
  });
  $('history-list').replaceChildren(...(items.length ? items : [el('li', 'info', 'Nothing here yet.')]));
  $('clear-history').hidden = items.length === 0;
}

function showTab(name) {
  $('status').textContent = '';
  for (const tab of ['results', 'history']) {
    $(tab).hidden = tab !== name;
    $('tab-' + tab).classList.toggle('active', tab === name);
  }
  if (name === 'history') showHistory();
}

$('tab-results').addEventListener('click', () => showTab('results'));
$('tab-history').addEventListener('click', () => showTab('history'));
$('rescan').addEventListener('click', () => { showTab('results'); scan(); });
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('clear-history').addEventListener('click', async () => {
  await chrome.storage.local.remove('history');
  showHistory();
});

scan();
