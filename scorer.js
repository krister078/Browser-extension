// Pure ranking logic. No Chrome APIs here, so every rule can be read and tested on its own.
// Order of work: 1) is it a download link?  2) is it shady or too small?  3) give points.

const DEFAULT_SETTINGS = { minSizeMB: 50, blockedDomains: [], showHidden: true };

const FILE_EXTENSIONS = ['zip', 'rar', '7z', 'iso', 'mkv', 'mp4', 'avi', 'pdf', 'epub', 'mp3', 'flac', 'exe', 'msi', 'dmg', 'scr', 'bat'];
const SHORTENERS = ['bit.ly', 'tinyurl.com', 'adf.ly', 'ouo.io', 'shorte.st', 'linkvertise.com', 'shrinkme.io', 'exe.io', 'cutt.ly', 't.co'];
const REDIRECT_PARAMS = ['url', 'redirect', 'goto', 'out', 'link', 'target'];
const REDIRECT_PATH = /\/(out|go|redirect)\//i;
const FAKE_BUTTON_TEXT = /download now|fast download|direct download|start download|high speed|play now/i;
const DOUBLE_EXTENSION = /\.(mkv|mp4|avi|mp3|flac|pdf|epub|jpg|zip)\.(exe|msi|scr|bat)$/i;
const EXECUTABLE = /\.(exe|msi|scr|bat)$/i;
const MEDIA_NAME = /1080p|720p|2160p|x264|x265|bluray|s\d\de\d\d/i;
const DOWNLOAD_WORDS = /download|torrent|magnet/i;
// Words that appear everywhere and say nothing about which file the page is about.
const IGNORED_WORDS = ['the', 'and', 'for', 'of', 'to', 'download', 'torrent', 'magnet', 'free', 'file', 'www', 'com', 'org'];

// ---------- small helpers ----------

function parseUrl(href) {
  try {
    return new URL(href);
  } catch {
    return null;
  }
}

// "tracker.example.com" -> "example.com" (simple version: the last two parts)
function siteOf(hostname) {
  return hostname.split('.').slice(-2).join('.');
}

function hostMatches(hostname, domain) {
  return hostname === domain || hostname.endsWith('.' + domain);
}

function fileNameOf(url) {
  const last = url.pathname.split('/').filter(Boolean).pop() || '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last; // broken %-encoding: keep the raw text
  }
}

function linkType(url) {
  if (url.protocol === 'magnet:') return 'magnet';
  const name = fileNameOf(url).toLowerCase();
  if (name.endsWith('.torrent')) return 'torrent';
  if (FILE_EXTENSIONS.some((ext) => name.endsWith('.' + ext))) return 'file';
  return null;
}

