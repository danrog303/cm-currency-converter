# Cardmarket Currency Converter (Plasmo)

Manifest V3 extension for Chrome and Firefox that injects a content script on Cardmarket pages and rewrites prices using exchange rates from `https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/{currencyCode}`.

## Development

```
cd plasmo-extension
npm install
npm run dev
```

Load `build/chrome-mv3-dev` via `chrome://extensions` → Developer Mode → Load unpacked.

For Firefox, run `npm run dev:firefox` and load `build/firefox-mv3-dev/manifest.json` via `about:debugging#/runtime/this-firefox` → Load Temporary Add-on.

Production build commands:

```
npm run build
npm run package
npm run build:firefox
npm run package:firefox
```

The Firefox add-on ID (`manifest.overrides.firefox.browser_specific_settings.gecko.id` in `package.json`) must stay the same across releases. Plasmo leaves `browser_specific_settings` out of the Chrome build.

## Choosing the target currency

Click the extension icon to open the popup and pick your preferred currency. The selection is stored in `chrome.storage.sync`. Refresh open Cardmarket tabs after changing it to apply the new setting.






