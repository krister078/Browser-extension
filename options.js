// Settings page: load, validate and save. Nothing is saved if any field is invalid.

const $ = (id) => document.getElementById(id);
const DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

function showMessage(text, isError) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'ok';
}

async function load() {
  let settings = DEFAULT_SETTINGS;
  try {
    settings = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  } catch {
    showMessage('Could not read your settings, showing the defaults.', true);
  }
  $('min-size').value = settings.minSizeMB;
  $('blocked').value = settings.blockedDomains.join('\n');
  $('show-hidden').checked = settings.showHidden;
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();

  // A number field reports "" for text like "abc", so check for empty too.
  const sizeText = $('min-size').value.trim();
  const minSizeMB = Number(sizeText);
  if (sizeText === '' || !Number.isInteger(minSizeMB) || minSizeMB < 0 || minSizeMB > 100000) {
    showMessage('Minimum size must be a whole number from 0 to 100000. Nothing was saved.', true);
    return;
  }

  const lines = $('blocked').value.split('\n').map((line) => line.trim().toLowerCase()).filter(Boolean);
  const invalid = lines.filter((line) => !DOMAIN.test(line));
  if (invalid.length) {
    showMessage(`Not valid domains: ${invalid.join(', ')}. Nothing was saved.`, true);
    return;
  }

  try {
    await chrome.storage.sync.set({ minSizeMB, blockedDomains: [...new Set(lines)], showHidden: $('show-hidden').checked });
    showMessage('Saved.', false);
  } catch (error) {
    showMessage('Could not save: ' + error.message, true);
  }
});

load();
