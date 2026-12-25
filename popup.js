'use strict';

const checkbox = document.querySelector('#enabled');
const site = document.querySelector('#site');
const count = document.querySelector('#count');
let hostname;
let disabledSites = [];
const format = new Intl.NumberFormat();
document.querySelector('#version').textContent = `v${chrome.runtime.getManifest().version}`;

function updateCount(value) {
  count.textContent = format.format(Number.isSafeInteger(value) && value >= 0 ? value : 0);
}
function updateSites(value) {
  disabledSites = Array.isArray(value) ? value : [];
  if (hostname) checkbox.checked = !disabledSites.includes(hostname);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.handledTotal) updateCount(changes.handledTotal.newValue);
  if (changes.disabledSites) updateSites(changes.disabledSites.newValue);
});

async function initialise() {
  const settings = await chrome.storage.local.get(['handledTotal', 'disabledSites']);
  updateCount(settings.handledTotal);
  updateSites(settings.disabledSites);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url && new URL(tab.url);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.hostname === 'chromewebstore.google.com' ||
      (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'))) {
    site.textContent = 'This page is not supported.';
    return;
  }
  hostname = url.hostname;
  updateSites(disabledSites);
  site.textContent = hostname;
  checkbox.disabled = false;
}

checkbox.addEventListener('change', async () => {
  const enabled = checkbox.checked;
  checkbox.disabled = true;
  try {
    const { disabledSites: saved } = await chrome.storage.local.get('disabledSites');
    const current = Array.isArray(saved) ? saved : [];
    await chrome.storage.local.set({ disabledSites: enabled ? current.filter(item => item !== hostname) : [...new Set([...current, hostname])] });
    site.textContent = `${enabled ? 'On' : 'Off'} for ${hostname}`;
  } catch {
    checkbox.checked = !enabled;
    site.textContent = 'Could not save that change. Try again.';
  } finally {
    checkbox.disabled = false;
  }
});

initialise().catch(() => { site.textContent = 'Could not read this tab.'; });
