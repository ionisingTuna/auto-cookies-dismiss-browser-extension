# Auto Cookies Dismiss

A small, independent Chrome extension that handles common cookie banners. It tries an explicit rejection or essential-only choice first and never deliberately clicks accept. When there's no clear reject button, it can hide a recognised banner if it can do so without guessing how to unlock the page. Hiding is cosmetic: it does not save a consent decision, delete cookies, or stop trackers.

## Install in Chrome

1. Download or clone this repository and extract it if necessary.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Select **Load unpacked** and choose the folder containing `manifest.json`.
4. Reload any pages that were already open. Pin **Auto Cookies Dismiss** from the extensions menu for quick access.

The popup shows the total handled on this Chrome profile. Turn off **Dismiss banners on this site** to exclude the exact hostname. Existing local hides are undone for that site. Turning the extension off does not reverse a consent choice already saved by the website.

## Coverage and limits

The original, compact rules in `content.js` cover common layouts for OneTrust, Cookiebot, Quantcast Choice, Didomi, TrustArc and Osano, plus generic cookie banners that expose a clear choice. They inspect the main document only. Coverage depends on site customisations, button language and page layout. Unreadable iframe banners, closed shadow roots, ambiguous or gated flows, and Chrome-restricted pages are left alone. Some sites reject synthetic clicks. If a rejection click does not dismiss the banner, the extension leaves it visible for a manual choice.

For recognised overlays only, the extension may undo a scroll lock while hiding the banner. It does not try to remove fixed-body scroll traps or unknown modal locks. If any page misbehaves, disable the extension for that site and reload. Seeing no banner is not proof that a site honoured your privacy preferences.

The extension needs access to HTTP and HTTPS pages to find banners. It stores only disabled hostnames and a total count in Chrome's local extension storage. There are no cookies read by the extension, remote rules, analytics, dependencies or network calls. The website can still receive its own button click, as with a manual rejection.

## Report a site

Open an issue in this repository with the site's hostname, steps to reproduce, Chrome version and what you expected. If useful, add a redacted screenshot of the banner. Do not share private URLs, cookie values or personal details.

## Checks

Run `node --check content.js`, `node --check background.js` and `node --check popup.js`. The unpacked extension runs directly in Chrome without a build step. Run `node smoke-test.mjs` with Node.js 22 and a recent Chrome on Linux to test the sample consent layouts, per-site settings, counter and scroll restoration in a temporary browser profile. Set `CHROME` to the browser executable if it is not `google-chrome`.
