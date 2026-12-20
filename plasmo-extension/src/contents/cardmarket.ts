import { isShoppingCartSection } from "../utils/cart-page"
import { syncCartSupportBanner } from "../utils/cart-support-banner"
import { getCurrencyDisplayFormat, type CurrencyDisplayFormat } from "../types/currency"
import {
  createConvertedPriceElement,
  hideTooltipIfAnchorDetached,
  initializeOriginalPriceTooltip
} from "../utils/original-price-tooltip"

export const config = {
  matches: ["https://www.cardmarket.com/*"]
}

type ExchangeRateResponse = {
  rates: Record<string, number>
  lastUpdateDate: string
  responseType: string
}

type CurrencyCacheData = {
  rate: number
  lastUpdateDate: string
}

type CurrencySettings = {
  code: string
  symbol: string
}

const DEFAULT_CURRENCY_SETTINGS: CurrencySettings = {
  code: "PLN",
  symbol: "zł"
}

const CURRENCY_SETTINGS_STORAGE_KEY = "ccc-currency-settings"
const PRICE_REGEX = /\d+[,.]\d{2} €/g
const OBSERVER_OPTIONS: MutationObserverInit = { childList: true, subtree: true }

let activeCurrencySettings: CurrencySettings = DEFAULT_CURRENCY_SETTINGS
const exchangeRatePromises = new Map<string, Promise<number>>()

const EXCHANGE_RATE_CACHE_KEY_PREFIX = "ccc-exchangeRate-"

const getExchangeRateCacheKey = (currencyCode: string) =>
  `${EXCHANGE_RATE_CACHE_KEY_PREFIX}${currencyCode}`

const getExchangeRateEndpoint = (currencyCode: string) =>
  `https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/${currencyCode}`

const isCurrencySettings = (payload: unknown): payload is CurrencySettings => {
  if (typeof payload !== "object" || payload === null) {
    return false
  }

  const candidate = payload as Record<string, unknown>
  return typeof candidate.code === "string" && typeof candidate.symbol === "string"
}

const normalizeCurrencySettings = (settings: CurrencySettings): CurrencySettings => ({
  code: settings.code.trim().toUpperCase() || DEFAULT_CURRENCY_SETTINGS.code,
  symbol: settings.symbol.trim() || DEFAULT_CURRENCY_SETTINGS.symbol
})

const applyCurrencySettings = (settings: CurrencySettings) => {
  activeCurrencySettings = normalizeCurrencySettings(settings)
}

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

const readCurrencySettings = async (): Promise<CurrencySettings> => {
  const storage = getChromeStorageSync()
  if (!storage) {
    return DEFAULT_CURRENCY_SETTINGS
  }

  return new Promise((resolve) => {
    storage.get([CURRENCY_SETTINGS_STORAGE_KEY], (result: Record<string, unknown>) => {
      const storedValue = result?.[CURRENCY_SETTINGS_STORAGE_KEY]
      resolve(
        isCurrencySettings(storedValue)
          ? normalizeCurrencySettings(storedValue)
          : DEFAULT_CURRENCY_SETTINGS
      )
    })
  })
}

type ChromeStorageChanges = Record<
  string,
  {
    newValue?: unknown
  }
>

const subscribeToCurrencySettingChanges = () => {
  try {
    if (!chrome?.storage?.onChanged) {
      return
    }

    chrome.storage.onChanged.addListener(
      (changes: ChromeStorageChanges, areaName: string) => {
        if (areaName !== "sync") {
          return
        }

        const delta = changes[CURRENCY_SETTINGS_STORAGE_KEY]
        if (!delta || !isCurrencySettings(delta.newValue)) {
          return
        }

        applyCurrencySettings(delta.newValue)
        convertCurrenciesInDocumentBody()
      }
    )
  } catch {
    // Ignore
  }
}