// If the link is a "hop" such as /out?url=http://..., return the real destination.
function redirectTarget(url) {
  for (const param of REDIRECT_PARAMS) {
    const value = url.searchParams.get(param);
    if (value && /^https?:\/\//i.test(value)) return value;
  }
  return null;
}

// A magnet without a valid info-hash cannot download anything.
function magnetHash(url) {
  const match = /^urn:btih:([0-9a-f]{40}|[a-z2-7]{32})$/i.exec(url.searchParams.get('xt') || '');
  return match ? match[1].toLowerCase() : null;
}

// "Size: 1.4 GB" -> number of bytes, or null if the text has no size
function parseSize(text) {
  const match = /(\d+(?:[.,]\d+)*)\s*([KMGT])i?B\b/i.exec(text || '');
  if (!match) return null;
  let number = match[1];
  // "1,400" is a thousands separator, "1,4" is a decimal comma
  number = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(number) ? number.replace(/,/g, '') : number.replace(',', '.');
  const power = { K: 1, M: 2, G: 3, T: 4 }[match[2].toUpperCase()];
  const bytes = parseFloat(number) * 1024 ** power;
  return Number.isFinite(bytes) ? bytes : null;
}

function formatSize(bytes) {
  if (bytes === null) return 'size unknown';
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB';
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return (bytes / 1024).toFixed(0) + ' KB';
}

// Understands "Seeders: 120", "S: 120" and "120 seeders"
function parseSeeders(text) {
  const match = /(?:\bseed(?:er)?s?\b\s*[:=]?\s*|\bS\s*:\s*)(\d+)/i.exec(text) || /(\d+)\s*seed(?:er)?s?\b/i.exec(text);
  return match ? Number(match[1]) : 0;
}

function wordsOf(text) {
  const words = (text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return new Set(words.filter((w) => w.length >= 2 && !IGNORED_WORDS.includes(w)));
}

// ---------- step 1: turn a raw <a> into a candidate ----------

function toCandidate(raw, page) {
  const url = parseUrl(raw.href);
  if (!url || !['magnet:', 'http:', 'https:', 'file:'].includes(url.protocol)) return null;
  // A web page must not be able to point us at files on your computer.
  if (url.protocol === 'file:' && !page.url.startsWith('file:')) return null;

  const text = raw.text || '';
  const type = linkType(url);
  const target = url.protocol === 'magnet:' ? null : redirectTarget(url);
  const targetUrl = target ? parseUrl(target) : null;
  // Keep only links that are a download, or claim to be one.
  if (!type && !DOWNLOAD_WORDS.test(text) && !(targetUrl && linkType(targetUrl))) return null;

  const isMagnet = type === 'magnet';
  const magnetName = isMagnet ? url.searchParams.get('dn') : null;
  const fileName = isMagnet ? magnetName || '' : fileNameOf(url);
  const name = magnetName || (type === 'file' || type === 'torrent' ? fileName : '') || text || url.hostname || raw.href;

  const exactLength = isMagnet ? Number(url.searchParams.get('xl')) : 0;
  const size = exactLength > 0 ? exactLength : parseSize(text) ?? parseSize(raw.rowText);

  const hash = isMagnet ? magnetHash(url) : null;

  return {
    href: url.href,
    key: hash ? 'btih:' + hash : url.href, // used to merge duplicates
    url, type, hash, target, name, fileName, size, text,
    rowText: raw.rowText || '',
    rel: raw.rel || '',
  };
}

// ---------- step 2: hard filters. Returns the reason to hide, or null ----------

function hideReason(link, page, settings) {
  const { url, type } = link;
  const isMagnet = type === 'magnet';

  if (isMagnet && !link.hash) return 'Invalid magnet link (no valid info-hash)';
  if (DOUBLE_EXTENSION.test(link.fileName)) return 'Disguised program (double extension)';
  if (EXECUTABLE.test(link.fileName) && MEDIA_NAME.test(link.fileName + ' ' + link.text)) return 'Program pretending to be a video';
  if (/\bsponsored\b/i.test(link.rel)) return 'Marked as an advertisement';

  if (!isMagnet) {
    const host = url.hostname.toLowerCase();
    const blocked = settings.blockedDomains.find((domain) => hostMatches(host, domain));
    if (blocked) return 'Blocked by you: ' + blocked;
    const shortener = SHORTENERS.find((domain) => hostMatches(host, domain));
    if (shortener) return 'URL shortener: ' + shortener;
    if (link.target || REDIRECT_PATH.test(url.pathname)) return 'Redirect that hides the real destination';
    if (FAKE_BUTTON_TEXT.test(link.text) && siteOf(host) !== siteOf(page.host)) {
      return 'Fake "download" button leading to ' + (host || 'another site');
    }
    if (!type) return 'Not a file or torrent link';
  }

  if (link.size !== null && link.size < settings.minSizeMB * 1024 ** 2) return 'Too small: ' + formatSize(link.size);
  return null;
}

// ---------- step 3: points ----------

function scoreLink(link, page) {
  const reasons = [];
  let score = 0;
  const add = (points, why) => {
    score += points;
    reasons.push(`${why} +${points}`);
  };

  if (link.type === 'magnet') add(50, 'magnet');
  else if (link.type === 'torrent') add(40, '.torrent');
  else add(20, 'file');

  if (link.size >= 1024 ** 3) add(20, formatSize(link.size));
  else if (link.size >= 100 * 1024 ** 2) add(10, formatSize(link.size));

  const pageWords = wordsOf(page.title + ' ' + page.heading);
  const shared = [...wordsOf(link.name)].filter((word) => pageWords.has(word)).length;
  if (shared > 0) add(Math.min(shared * 2, 20), 'title match');

  if (link.type === 'magnet' || siteOf(link.url.hostname) === siteOf(page.host)) add(5, 'same site');

  const seeders = parseSeeders(link.rowText);
  if (seeders >= 10) add(Math.min(Math.floor(seeders / 10), 10), seeders + ' seeders');

  return { score, reasons };
}

// ---------- everything together ----------

// page = { url, host, title, heading }
function rankLinks(rawLinks, page, userSettings) {
  const settings = { ...DEFAULT_SETTINGS, ...userSettings };
  const good = [];
  const hidden = [];

  for (const raw of rawLinks) {
    const link = toCandidate(raw, page);
    if (!link) continue;
    const reason = hideReason(link, page, settings);
    if (reason) hidden.push({ ...link, reason });
    else good.push({ ...link, ...scoreLink(link, page) });
  }

  // Sort first, so that when duplicates are removed the best copy survives.
  good.sort((a, b) => b.score - a.score);
  const unique = (list) => {
    const seen = new Set();
    return list.filter((link) => !seen.has(link.key) && seen.add(link.key));
  };
  const ranked = unique(good);
  const goodKeys = new Set(ranked.map((link) => link.key));

  return {
    top: ranked.slice(0, 5),
    others: ranked.slice(5),
    hidden: unique(hidden).filter((link) => !goodKeys.has(link.key)),
  };
}

// Lets Node load this file for testing; ignored by the browser.
if (typeof module !== 'undefined') module.exports = { rankLinks, parseSize, parseSeeders };
