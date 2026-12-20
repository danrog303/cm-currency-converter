import { useState, useEffect, type ChangeEvent, type FormEvent } from "react"
import { CURRENCY_PRESETS, DEFAULT_CURRENCY, type CurrencySettings } from "./types/currency"
import { readCurrencySettings, writeCurrencySettings } from "./utils/storage"
import { COFFEE_ICON_PATH, SUPPORT_LINK_TEXT, SUPPORT_URL } from "./utils/support"

import "./popup.css"

// Firefox for Android opens the popup as a full-screen page, where the fixed desktop width would not fit narrow phones.
const isAndroid = navigator.userAgent.includes("Android")
document.documentElement.toggleAttribute("data-android", isAndroid)

interface StatusMessage {
  message: string
  tone: "info" | "success" | "error"
}

function IndexPopup() {
  const [currencyCode, setCurrencyCode] = useState<string>(DEFAULT_CURRENCY.code)
  const [status, setStatus] = useState<StatusMessage | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [isInitialized, setIsInitialized] = useState<boolean>(false)

  useEffect(() => {
    const loadSettings = async () => {
      const settings = await readCurrencySettings()
      setCurrencyCode(settings.code)
      setIsInitialized(true)
    }
    loadSettings()
  }, [])

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setStatus(null)
    setIsLoading(true)

    const selectedPreset = CURRENCY_PRESETS.find((entry) => entry.code === currencyCode)
    const payload: CurrencySettings = {
      code: currencyCode,
      symbol: selectedPreset?.symbol ?? currencyCode
    }

    try {
      await writeCurrencySettings(payload)
      setStatus({ message: "Saved! Refresh Cardmarket pages.", tone: "success" })
    } catch (error) {
      console.error("[CCC] Failed to persist currency settings", error)
      setStatus({ message: "Failed to save settings.", tone: "error" })
    } finally {
      setIsLoading(false)
    }
  }

  if (!isInitialized) {
    return (
      <main className="popup">
        <div role="status">Loading...</div>
      </main>
    )
  }

  return (
    <main className="popup">
      <h1>Cardmarket Currency Converter</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Target Currency
          <select
            value={currencyCode}
            onChange={(e: ChangeEvent<HTMLSelectElement>) => setCurrencyCode(e.target.value)}
            required
          >
            {CURRENCY_PRESETS.map((preset) => (
              <option key={preset.code} value={preset.code}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">
          Changing currency may require refreshing open Cardmarket tabs.
        </p>
        <button type="submit" disabled={isLoading}>
          Save
        </button>
        <div className="status" data-tone={status?.tone} role="status">
          {status?.message}
        </div>
      </form>
      <footer className="popup-footer">
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={COFFEE_ICON_PATH} />
          </svg>
          {SUPPORT_LINK_TEXT}
        </a>
      </footer>
    </main>
  )
}

export default IndexPopup