// The cache lives in the extension's own storage. The page's localStorage would let
// Cardmarket scripts read the selected currency and change the cached rate.
const getChromeStorageLocal = () => {
  try {
    if (typeof chrome !== "undefined" && chrome?.storage?.local) {
      return chrome.storage.local
    }
  } catch {
    // Ignore
  }

  return null
}

const isCurrencyCacheData = (payload: unknown): payload is CurrencyCacheData => {
  if (typeof payload !== "object" || payload === null) {
    return false
  }

  const candidate = payload as Record<string, unknown>
  const hasValidRate =
    typeof candidate.rate === "number" && Number.isFinite(candidate.rate) && candidate.rate > 0
  return hasValidRate && typeof candidate.lastUpdateDate === "string"
}

const readCachedExchangeRate = (currencyCode: string): Promise<CurrencyCacheData | null> => {
  const storage = getChromeStorageLocal()
  if (!storage) {
    return Promise.resolve(null)
  }

  const cacheKey = getExchangeRateCacheKey(currencyCode)
  return new Promise((resolve) => {
    try {
      storage.get([cacheKey], (result: Record<string, unknown>) => {
        const cachedValue = chrome.runtime?.lastError ? null : result?.[cacheKey]
        resolve(isCurrencyCacheData(cachedValue) ? cachedValue : null)
      })
    } catch {
      resolve(null)
    }
  })
}

const saveCachedExchangeRate = (currencyCode: string, cache: CurrencyCacheData) => {
  const storage = getChromeStorageLocal()
  if (!storage) {
    return
  }

  const cacheKey = getExchangeRateCacheKey(currencyCode)
  try {
    storage.set({ [cacheKey]: cache }, () => {
      // Reading lastError marks it as handled. A failed write only means the next page load fetches again.
      void chrome.runtime?.lastError
    })
  } catch {
    // Storage might be unavailable, fail silently.
  }
}

// Earlier versions cached rates in Cardmarket's localStorage. Remove them so the page no longer sees them.
const removeLegacyPageCache = () => {
  try {
    const legacyKeys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key?.startsWith(EXCHANGE_RATE_CACHE_KEY_PREFIX)) {
        legacyKeys.push(key)
      }
    }
    legacyKeys.forEach((key) => localStorage.removeItem(key))
  } catch {
    // Local storage might be unavailable, nothing to clean up.
  }
}

const fetchExchangeRate = async (currencyCode: string): Promise<CurrencyCacheData> => {
  const endpoint = getExchangeRateEndpoint(currencyCode)
  const response = await fetch(endpoint)
  if (!response.ok) {
    throw new Error(`Currency endpoint responded with ${response.status}`)
  }

  const payload = (await response.json()) as ExchangeRateResponse
  const eurRate = payload.rates["EUR"]

  if (!eurRate) {
    throw new Error("Missing EUR rate in response")
  }

  const cacheData: CurrencyCacheData = {
    // The API returns rates relative to the requested currency (e.g. 1 PLN = 0.23 EUR).
    // We need the rate from EUR to the requested currency (e.g. 1 EUR = 4.3 PLN).
    rate: 1 / eurRate,
    lastUpdateDate: String(payload.lastUpdateDate)
  }

  saveCachedExchangeRate(currencyCode, cacheData)
  return cacheData
}

const getEuroToLocalExchangeRate = async (currencyCode: string): Promise<number> => {
  const existingPromise = exchangeRatePromises.get(currencyCode)
  if (existingPromise) {
    return existingPromise
  }

  const pendingPromise = (async () => {
    const currentDate = new Date().toISOString().slice(0, 10)
    const cachedExchangeRate = await readCachedExchangeRate(currencyCode)

    if (cachedExchangeRate && cachedExchangeRate.lastUpdateDate === currentDate) {
      return cachedExchangeRate.rate
    }

    const freshExchangeRate = await fetchExchangeRate(currencyCode)

    if (freshExchangeRate.lastUpdateDate !== currentDate) {
      saveCachedExchangeRate(currencyCode, {
        ...freshExchangeRate,
        lastUpdateDate: currentDate
      })
    }

    return freshExchangeRate.rate
  })()

  exchangeRatePromises.set(currencyCode, pendingPromise)

  try {
    return await pendingPromise
  } finally {
    exchangeRatePromises.delete(currencyCode)
  }
}

