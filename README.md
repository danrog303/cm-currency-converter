# cm-currency-converter  
![License badge](https://shields.io/github/license/danrog303/cm-currency-converter)
![Author badge](https://img.shields.io/badge/author-danrog303-informational)
[![CI/CD status](https://img.shields.io/github/actions/workflow/status/danrog303/cm-currency-converter/delivery.yml?branch=main&event=push&label=ci%2Fcd&logo=github)](https://github.com/danrog303/cm-currency-converter/actions/workflows/delivery.yml)
> Browser extension for converting item prices on Cardmarket.com

## ℹ️ What is this project?
**cm-currency-converter** (in short ccc) is a browser extension that enables price conversion on https://cardmarket.com. By default, the website displays prices only in Euros, but with the use of the extension, it is possible to convert prices to the currency of your choice.

## 💽 Download

- Chrome: [download from Chrome Web Store](https://chromewebstore.google.com/detail/cardmarket-currency-conve/canfideoigpoaajnmkamhnicogbealop)
- Firefox: *TBD*
- Microsoft Edge: [download from Edge Addons](https://microsoftedge.microsoft.com/addons/detail/cardmarket-currency-conve/liaoiaghbcnbpociogkphdeecgleieii)
- Opera: *TBD*

## ✨ Features
- Converts Euro prices on Cardmarket to your currency automatically, including content loaded after the page opens.
- Shows the original Euro price in a tooltip when you hover over or tap a converted price.
- Keeps the Euro price next to the converted one in the shopping cart.
- Guesses your currency on install from the browser time zone and languages (currency can also be adjusted in the extension popup).
- Needs only the `storage` permission and sends nothing but the currency code.
- Works in Chrome, Firefox (including Firefox for Android), Opera and Edge.

## 🖥️ How to build the extension?

### Development build

1. Install [Node.js 22+](https://nodejs.org/) and [pnpm 10+](https://pnpm.io/installation).
2. Clone this repository.
2. Enter the `plasmo-extension` directory and install dependencies:
   ```
   cd plasmo-extension
   pnpm install
   pnpm dev
   ```
3. Open `chrome://extensions`, enable **Developer Mode** and click **Load unpacked**.
4. Select the `build/chrome-mv3-dev` directory that was generated in step 2.

### Official build

| Browser | Build                | Package                |
| ------- | -------------------- | ---------------------- |
| Chrome  | `pnpm build`         | `pnpm package`         |
| Firefox | `pnpm build:firefox` | `pnpm package:firefox` |
| Opera   | `pnpm build:opera`   | `pnpm package:opera`   |
| Edge    | `pnpm build:edge`    | `pnpm package:edge`    |

## 🏗 Project structure
The project consists of two parts:
1. **plasmo-extension**:  
   Manifest V3 extension for Chrome and Firefox built with Plasmo. It injects a content script on Cardmarket pages, fetches exchange rates from **api-lambda**, and replaces prices in the DOM
2. **api-lambda**:  
   AWS Lambda function that retrieves currency exchange rates from https://exchangerate-api.com and caches the result in a DynamoDB table

## ⚒️ Continuous delivery

On every push to `main`, the workflow deploys the API, then submits the extension to the Chrome Web Store, addons.mozilla.org (AMO) and Edge Add-ons. A store gets a version only if it is newer than the one already there. Packages for all four browsers are kept as workflow artifacts. Opera is not submitted automatically due to lack of public API.

| Name | Type | Value |
| --- | --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | variable | IAM role for the SAM stack and artifact bucket |
| `CWS_WORKLOAD_IDENTITY_PROVIDER` | variable | Google Cloud Workload Identity Provider resource name |
| `CWS_SERVICE_ACCOUNT` | variable | Service account authorized in the Chrome Web Store dashboard |
| `CWS_PUBLISHER_ID` | variable | Chrome Web Store publisher ID |
| `CWS_EXTENSION_ID` | variable | Chrome Web Store extension ID |
| `EDGE_PRODUCT_ID` | variable | Partner Center product ID |
| `EDGE_CRX_ID` | variable | Edge Add-ons extension ID |
| `AMO_JWT_ISSUER` | secret | [AMO API key](https://addons.mozilla.org/developers/addon/api/key/) |
| `AMO_JWT_SECRET` | secret | AMO API secret |
| `EDGE_CLIENT_ID` | secret | Edge Add-ons API client ID |
| `EDGE_API_KEY` | secret | Edge Add-ons API key |

## 🔑 API key

The Lambda reads its https://exchangerate-api.com key at runtime from the SSM Parameter Store SecureString parameter `/currency-conversion/exchange-rates-api-key`. Create it once in `eu-central-1` before the first deployment, and use the same command with `--overwrite` to rotate the key:

```bash
aws ssm put-parameter --region eu-central-1 --type SecureString --name /currency-conversion/exchange-rates-api-key --value '<your-api-key>'
```

## 🖼️ Screenshots
![img](https://github.com/deru303/lab6/assets/82843647/4adf8425-a548-462e-b2b9-ce11301a304e)

## 📝 Contributions guidelines

1. When creating a new PR or a new issue, please remember to always apply the correct label(s).
2. This project follows semantic versioning. Always bump `package.json` versions whenever the source code or any dependency changes.
