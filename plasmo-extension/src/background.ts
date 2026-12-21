import { buildCurrencySettings } from "./types/currency"
import { detectCurrencyCode } from "./utils/currency-detection"
import { hasStoredCurrencySettings, writeCurrencySettings } from "./utils/storage"

// On a fresh install, the target currency is guessed from the browser's time zone and languages
// and saved like a choice made in the popup. Updates keep what the user already has, and so does
// an install where browser sync already brought a currency from another device.
const saveDetectedCurrency = async () => {
  const hasStoredSettings = await hasStoredCurrencySettings()
  if (hasStoredSettings) {
    return
  }

  const detectedSettings = buildCurrencySettings(detectCurrencyCode())
  await writeCurrencySettings(detectedSettings)
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason !== chrome.runtime.OnInstalledReason.INSTALL) {
    return
  }

  saveDetectedCurrency().catch((error) => {
    console.error("[CCC] Failed to save the detected currency", error)
  })
})
