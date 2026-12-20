# cm-currency-converter  
![License badge](https://shields.io/github/license/danrog303/cm-currency-converter)
![Author badge](https://img.shields.io/badge/author-danrog303-informational)
[![CI/CD status](https://img.shields.io/github/actions/workflow/status/danrog303/cm-currency-converter/delivery.yml?branch=main&event=push&label=ci%2Fcd&logo=github)](https://github.com/danrog303/cm-currency-converter/actions/workflows/delivery.yml)
> Browser extension for converting item prices on Cardmarket.com

## ℹ️ What is this project?
**cm-currency-converter** (in short ccc) is a browser extension that enables price conversion on https://cardmarket.com. By default, the website displays prices only in Euros, but with the use of the extension, it is possible to convert prices to any currency of your choice.

## 🖥️ How to use the extension?
1. Install [Node.js 20+](https://nodejs.org/) and clone this repository.
2. Enter the `plasmo-extension` directory and install dependencies:
   ```
   cd plasmo-extension
   npm install
   npm run dev
   ```
3. Open `chrome://extensions`, enable **Developer Mode** and click **Load unpacked**.
4. Select the `build/chrome-mv3-dev` directory that was generated in step 2.

Use `npm run build` for a production build and `npm run package` to create the zip file that can be uploaded to the Chrome Web Store.

### Firefox

1. Run `npm run dev:firefox` in the `plasmo-extension` directory.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on...**.
3. Select the `manifest.json` file in the `build/firefox-mv3-dev` directory.

Use `npm run build:firefox` for a production build and `npm run package:firefox` to create `build/firefox-mv3-prod.zip`, which can be uploaded to [addons.mozilla.org](https://addons.mozilla.org/developers/). The Firefox add-on ID is `cm-currency-converter@danrog303` (set in `browser_specific_settings` in `package.json`). Do not change it after the first AMO release. Because the code is bundled, AMO asks for the source code and build instructions with each upload: attach a zip of the `plasmo-extension` directory without `node_modules`, `build` and `.plasmo`, and point to this section.

After loading the extension, click its toolbar icon to open the popup and choose your target currency. Refresh open Cardmarket tabs once you save the new setting.

The extension boots with EUR → PLN but you can change the target currency at any moment via the popup (the choice is stored in `chrome.storage.sync`).

## 🏗 Project structure
The project consists of two parts:
1. **plasmo-extension**:  
   - Manifest V3 extension for Chrome and Firefox built with Plasmo. It injects a content script on Cardmarket pages, fetches exchange rates from **api-lambda**, and replaces prices in the DOM
2. **api-lambda**:  
   - AWS Lambda function that retrieves currency exchange rates from https://exchangerate-api.com and caches the result in a DynamoDB table
   - [Example production API response for USD](https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/USD)

## ⚒️ Continuous delivery

The workflow also builds the Firefox package and uploads it as the `firefox-extension` artifact. Submitting it to addons.mozilla.org is manual.

When a newer extension version is ready, the workflow cancels any older version still under review before uploading the new package. If the upload fails, the earlier review stays cancelled. An approved version awaiting manual publication blocks a newer submission.

Configure these repository variables before the first deployment.

| Variable | Value |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | IAM role ARN for the existing SAM stack and artifact bucket |
| `CWS_WORKLOAD_IDENTITY_PROVIDER` | Full Google Cloud Workload Identity Provider resource name |
| `CWS_SERVICE_ACCOUNT` | Google Cloud service account email authorized in the Chrome Web Store Developer Dashboard |
| `CWS_PUBLISHER_ID` | Chrome Web Store publisher ID |
| `CWS_EXTENSION_ID` | Chrome Web Store ID of the existing extension |

### Exchange Rates API key

The Lambda reads its https://exchangerate-api.com key at runtime from the SSM Parameter Store SecureString parameter `/currency-conversion/exchange-rates-api-key` (encrypted with the AWS managed `aws/ssm` key). Create it once in `eu-central-1` before the first deployment, and use the same command with `--overwrite` to rotate the key:

```bash
aws ssm put-parameter --region eu-central-1 --type SecureString --name /currency-conversion/exchange-rates-api-key --value '<your-api-key>'
```

A different parameter name can be passed with the `ExchangeRatesApiKeyParameterName` stack parameter (without the leading slash).

## 🖼️ Screenshots
![img](https://github.com/deru303/lab6/assets/82843647/4adf8425-a548-462e-b2b9-ce11301a304e)

## 📝 Contributions guidelines

1. When creating a new PR, please remember to always apply the correct label(s).
2. This project follows semantic versioning. Always bump `package.json` versions whenever the source code or any dependency changes.