const convertEuroToLocalCurrency = async (
  priceInEur: number,
  settings: CurrencySettings
): Promise<number> => {
  const exchangeRate = await getEuroToLocalExchangeRate(settings.code)
  return priceInEur * exchangeRate
}

const formatLocalCurrency = (value: number, settings: CurrencySettings): string => {
  const displayFormat = getCurrencyDisplayFormat(settings)
  const formattedAmount = value.toFixed(2).replace(".", displayFormat.decimalSeparator)

  if (displayFormat.symbolPosition === "before") {
    return `${displayFormat.symbol}${formattedAmount}`
  }

  return `${formattedAmount} ${displayFormat.symbol}`
}

const formatConvertedPrice = (
  localPrice: number,
  originalEuroString: string,
  settings: CurrencySettings,
  keepOriginalPrice: boolean
): string => {
  const formattedLocalPrice = formatLocalCurrency(localPrice, settings)
  return keepOriginalPrice
    ? `${originalEuroString} (${formattedLocalPrice})`
    : formattedLocalPrice
}

// Match the text right after a Euro price that was already annotated, e.g. the
// " (114,00 zł)" part of "28,50 € (114,00 zł)" or the " ($31.20)" part of "28,50 € ($31.20)".
const SYMBOL_AFTER_ANNOTATION_REGEX = /^ \(\d+[,.]\d{2} [^\s()€]+\)/
const SYMBOL_BEFORE_ANNOTATION_REGEX = /^ \([^\s()€\d]+\d+[,.]\d{2}\)/
const ANNOTATION_AMOUNT_PATTERN = "\\d+[,.]\\d{2}"

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// Built from the current display format, so it also covers symbols that contain whitespace.
const buildCurrentAnnotationRegex = (displayFormat: CurrencyDisplayFormat): RegExp => {
  const symbolPattern = escapeRegExp(displayFormat.symbol)
  const annotationBody =
    displayFormat.symbolPosition === "before"
      ? `${symbolPattern}${ANNOTATION_AMOUNT_PATTERN}`
      : `${ANNOTATION_AMOUNT_PATTERN} ${symbolPattern}`

  return new RegExp(`^ \\(${annotationBody}\\)`)
}

const isAlreadyAnnotatedEuroPrice = (
  text: string,
  matchIndex: number,
  matchLength: number,
  settings: CurrencySettings
): boolean => {
  const textAfterMatch = text.slice(matchIndex + matchLength)
  const currentAnnotationRegex = buildCurrentAnnotationRegex(getCurrencyDisplayFormat(settings))

  return (
    currentAnnotationRegex.test(textAfterMatch) ||
    SYMBOL_AFTER_ANNOTATION_REGEX.test(textAfterMatch) ||
    SYMBOL_BEFORE_ANNOTATION_REGEX.test(textAfterMatch)
  )
}

// Elements that render only their text, so a price wrapped in a <span> would not get a tooltip.
const TEXT_ONLY_TAG_NAMES = new Set(["OPTION", "TEXTAREA", "TITLE"])
const LINE_BREAK_REGEX = /\r\n|[\r\n]/

// Mirror what assigning innerText does: every line break becomes a <br>.
const createTextNodes = (text: string): Node[] => {
  const nodes: Node[] = []
  text.split(LINE_BREAK_REGEX).forEach((line, lineIndex) => {
    if (lineIndex > 0) {
      nodes.push(document.createElement("br"))
    }
    if (line !== "") {
      nodes.push(document.createTextNode(line))
    }
  })
  return nodes
}

