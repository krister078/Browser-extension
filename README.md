# Link Harvester

A Chrome / Edge extension (Manifest V3). Download pages are full of tiny files, fake "Download" buttons and ad redirects. Click the icon and the extension shows the **5 links most likely to be the one you want**, and explains why.

Plain JavaScript: no libraries, no build step.

## Install

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## How it works

| File | Role |
|---|---|
| `popup.js` | Interface. Injects `content.js`, ranks the result and shows it |
| `content.js` | Runs in the page and collects the links |
| `scorer.js` | All filtering and scoring rules |
| `background.js` | Service worker: badge, downloads, magnets, history |
| `options.js` | Settings page with input validation |

The popup talks to the background worker with `chrome.runtime.sendMessage`. Settings are kept in `chrome.storage.sync`, history (last 30) in `chrome.storage.local`.

## Rules

**Which links count:** magnet links, `.torrent` files, common file types, and links that claim to be a download.

**Hidden, with the reason shown:**

| Rule | Why |
|---|---|
| Magnet without a valid info-hash | It cannot work |
| Smaller than the minimum (default 50 MB) | Usually junk. Unknown size is not hidden |
| URL shortener (bit.ly, ouo.io, …) | Hides the destination, usually shows ads |
| Redirect (`?url=http…`, `/out/`, `/go/`, `/redirect/`) | Hides the real destination |
| "Fast download" style text leading to another site | Typical fake ad button |
| `film.mkv.exe`, or a program named like a video | Typical malware trick |
| `rel="sponsored"` or a domain you blocked | Advertisement or unwanted |
| Claims to be a download but is not a file or torrent | Nothing to download |

**Points for the rest:**

| Rule | Points |
|---|---|
| Magnet / `.torrent` / other file | 50 / 40 / 20 |
| Size at least 1 GB / at least 100 MB | 20 / 10 |
| Each word shared with the page title | 2 (max 20) |
| Magnet, or same site as the page | 5 |
| Every 10 seeders | 1 (max 10) |

## Permissions

| Permission | Why it is needed |
|---|---|
| `activeTab` | Read the current page only after you click the icon |
| `scripting` | Inject `content.js` at that moment |
| `storage` | Settings and history |
| `downloads` | Start file downloads |

There are no host permissions, so the extension cannot read pages in the background. It sends nothing over the network by itself.

## Limitations

These are guesses from simple rules, **not a virus check**. A link in the top 5 can still be unsafe.

- Sizes and seeders are read from the text next to the link, so an unusual page layout can hide them.
- "Same site" compares the last two parts of the address, which is imprecise for addresses such as `co.uk`.
- The redirect rule can hide an honest link whose address contains `/go/` or `/out/`.
- Small files such as books or songs are hidden by default; set the minimum size to 0 for those.
- Links created only by a click handler (not a normal `<a href>`) are not found.

## Testing

- Rules: `node --test`
- In the browser: run `python -m http.server 8000` in this folder and open `http://localhost:8000/test/test-page.html`. The top result should be the Ubuntu 24.04 Desktop magnet and every link under "must be hidden" should be in **Hidden**.
