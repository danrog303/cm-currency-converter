import type { CurrencySettings } from "../types/currency"
import { STORAGE_KEY, DEFAULT_CURRENCY, isCurrencySettings, normalizeCurrencySettings } from "../types/currency"

const getChromeStorageSync = () => {
  try {
    if (typeof chrome !== "undefined" && chrome?.storage?.sync) {
      return chrome.storage.sync
    }
  } catch {
    // Ignore
  }
  return null
}

// The currency setting lives only in chrome.storage.sync, the same place the content script reads.
export const readCurrencySettings = (): Promise<CurrencySettings> =>
  new Promise((resolve) => {
    const storage = getChromeStorageSync()
    if (!storage) {
      resolve(DEFAULT_CURRENCY)
      return
    }

    storage.get([STORAGE_KEY], (result: Record<string, unknown>) => {
      const storedValue = result?.[STORAGE_KEY]
      if (isCurrencySettings(storedValue)) {
        resolve(normalizeCurrencySettings(storedValue))
      } else {
        resolve(DEFAULT_CURRENCY)
      }
    })
  })

// Tells apart a currency the user or the install step saved from the built-in default.
export const hasStoredCurrencySettings = (): Promise<boolean> =>
  new Promise((resolve) => {
    const storage = getChromeStorageSync()
    if (!storage) {
      resolve(false)
      return
    }

    storage.get([STORAGE_KEY], (result: Record<string, unknown>) => {
      resolve(isCurrencySettings(result?.[STORAGE_KEY]))
    })
  })

export const writeCurrencySettings = (settings: CurrencySettings): Promise<void> =>
  new Promise((resolve, reject) => {
    const storage = getChromeStorageSync()
    if (!storage) {
      reject(new Error("chrome.storage.sync is unavailable"))
      return
    }

    const payload = normalizeCurrencySettings(settings)
    storage.set({ [STORAGE_KEY]: payload }, () => {
      const error = chrome.runtime?.lastError
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })
  })

type ChromeStorageChanges = Record<
  string,
  {
    newValue?: unknown
  }
>

export const subscribeToCurrencySettingChanges = (
  callback: (settings: CurrencySettings) => void
): void => {
  try {
    if (!chrome?.storage?.onChanged) {
      return
    }

    chrome.storage.onChanged.addListener((changes: ChromeStorageChanges, areaName: string) => {
      if (areaName !== "sync") {
        return
      }

      const delta = changes[STORAGE_KEY]
      if (!delta || !isCurrencySettings(delta.newValue)) {
        return
      }

      callback(normalizeCurrencySettings(delta.newValue))
    })
  } catch {
    // Ignore
  }
}

