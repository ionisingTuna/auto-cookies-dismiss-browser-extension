'use strict';

/** @param {string} selector */
function element(selector) {
  const match = document.querySelector(selector);
  if (!match) throw new Error(`Missing popup element: ${selector}`);
  return match;
}
function toggle() {
  const input = element('#enabled');
  if (!(input instanceof HTMLInputElement)) throw new Error('Missing site toggle');
  return input;
}
const checkbox = toggle();
const site = element('#site');
const count = element('#count');
let hostname = '';
/** @type {string[]} */
let disabledSites = [];
const format = new Intl.NumberFormat();
element('#version').textContent = `v${chrome.runtime.getManifest().version}`;

/** @param {unknown} value */
function updateCount(value) {
  count.textContent = format.format(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0);
}
/** @param {unknown} value @returns {string[]} */
function siteList(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}
/** @param {unknown} value */
function updateSites(value) {
  disabledSites = siteList(value);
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
  const url = tab?.url ? new URL(tab.url) : null;
  if (url && (['http:', 'https:'].includes(url.protocol) && url.hostname !== 'chromewebstore.google.com' &&
      !(url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore')))) {
    hostname = url.hostname;
  } else if (!url && tab?.id !== undefined) {
    const siteName = await chrome.tabs.sendMessage(tab.id, { type: 'cookie-banner-site' }, { frameId: 0 }).catch(() => null);
    if (typeof siteName === 'string') hostname = siteName;
  }
  if (!hostname) {
    site.textContent = 'This page is not supported.';
    return;
  }
  updateSites(disabledSites);
  site.textContent = hostname;
  checkbox.disabled = false;
}

checkbox.addEventListener('change', async () => {
  if (!hostname) return;
  const enabled = checkbox.checked;
  checkbox.disabled = true;
  try {
    const { disabledSites: saved } = await chrome.storage.local.get('disabledSites');
    const current = siteList(saved);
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
