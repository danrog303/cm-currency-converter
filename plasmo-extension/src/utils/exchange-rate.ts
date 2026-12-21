// Shared by the content script and the popup, so both read the same cached rate.

type ExchangeRateResponse = {
  rates: Record<string, number>
  lastUpdateDate: string
  responseType: string
}

type CurrencyCacheData = {
  rate: number
  lastUpdateDate: string
}

const exchangeRatePromises = new Map<string, Promise<number>>()

export const EXCHANGE_RATE_CACHE_KEY_PREFIX = "ccc-exchangeRate-"

const getExchangeRateCacheKey = (currencyCode: string) =>
  `${EXCHANGE_RATE_CACHE_KEY_PREFIX}${currencyCode}`

const getExchangeRateEndpoint = (currencyCode: string) =>
  `https://34wx13a345.execute-api.eu-central-1.amazonaws.com/Prod/currency/${currencyCode}`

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

export const getEuroToLocalExchangeRate = async (currencyCode: string): Promise<number> => {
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

