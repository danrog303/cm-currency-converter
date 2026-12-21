import { CURRENCY_PRESETS } from "../types/currency"

// Used when no signal points to a supported currency: prices then stay in euro.
export const FALLBACK_DETECTED_CURRENCY_CODE = "EUR"

// Time zones of places that use a supported currency other than the euro. Both the current
// and the older IANA names are listed, because browsers report either. A real place missing
// from this list falls back to the euro, as Cardmarket prices are in euro.
const TIME_ZONE_CURRENCIES: Record<string, string> = {
  "Europe/Warsaw": "PLN",
  "Europe/London": "GBP",
  "Europe/Belfast": "GBP",
  "Europe/Guernsey": "GBP",
  "Europe/Isle_of_Man": "GBP",
  "Europe/Jersey": "GBP",
  "Europe/Zurich": "CHF",
  "Europe/Vaduz": "CHF",
  "Europe/Prague": "CZK",
  "Europe/Budapest": "HUF",
  "Europe/Stockholm": "SEK",
  "Europe/Oslo": "NOK",
  "Arctic/Longyearbyen": "NOK",
  "Europe/Copenhagen": "DKK",
  "Atlantic/Faroe": "DKK",
  "Atlantic/Faeroe": "DKK",
  "America/Nuuk": "DKK",
  "America/Godthab": "DKK",
  "Europe/Bucharest": "RON",
  "America/New_York": "USD",
  "America/Detroit": "USD",
  "America/Chicago": "USD",
  "America/Denver": "USD",
  "America/Boise": "USD",
  "America/Phoenix": "USD",
  "America/Los_Angeles": "USD",
  "America/Anchorage": "USD",
  "America/Juneau": "USD",
  "America/Indiana/Indianapolis": "USD",
  "America/Indianapolis": "USD",
  "America/Kentucky/Louisville": "USD",
  "America/Louisville": "USD",
  "America/Puerto_Rico": "USD",
  "Pacific/Honolulu": "USD",
  "US/Eastern": "USD",
  "US/Central": "USD",
  "US/Mountain": "USD",
  "US/Arizona": "USD",
  "US/Pacific": "USD",
  "US/Alaska": "USD",
  "US/Hawaii": "USD"
}

// Time zones that say nothing about where the user is, e.g. when Firefox resists fingerprinting.
const UNINFORMATIVE_TIME_ZONE_PATTERN = /^(Etc\/|UTC$|UCT$|GMT|Universal$|Zulu$)/

// Country codes of places that use a supported currency other than the euro.
const REGION_CURRENCIES: Record<string, string> = {
  PL: "PLN",
  GB: "GBP",
  CH: "CHF",
  LI: "CHF",
  CZ: "CZK",
  HU: "HUF",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  RO: "RON",
  US: "USD"
}

// Languages spoken mainly in one country with a supported currency. Languages such as
// English or German are left out, as without a region they do not point to one currency.
const LANGUAGE_CURRENCIES: Record<string, string> = {
  pl: "PLN",
  cs: "CZK",
  hu: "HUF",
  sv: "SEK",
  nb: "NOK",
  nn: "NOK",
  no: "NOK",
  da: "DKK",
  ro: "RON"
}

const isSupportedCurrencyCode = (code: string): boolean =>
  CURRENCY_PRESETS.some((preset) => preset.code === code)

const getTimeZone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

const getLanguageTagCurrencyCode = (languageTag: string): string | null => {
  try {
    const locale = new Intl.Locale(languageTag)
    if (locale.region) {
      return REGION_CURRENCIES[locale.region] ?? null
    }

    return LANGUAGE_CURRENCIES[locale.language] ?? null
  } catch {
    return null
  }
}

const getBrowserLanguagesCurrencyCode = (): string | null => {
  const languageTags = navigator.languages ?? [navigator.language]

  for (const languageTag of languageTags) {
    const currencyCode = getLanguageTagCurrencyCode(languageTag)
    if (currencyCode) {
      return currencyCode
    }
  }

  return null
}

// The time zone tells where the user is, so it wins over the browser languages, which often
// stay in English. The languages are only used when the time zone is missing or generic.
const detectCurrencyCodeFromSignals = (): string => {
  const timeZone = getTimeZone()
  if (timeZone !== null && !UNINFORMATIVE_TIME_ZONE_PATTERN.test(timeZone)) {
    return TIME_ZONE_CURRENCIES[timeZone] ?? FALLBACK_DETECTED_CURRENCY_CODE
  }

  return getBrowserLanguagesCurrencyCode() ?? FALLBACK_DETECTED_CURRENCY_CODE
}

export const detectCurrencyCode = (): string => {
  const detectedCurrencyCode = detectCurrencyCodeFromSignals()
  if (!isSupportedCurrencyCode(detectedCurrencyCode)) {
    return FALLBACK_DETECTED_CURRENCY_CODE
  }

  return detectedCurrencyCode
}
