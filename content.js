// Runs inside the web page, only after you click the extension icon.
// It just collects data; all decisions are made in scorer.js.
// The value of the last expression is returned to the popup.
(() => {
  const MAX_LINKS = 2000;
  const clean = (text, max) => (text || '').replace(/\s+/g, ' ').trim().slice(0, max);

  const links = [...document.querySelectorAll('a[href]')].slice(0, MAX_LINKS).map((a) => {
    // The "row" around a link is where sites write the size and seeders.
    // A big box with many links is not a row: its numbers could belong to another link.
    const row = a.closest('tr, li, p, div');
    const rowText = row && row.querySelectorAll('a[href]').length <= 5 ? clean(row.innerText, 1000) : '';

    return {
      href: String(a.href), // String(): SVG links have an object here
      text: clean(a.innerText || a.title, 200),
      rel: a.getAttribute('rel') || '',
      rowText: rowText.length <= 300 ? rowText : '',
    };
  });

  return {
    page: {
      url: location.href,
      host: location.hostname,
      title: document.title,
      heading: clean(document.querySelector('h1')?.innerText, 200),
    },
    links,
  };
})();
