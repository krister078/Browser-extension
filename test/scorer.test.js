// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { rankLinks, parseSize, parseSeeders } = require('../scorer.js');

const page = { url: 'https://example.org/ubuntu', host: 'example.org', title: 'Ubuntu 24.04 Desktop', heading: '' };
const magnet = (digit, name, bytes) => ({ href: `magnet:?xt=urn:btih:${digit.repeat(40)}&dn=${name}&xl=${bytes}`, text: name });
const link = (href, text = '', extra = {}) => ({ href, text, ...extra });
const GB = 1024 ** 3;

// The reason a single link is hidden, or undefined if it is not hidden.
const reasonFor = (raw, settings) => rankLinks([raw], page, settings).hidden[0]?.reason;

test('reads sizes and seeders from row text', () => {
  assert.strictEqual(parseSize('Size: 1.5 GB'), 1.5 * GB);
  assert.strictEqual(parseSize('1,5 GiB'), 1.5 * GB);
  assert.strictEqual(parseSize('1,400 MB'), 1400 * 1024 ** 2);
  assert.strictEqual(parseSize('no size here'), null);
  assert.strictEqual(parseSeeders('Seeders: 120'), 120);
  assert.strictEqual(parseSeeders('S: 7'), 7);
  assert.strictEqual(parseSeeders('S01E02 1080p'), 0);
});

test('hides each kind of bad link with a reason', () => {
  assert.match(reasonFor(link('magnet:?xt=urn:btih:broken')), /Invalid magnet/);
  assert.match(reasonFor(link('https://example.org/a.zip', '2 MB')), /Too small/);
  assert.match(reasonFor(link('https://bit.ly/x', 'Download')), /shortener/);
  assert.match(reasonFor(link('https://ads.net/out?url=https%3A%2F%2Fevil.net%2Fa.exe', 'Mirror')), /Redirect/);
  assert.match(reasonFor(link('https://ads.net/setup.exe', 'FAST DOWNLOAD')), /Fake/);
  assert.match(reasonFor(link('https://example.org/film.mkv.exe')), /double extension/);
  assert.match(reasonFor(link('https://example.org/Show.S01E02.exe')), /pretending/);
  assert.match(reasonFor(link('https://example.org/a.zip', '', { rel: 'sponsored' })), /advertisement/);
  assert.match(reasonFor(link('https://cdn.bad.com/a.zip'), { blockedDomains: ['bad.com'] }), /Blocked/);
});

test('ignores ordinary links, unsafe protocols and broken URLs', () => {
  const result = rankLinks(
    [link('https://example.org/about', 'About'), link('javascript:alert(1)', 'download'), link('not a url'), link('file:///c:/a.zip')],
    page,
  );
  assert.deepStrictEqual(result, { top: [], others: [], hidden: [] });
});

test('minimum size 0 turns the size filter off', () => {
  assert.strictEqual(reasonFor(link('https://example.org/a.zip', '2 MB'), { minSizeMB: 0 }), undefined);
});

test('best match is first, only 5 are on top, duplicates are merged', () => {
  const links = [
    magnet('a', 'Other+thing', GB),
    magnet('b', 'Ubuntu+24.04+Desktop', 5 * GB),
    magnet('b', 'Ubuntu+24.04+Desktop', 5 * GB),
    ...['1', '2', '3', '4', '5'].map((n) => link(`https://example.org/part${n}.zip`)),
  ];
  const { top, others } = rankLinks(links, page);
  assert.strictEqual(top[0].name, 'Ubuntu 24.04 Desktop');
  assert.strictEqual(top.length, 5);
  assert.strictEqual(others.length, 2);
});
