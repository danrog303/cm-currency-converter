# Cardmarket Currency Converter (Plasmo)

Manifest V3 extension for Chrome, Firefox and Firefox for Android that injects a content script on Cardmarket pages and rewrites prices using exchange rates from `https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/{currencyCode}`.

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

Firefox settings live in `manifest.overrides.firefox.browser_specific_settings` in `package.json`, because Plasmo keeps only the `gecko` key of a top-level `browser_specific_settings` and drops empty objects. The add-on ID (`gecko.id`) must stay the same across releases. `gecko_android` makes AMO list the add-on for Firefox for Android; its `strict_min_version` is 142.0, the first Android version that supports `data_collection_permissions`. The Chrome build has no `browser_specific_settings`.

## Choosing the target currency

Click the extension icon to open the popup and pick your preferred currency. The selection is stored in `chrome.storage.sync`. Refresh open Cardmarket tabs after saving to apply the new setting.