const replaceCurrencyStringsInElement = async (
  domElement: HTMLElement,
  settings: CurrencySettings
) => {
  const originalText = domElement.innerText
  const allMatches = [...originalText.matchAll(PRICE_REGEX)]
  const matchesToConvert = allMatches.filter(
    (match) => !isAlreadyAnnotatedEuroPrice(originalText, match.index, match[0].length, settings)
  )

  if (matchesToConvert.length === 0) {
    return
  }

  const isCartPage = isShoppingCartSection(window.location.pathname)
  const isEuroTarget = settings.code === "EUR"
  const keepOriginalPrice = isCartPage && !isEuroTarget
  // The cart already shows the Euro price next to the converted one, so it needs no tooltip.
  const showOriginalPriceTooltip =
    !isCartPage && !isEuroTarget && !TEXT_ONLY_TAG_NAMES.has(domElement.tagName)

  const updatedNodes: Node[] = []
  let pendingText = ""
  let textStartIndex = 0
  for (const match of matchesToConvert) {
    const priceInEuroString = match[0]
    const priceInEuro = parseFloat(
      priceInEuroString.replace(/[€\s]/g, "").replace(",", ".")
    )

    const localCurrencyPrice = await convertEuroToLocalCurrency(priceInEuro, settings)
    const formattedPrice = formatConvertedPrice(
      localCurrencyPrice,
      priceInEuroString,
      settings,
      keepOriginalPrice
    )
    pendingText += originalText.slice(textStartIndex, match.index)
    textStartIndex = match.index + priceInEuroString.length

    if (showOriginalPriceTooltip) {
      const priceElement = createConvertedPriceElement(formattedPrice, priceInEuroString)
      updatedNodes.push(...createTextNodes(pendingText), priceElement)
      pendingText = ""
    } else {
      pendingText += formattedPrice
    }
  }
  pendingText += originalText.slice(textStartIndex)
  updatedNodes.push(...createTextNodes(pendingText))

  observer?.disconnect()
  domElement.replaceChildren(...updatedNodes)
  resumeObserver()
}

const convertCurrenciesInDocumentBody = () => {
  if (!document.body) {
    return
  }

  const xpath = `//*[contains(text(), ',') and contains(text(), '€')]`
  const xpathResult = document.evaluate(
    xpath,
    document,
    null,
    XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
    null
  )

  for (let i = 0; i < xpathResult.snapshotLength; i += 1) {
    const node = xpathResult.snapshotItem(i)
    if (node instanceof HTMLElement) {
      replaceCurrencyStringsInElement(node, activeCurrencySettings).catch((error) =>
        console.error("[CCC] Failed to convert currency string", error)
      )
    }
  }
}

let observer: MutationObserver | null = null

const resumeObserver = () => {
  if (observer && document.body) {
    observer.observe(document.body, OBSERVER_OPTIONS)
  }
}

const onContentMutated: MutationCallback = () => {
  hideTooltipIfAnchorDetached()
  syncCartSupportBanner()
  convertCurrenciesInDocumentBody()
}

const startObserver = () => {
  if (observer !== null || !document.body) {
    return
  }

  observer = new MutationObserver(onContentMutated)
  resumeObserver()
}

const initialize = async () => {
  if (!document.body) {
    return
  }

  try {
    await readCurrencySettings().then(applyCurrencySettings)
  } catch {
    applyCurrencySettings(DEFAULT_CURRENCY_SETTINGS)
  }

  removeLegacyPageCache()
  subscribeToCurrencySettingChanges()
  syncCartSupportBanner()
  initializeOriginalPriceTooltip()
  startObserver()
  convertCurrenciesInDocumentBody()
}

const bootstrap = () => {
  initialize().catch((error) =>
    console.error("[CCC] Failed to initialize currency converter", error)
  )
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap, { once: true })
} else {
  bootstrap()
}

