import fetch from "node-fetch";
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { DynamoDBClient, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";

const awsRegion = process.env.AWS_LAMBDA_REGION;
const exchangeRatesApiKeyParameterName = process.env.EXCHANGE_RATES_API_KEY_PARAMETER;
const dynamoDBCacheTableName = process.env.DYNAMODB_CACHE_TABLE;
const dynamoDB = new DynamoDBClient({ region: awsRegion });
const ssm = new SSMClient({ region: awsRegion });

/**
 * Currency codes the browser extension can request (CURRENCY_PRESETS in
 * plasmo-extension/src/types/currency.ts). Requests for any other code are rejected
 * before the cache or the remote API is used, so made-up codes cannot use up the
 * Exchange Rates API quota. Add a code here when a preset is added to the extension.
 */
const supportedCurrencies = new Set([
    "PLN", "USD", "EUR", "GBP", "CHF", "CZK", "HUF", "SEK", "NOK", "DKK", "RON"
]);

let exchangeRatesApiKeyPromise = null;

/**
 * Reads the Exchange Rates API key from the SSM SecureString parameter.
 * The key is fetched once per execution environment and then reused.
 * A failed read is not cached, so the next invocation retries it.
 */
const getExchangeRatesApiKey = () => {
    if (exchangeRatesApiKeyPromise !== null) {
        return exchangeRatesApiKeyPromise;
    }

    const parameterRequest = new GetParameterCommand({
        Name: exchangeRatesApiKeyParameterName,
        WithDecryption: true
    });

    exchangeRatesApiKeyPromise = ssm.send(parameterRequest)
        .then((parameterResponse) => parameterResponse.Parameter.Value)
        .catch((error) => {
            exchangeRatesApiKeyPromise = null;
            throw error;
        });

    return exchangeRatesApiKeyPromise;
};

/**
 * If DynamoDB cache table contains a valid cache, returns cached Exchange Rates API response.
 * Otherwise, returns null.
 */
const fetchExchangeRatesFromCache = async (sourceCurrency) => {
    const todayDate = new Date().toISOString().slice(0, 10);
    const itemGetParams = {
        TableName: dynamoDBCacheTableName,
        Key: {
            sourceCurrency: { S: sourceCurrency },
            lastUpdateDate: { S: todayDate }
        }
    };

    const currencyCacheResponse = await dynamoDB.send(new GetItemCommand(itemGetParams));
    if (!currencyCacheResponse.hasOwnProperty("Item")) {
        return null;
    }

    const currencyCacheData = unmarshall(currencyCacheResponse.Item);
    if (todayDate !== currencyCacheData.lastUpdateDate) {
        return null;
    }

    return currencyCacheData;
};

/**
 * Writes the Exchange Rates API response to the DynamoDB cache.
 */
const putExchangeRatesInCache = async (exchangeRatesToCache) => {
    const itemCreateParams = {
        TableName: dynamoDBCacheTableName,
        Item: {
            sourceCurrency: { S: exchangeRatesToCache.sourceCurrency },
            lastUpdateDate: { S: exchangeRatesToCache.lastUpdateDate },
            rates: { M: marshall(exchangeRatesToCache.rates) }
        }
    };

    await dynamoDB.send(new PutItemCommand(itemCreateParams));
};

/**
 * Downloads exchange rates from the Exchange Rates API.
 * Returns null if the API responds with an error or an incomplete response.
 */
const fetchExchangeRateFromRemoteApi = async (sourceCurrency) => {
    const exchangeRatesApiKey = await getExchangeRatesApiKey();
    const exchangeRateEndpoint = `https://v6.exchangerate-api.com/v6/${exchangeRatesApiKey}/latest/${sourceCurrency}`;
    let exchangeRateJson;
    try {
        exchangeRateJson = await fetch(exchangeRateEndpoint);
    } catch (error) {
        // node-fetch puts the request URL, and with it the API key, in its error message.
        throw new Error(`Exchange Rates API request failed: ${error.code ?? error.type ?? error.name}`);
    }
    const exchangeRateData = await exchangeRateJson.json().catch(() => null);

    const rates = exchangeRateData?.['conversion_rates'];
    const lastUpdateTime = new Date(exchangeRateData?.['time_last_update_utc']);
    if (!exchangeRateJson.ok || exchangeRateData?.['result'] !== "success" || typeof rates !== "object"
        || rates === null || Number.isNaN(lastUpdateTime.getTime())) {
        const errorType = exchangeRateData?.["error-type"] ?? "unknown";
        console.error(`Exchange Rates API request failed: HTTP ${exchangeRateJson.status}, error type: ${errorType}`);
        return null;
    }

    const lastUpdateDate = lastUpdateTime.toISOString().slice(0, 10);
    return {sourceCurrency, rates, lastUpdateDate};
};

/**
 * Builds the Cache-Control value for a successful response.
 * Rates change once per UTC day, so today's rates may be cached until the next UTC midnight.
 * Rates that are not dated today (the upstream API has not published today's rates yet)
 * must not be cached, so the next request can pick up today's rates.
 */
const getCacheControlHeader = (lastUpdateDate) => {
    const now = new Date();
    if (lastUpdateDate !== now.toISOString().slice(0, 10)) {
        return "no-cache";
    }

    const nextUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const secondsUntilNextUtcMidnight = Math.floor((nextUtcMidnight - now.getTime()) / 1000);
    return `public, max-age=${secondsUntilNextUtcMidnight}`;
};

/**
 * Builds an error response with a JSON body.
 */
const errorResponse = (statusCode, message) => ({
    statusCode,
    body: JSON.stringify({ error: message }),
    headers: {
        "Access-Control-Allow-Origin": "*",
    }
});

/**
 * Handles GET request to the API Gateway HTTP endpoint.
 */
export const lambdaHandler = async (event) => {
    const sourceCurrencySymbol = event.pathParameters?.sourceCurrencySymbol?.toUpperCase();
    if (!supportedCurrencies.has(sourceCurrencySymbol)) {
        return errorResponse(400, "Unsupported currency");
    }

    let currencyExchangeRate = await fetchExchangeRatesFromCache(sourceCurrencySymbol);
    const cacheHit = currencyExchangeRate !== null;
    // One short line per request. The currency code was checked against the allowlist above.
    console.log(JSON.stringify({ currency: sourceCurrencySymbol, cacheHit }));
    if (!cacheHit) {
        currencyExchangeRate = await fetchExchangeRateFromRemoteApi(sourceCurrencySymbol);
        if (currencyExchangeRate === null) {
            return errorResponse(502, "Exchange rates are temporarily unavailable");
        }
        await putExchangeRatesInCache(currencyExchangeRate);
    }

    const lambdaResponse = {
        rates: currencyExchangeRate.rates,
        lastUpdateDate: currencyExchangeRate.lastUpdateDate,
        responseType: cacheHit ? "cached" : "fresh"
    }

    return {
        statusCode: 200,
        body: JSON.stringify(lambdaResponse),
        headers: {
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": getCacheControlHeader(currencyExchangeRate.lastUpdateDate),
        }
    };
};
