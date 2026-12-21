import { useState, useEffect, type ChangeEvent, type CSSProperties } from "react"
import iconUrl from "data-base64:../assets/icon.png"
import {
  CURRENCY_PRESETS,
  DEFAULT_CURRENCY,
  formatLocalCurrency,
  type CurrencySettings
} from "./types/currency"
import { getEuroToLocalExchangeRate } from "./utils/exchange-rate"
import { readCurrencySettings, writeCurrencySettings } from "./utils/storage"
import { COFFEE_ICON_PATH, SUPPORT_LINK_TEXT, SUPPORT_URL } from "./utils/support"

import "./popup.css"

// Firefox for Android opens the popup as a full-screen page, where the fixed desktop width would not fit narrow phones.
const isAndroid = navigator.userAgent.includes("Android")
document.documentElement.toggleAttribute("data-android", isAndroid)

const SAVED_BADGE_DURATION_MS = 1800

// The icon is a black silhouette, so it is drawn as a mask to follow the theme colors.
const brandIconStyle: CSSProperties = {
  maskImage: `url(${iconUrl})`
}

const savedIndicator = (
  <>
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 5.5 5 8l4.5-6" />
    </svg>
    Saved
  </>
)

type SaveState = "idle" | "saved" | "error"

type RatePreview =
  | { state: "loading" }
  | { state: "ready"; text: string }
  | { state: "unavailable" }

const buildCurrencySettings = (currencyCode: string): CurrencySettings => {
  const selectedPreset = CURRENCY_PRESETS.find((entry) => entry.code === currencyCode)
  return {
    code: currencyCode,
    symbol: selectedPreset?.symbol ?? currencyCode
  }
}

const describeRate = (settings: CurrencySettings, rate: number): string => {
  if (settings.code === "EUR") {
    return "Prices stay in euro"
  }

  return `1 € = ${formatLocalCurrency(rate, settings)} today`
}

const getRatePreviewText = (preview: RatePreview): string => {
  if (preview.state === "ready") {
    return preview.text
  }

  if (preview.state === "unavailable") {
    return "Couldn't load today's rate. Check your connection."
  }

  return "Loading today's rate..."
}

function IndexPopup() {
  const [currencyCode, setCurrencyCode] = useState<string>(DEFAULT_CURRENCY.code)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [ratePreview, setRatePreview] = useState<RatePreview>({ state: "loading" })
  const [isInitialized, setIsInitialized] = useState<boolean>(false)

  useEffect(() => {
    const loadSettings = async () => {
      const settings = await readCurrencySettings()
      setCurrencyCode(settings.code)
      setIsInitialized(true)
    }
    loadSettings()
  }, [])

  useEffect(() => {
    if (!isInitialized) {
      return
    }

    // A slower response for a previously selected currency must not overwrite the current one.
    let isCurrent = true
    const settings = buildCurrencySettings(currencyCode)
    setRatePreview({ state: "loading" })

    const loadRate = async () => {
      try {
        const rate = await getEuroToLocalExchangeRate(settings.code)
        if (isCurrent) {
          setRatePreview({ state: "ready", text: describeRate(settings, rate) })
        }
      } catch (error) {
        console.error("[CCC] Failed to load the exchange rate preview", error)
        if (isCurrent) {
          setRatePreview({ state: "unavailable" })
        }
      }
    }
    loadRate()

    return () => {
      isCurrent = false
    }
  }, [currencyCode, isInitialized])

  useEffect(() => {
    if (saveState !== "saved") {
      return
    }

    const timeoutId = window.setTimeout(() => setSaveState("idle"), SAVED_BADGE_DURATION_MS)
    return () => window.clearTimeout(timeoutId)
  }, [saveState])

  const handleCurrencyChange = async (e: ChangeEvent<HTMLSelectElement>) => {
    const nextCurrencyCode = e.target.value
    setCurrencyCode(nextCurrencyCode)
    setSaveState("idle")

    try {
      await writeCurrencySettings(buildCurrencySettings(nextCurrencyCode))
      setSaveState("saved")
    } catch (error) {
      console.error("[CCC] Failed to persist currency settings", error)
      setSaveState("error")
    }
  }

  const header = (
    <header className="popup-header">
      <span className="brand-icon" style={brandIconStyle} aria-hidden="true" />
      <div>
        <h1>Currency Converter</h1>
        <p>for Cardmarket</p>
      </div>
    </header>
  )

  if (!isInitialized) {
    return (
      <main className="popup">
        {header}
        <p className="hint" role="status">
          Loading your currency...
        </p>
      </main>
    )
  }

  return (
    <main className="popup">
      {header}
      <section className="field">
        <div className="field-heading">
          <label htmlFor="currency">Show prices in</label>
          <span className="save-state" data-state={saveState} role="status">
            {saveState === "saved" && savedIndicator}
            {saveState === "error" && "Couldn't save. Try again."}
          </span>
        </div>
        <select id="currency" value={currencyCode} onChange={handleCurrencyChange}>
          {CURRENCY_PRESETS.map((preset) => (
            <option key={preset.code} value={preset.code}>
              {preset.label}
            </option>
          ))}
        </select>
        <p className="rate" data-state={ratePreview.state}>
          {getRatePreviewText(ratePreview)}
        </p>
        <p className="hint">Refresh open Cardmarket tabs if prices don't update.</p>
      </section>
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
