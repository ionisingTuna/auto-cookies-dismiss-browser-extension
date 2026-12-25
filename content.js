(() => {
  'use strict';

  /** @typedef {{name: string, root: string, reject?: string, overlay?: string, preferences?: string, generic?: boolean}} Rule */
  /** @typedef {Map<HTMLElement, Map<string, {old: [string, string], value: string}>>} StyleMap */

  // Only match controls inside their own banner. Preference centres are not banners.
  /** @type {Rule[]} */
  const frameworks = [
    { name: 'OneTrust', root: '#onetrust-banner-sdk', reject: '#onetrust-reject-all-handler', overlay: '#onetrust-consent-sdk .onetrust-pc-dark-filter', preferences: '#onetrust-pc-sdk' },
    { name: 'Cookiebot', root: '#CybotCookiebotDialog', reject: '#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyButtonAcceptNecessary', overlay: '#CybotCookiebotDialogBodyUnderlay' },
    { name: 'Quantcast Choice', root: '.qc-cmp2-container .qc-cmp2-summary', overlay: '.qc-cmp2-container .qc-cmp2-overlay' },
    { name: 'Didomi', root: '#didomi-notice', reject: '#didomi-notice-disagree-button', overlay: '#didomi-popup .didomi-popup-backdrop', preferences: '#didomi-preferences' },
    { name: 'TrustArc', root: '#truste-consent-track, #truste-consent-content' },
    { name: 'Osano', root: '.osano-cm-dialog', reject: '.osano-cm-deny', overlay: '.osano-cm-window .osano-cm-dialog-overlay' },
    { name: 'Generic', root: '#cookie-banner, #cookie-consent, #cookie-notice, .cookie-banner, .cookie-consent-banner, [data-cookie-banner]', generic: true },
  ];
  const candidates = frameworks.map(rule => rule.root).join(',');
  const controls = 'button, input[type="button"], [role="button"]';
  const dialogs = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const cookieText = /\b(?:cookies?|tracking|consent|datenschutz|einwilligung|consentement|consenso|consentimiento)\b/iu;
  const gate = /subscribe to (?:continue|read)|subscription (?:required|only)|paywall|sign in to continue|log in to (?:continue|read)|age verification|are you over|consent (?:or|and) pay|pay or consent|pur[- ]abo|ohne werbung (?:lesen|weiter)|payer pour continuer|accepter ou payer/iu;
  const rejects = new Set([
    'reject all cookies', 'reject all', 'reject optional cookies', 'reject non-essential cookies',
    'decline all', 'decline all cookies', 'only necessary cookies', 'necessary cookies only',
    'use necessary cookies only', 'only essential cookies', 'essential cookies only', 'deny all',
    'alle ablehnen', 'nur notwendige cookies', 'nur notwendige akzeptieren', 'nur essenzielle cookies',
    'tout refuser', 'refuser tout', 'uniquement les cookies nécessaires', 'rechazar todo',
    'solo cookies necesarias', 'rifiuta tutti', 'rifiuta tutto', 'solo cookie necessari',
    'alles weigeren', 'alleen noodzakelijke cookies', 'recusar todos', 'odrzuć wszystkie',
  ]);
  const shortRejects = new Set(['reject', 'decline', 'deny', 'no thanks', 'ablehnen', 'refuser', 'rechazar', 'rifiuta', 'afwijzen']);
  const choices = /accept|allow|agree|consent|preferences|manage|settings|reject|decline|necessary|essential|akzeptieren|einstellungen|ablehnen|accepter|refuser|preferencias|rechazar|accetta|rifiuta/iu;
  /** @type {StyleMap} */
  const blockedStyle = new Map();
  /** @type {StyleMap} */
  const hidden = new Map();
  /** @type {WeakSet<Element>} */
  const attempted = new WeakSet();
  /** @type {WeakMap<Element, number>} */
  const seen = new WeakMap();
  /** @type {WeakSet<Element>} */
  const counted = new WeakSet();
  /** @type {Map<Element, {at: number, check: number}>} */
  const pending = new Map();
  let enabled = false;
  let timer = 0;
  let revision = 0;
  const hostname = location.hostname;

  /** @param {Element | null | undefined} element */
  function visible(element) {
    if (!element?.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight;
  }

  /** @param {Element} control */
  function textOf(control) {
    return (control.getAttribute('aria-label') || (control instanceof HTMLInputElement && control.value) || control.textContent || '')
      .normalize('NFKC').trim().replace(/\s+/gu, ' ').replace(/[.!]+$/u, '').toLowerCase();
  }

  /** @param {Element} control */
  function safeControl(control) {
    if (!visible(control)) return false;
    const rect = control.getBoundingClientRect();
    const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
    const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
    if (!control.contains(document.elementFromPoint(x, y))) return false;
    const nonSubmit = (control instanceof HTMLButtonElement || control instanceof HTMLInputElement) && control.type === 'button';
    return !control.matches(':disabled, [aria-disabled="true"], a, [download]') &&
      !control.closest('a') && (!control.closest('form') || nonSubmit) &&
      (!(control instanceof HTMLButtonElement || control instanceof HTMLInputElement) || !control.form || nonSubmit);
  }

  /** @param {HTMLElement} root
   * @param {Rule} rule */
  function rejectButton(root, rule) {
    if (rule.reject) {
      for (const control of root.querySelectorAll(rule.reject)) {
        if (!(control instanceof HTMLElement) || !control.matches(controls) || !safeControl(control)) continue;
        const label = textOf(control);
        if (rejects.has(label) || shortRejects.has(label)) return control;
      }
    }
    for (const control of root.querySelectorAll(controls)) {
      if (!(control instanceof HTMLElement) || !safeControl(control)) continue;
      const label = textOf(control);
      if (rejects.has(label) || (!rule.generic && shortRejects.has(label))) return control;
    }
    return null;
  }

  /** @param {Element} element */
  function floating(element) {
    return ['fixed', 'sticky'].includes(getComputedStyle(element).position);
  }

  /** @param {HTMLElement} root
   * @param {Element | null | undefined} overlay */
  function unrelatedModal(root, overlay) {
    return [...document.querySelectorAll(dialogs)].some(other =>
      other !== root && other !== overlay && !root.contains(other) && !other.contains(root) && visible(other) &&
      (other.matches('dialog[open], [aria-modal="true"]') || floating(other)));
  }

  /** @param {HTMLElement} element
   * @param {StyleMap} map
   * @param {string} property
   * @param {string} value */
  function recordStyle(element, map, property, value) {
    /** @type {[string, string]} */
    const old = [element.style.getPropertyValue(property), element.style.getPropertyPriority(property)];
    element.style.setProperty(property, value, 'important');
    const properties = map.get(element) ?? new Map();
    properties.set(property, { old, value });
    map.set(element, properties);
  }

  /** @param {StyleMap} map */
  function restoreStyles(map) {
    for (const [element, properties] of map) {
      for (const [property, { old: [value, priority], value: applied }] of properties) {
        // Do not revert a site's own newer change.
        if (element.style.getPropertyValue(property) !== applied || element.style.getPropertyPriority(property) !== 'important') continue;
        if (value) element.style.setProperty(property, value, priority);
        else element.style.removeProperty(property);
      }
    }
    map.clear();
  }

  function scrollLocks() {
    return [document.documentElement, document.body].filter(element =>
      ['hidden', 'clip'].includes(getComputedStyle(element).overflowY) && element.scrollHeight > innerHeight);
  }

  /** @param {Element} root */
  function count(root) {
    if (counted.has(root)) return;
    counted.add(root);
    chrome.runtime.sendMessage({ type: 'cookie-banner-handled' }).catch(() => {});
  }

  /** @param {HTMLElement} root
   * @param {Rule} rule
   * @param {string} words */
  function hide(root, rule, words) {
    const overlay = rule.overlay ? [...document.querySelectorAll(rule.overlay)].find(element => element instanceof HTMLElement && visible(element)) : null;
    if ((!floating(root) && !overlay) || root.contains(document.querySelector('main')) ||
        root.querySelector('iframe, form, dialog[open]') || root.matches('dialog[open]') ||
        !cookieText.test(words) || ![...root.querySelectorAll(controls)].some(button => visible(button) && choices.test(textOf(button))) ||
        unrelatedModal(root, overlay) || document.querySelector('main[inert], body > [inert]')) return;
    // Never guess how to unlock fixed-body scroll traps or a generic modal.
    const locks = scrollLocks();
    if (getComputedStyle(document.body).position === 'fixed' ||
        ((!overlay || rule.generic) && (locks.length || root.matches(dialogs)))) return;
    const overlays = overlay instanceof HTMLElement && !overlay.contains(root) && !root.contains(overlay) ? [overlay] : [];
    for (const element of [root, ...overlays]) recordStyle(element, hidden, 'display', 'none');
    for (const element of locks) recordStyle(element, blockedStyle, 'overflow-y', 'auto');
    count(root);
  }

  function scan() {
    timer = 0;
    if (!enabled) return;
    for (const element of hidden.keys()) if (!element.isConnected) hidden.delete(element);
    if (blockedStyle.size && [...document.querySelectorAll(dialogs)].some(visible)) restoreStyles(blockedStyle);
    for (const rule of frameworks) {
      for (const root of document.querySelectorAll(rule.root)) {
        if (!(root instanceof HTMLElement) || !visible(root) || attempted.has(root) || hidden.has(root)) continue;
        if (rule.generic && frameworks.some(other => !other.generic && (root.closest(other.root) || root.querySelector(other.root)))) continue;
        if (rule.preferences && [...document.querySelectorAll(rule.preferences)].some(visible)) continue;
        const words = (root.innerText || '').slice(0, 6000);
        if (gate.test(words) || (rule.generic && !cookieText.test(words))) continue;
        // A framed or otherwise unrecognised consent flow is left for the user.
        if (root.querySelector('iframe')) continue;
        const button = rejectButton(root, rule);
        if (button) {
          attempted.add(root);
          button.click();
          if (!visible(root)) {
            count(root);
            continue;
          }
          const check = setInterval(() => {
            const start = pending.get(root);
            if (!start || !enabled || !visible(root) || performance.now() - start.at > 3000) {
              clearInterval(check);
              pending.delete(root);
              if (enabled && !visible(root)) count(root);
            }
          }, 150);
          pending.set(root, { at: performance.now(), check });
        } else {
          const firstSeen = seen.get(root) ?? performance.now();
          seen.set(root, firstSeen);
          if (performance.now() - firstSeen < 750) {
            if (!timer) timer = setTimeout(scan, 750);
          } else {
            hide(root, rule, words);
          }
        }
      }
    }
  }

  function queue() {
    if (enabled && !timer) timer = setTimeout(scan, 180);
  }

  // Watch late banners and SPA changes, batching work instead of polling the page.
  const observer = new MutationObserver(records => {
    if (blockedStyle.size || records.some(record => {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      return target?.closest(candidates) || target?.querySelector(candidates);
    })) queue();
  });
  /** @param {unknown} disabled */
  function apply(disabled) {
    enabled = !Array.isArray(disabled) || !disabled.includes(hostname);
    if (enabled) {
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'id', 'style', 'hidden', 'inert', 'open', 'aria-hidden', 'aria-modal', 'aria-label', 'disabled', 'data-cookie-banner'] });
      queue();
    } else {
      observer.disconnect();
      clearTimeout(timer);
      timer = 0;
      for (const { check } of pending.values()) clearInterval(check);
      pending.clear();
      restoreStyles(blockedStyle);
      restoreStyles(hidden);
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'cookie-banner-site' || sender.id !== chrome.runtime.id ||
        sender.url !== chrome.runtime.getURL('popup.html')) return false;
    respond(hostname);
    return false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.disabledSites) {
      revision++;
      apply(changes.disabledSites.newValue);
    }
  });
  chrome.storage.local.get('disabledSites').then(settings => {
    if (!revision) apply(settings.disabledSites);
  }).catch(() => {});
})();
