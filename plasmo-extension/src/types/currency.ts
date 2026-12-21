export interface CurrencySettings {
  code: string
  symbol: string
}

export type SymbolPosition = "before" | "after"

export type DecimalSeparator = "," | "."

export interface CurrencyDisplayFormat {
  symbol: string
  symbolPosition: SymbolPosition
  decimalSeparator: DecimalSeparator
}

export interface CurrencyPreset extends CurrencyDisplayFormat {
  code: string
  label: string
}

export const STORAGE_KEY = "ccc-currency-settings"

export const DEFAULT_CURRENCY: CurrencySettings = {
  code: "PLN",
  symbol: "zł"
}

export const CURRENCY_PRESETS: CurrencyPreset[] = [
  {
    code: "PLN",
    symbol: "zł",
    label: "Złoty polski (PLN)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "USD",
    symbol: "$",
    label: "US Dollar (USD)",
    symbolPosition: "before",
    decimalSeparator: "."
  },
  {
    code: "EUR",
    symbol: "€",
    label: "Euro (EUR)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "GBP",
    symbol: "£",
    label: "British Pound (GBP)",
    symbolPosition: "before",
    decimalSeparator: "."
  },
  {
    code: "CHF",
    symbol: "CHF",
    label: "Schweizer Franken (CHF)",
    symbolPosition: "after",
    decimalSeparator: "."
  },
  {
    code: "CZK",
    symbol: "Kč",
    label: "Česká koruna (CZK)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "HUF",
    symbol: "Ft",
    label: "Magyar forint (HUF)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "SEK",
    symbol: "kr",
    label: "Svensk krona (SEK)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "NOK",
    symbol: "kr",
    label: "Norske kroner (NOK)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "DKK",
    symbol: "kr",
    label: "Dansk krone (DKK)",
    symbolPosition: "after",
    decimalSeparator: ","
  },
  {
    code: "RON",
    symbol: "lei",
    label: "Leu românesc (RON)",
    symbolPosition: "after",
    decimalSeparator: ","
  }
]

export const buildCurrencySettings = (currencyCode: string): CurrencySettings => {
  const selectedPreset = CURRENCY_PRESETS.find((entry) => entry.code === currencyCode)
  return {
    code: currencyCode,
    symbol: selectedPreset?.symbol ?? currencyCode
  }
}

export const isCurrencySettings = (payload: unknown): payload is CurrencySettings => {
  if (typeof payload !== "object" || payload === null) {
    return false
  }

  const candidate = payload as Record<string, unknown>
  return typeof candidate.code === "string" && typeof candidate.symbol === "string"
}

export const normalizeCurrencySettings = (settings: CurrencySettings): CurrencySettings => ({
  code: settings.code.trim().toUpperCase() || DEFAULT_CURRENCY.code,
  symbol: settings.symbol.trim() || settings.code.trim() || DEFAULT_CURRENCY.symbol
})

// Presets define how a known currency is displayed. A stored code without a preset
// keeps its stored symbol and falls back to the "12,34 symbol" format.
export const getCurrencyDisplayFormat = (settings: CurrencySettings): CurrencyDisplayFormat => {
  const preset = CURRENCY_PRESETS.find((entry) => entry.code === settings.code)
  if (preset) {
    return {
      symbol: preset.symbol,
      symbolPosition: preset.symbolPosition,
      decimalSeparator: preset.decimalSeparator
    }
  }

  return {
    symbol: settings.symbol,
    symbolPosition: "after",
    decimalSeparator: ","
  }
}

export const formatLocalCurrency = (value: number, settings: CurrencySettings): string => {
  const displayFormat = getCurrencyDisplayFormat(settings)
  const formattedAmount = value.toFixed(2).replace(".", displayFormat.decimalSeparator)

  if (displayFormat.symbolPosition === "before") {
    return `${displayFormat.symbol}${formattedAmount}`
  }

  return `${formattedAmount} ${displayFormat.symbol}`
}
