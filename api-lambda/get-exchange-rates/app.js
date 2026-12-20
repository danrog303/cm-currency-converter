import fetch from "node-fetch";
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { DynamoDBClient, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";

const awsRegion = process.env.AWS_LAMBDA_REGION;
const exchangeRatesApiKeyParameterName = process.env.EXCHANGE_RATES_API_KEY_PARAMETER;
const dynamoDBCacheTableName = process.env.DYNAMODB_CACHE_TABLE;
const dynamoDB = new DynamoDBClient({ region: awsRegion });
const ssm = new SSMClient({ region: awsRegion });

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
 */
const fetchExchangeRateFromRemoteApi = async (sourceCurrency) => {
    const exchangeRatesApiKey = await getExchangeRatesApiKey();
    const exchangeRateEndpoint = `https://v6.exchangerate-api.com/v6/${exchangeRatesApiKey}/latest/${sourceCurrency}`;
    const exchangeRateJson = await fetch(exchangeRateEndpoint);
    const exchangeRateData = await exchangeRateJson.json();

    const rates = exchangeRateData['conversion_rates'];
    const lastUpdateDate = new Date(exchangeRateData['time_last_update_utc']).toISOString().slice(0, 10);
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
 * Handles GET request to the API Gateway HTTP endpoint.
 */
export const lambdaHandler = async (event) => {
    console.log("Currency exchange rate request received:", JSON.stringify(event));
    let { sourceCurrencySymbol } = event.pathParameters;
    sourceCurrencySymbol = sourceCurrencySymbol.toUpperCase();
    
    console.log("Fetching exchange rate from cache");
    let cacheHit = true;
    let currencyExchangeRate = await fetchExchangeRatesFromCache(sourceCurrencySymbol);
    if (currencyExchangeRate === null) {
        console.log("Cache miss, fetching exchange rate from remote API");
        cacheHit = false;
        currencyExchangeRate = await fetchExchangeRateFromRemoteApi(sourceCurrencySymbol);
        await putExchangeRatesInCache(currencyExchangeRate);
    }

    const lambdaResponse = {
        rates: currencyExchangeRate.rates,
        lastUpdateDate: currencyExchangeRate.lastUpdateDate,
        responseType: cacheHit ? "cached" : "fresh"
    }

    console.log("Currency exchange rate response:", JSON.stringify(lambdaResponse));
    return {
        statusCode: 200,
        body: JSON.stringify(lambdaResponse),
        headers: {
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": getCacheControlHeader(currencyExchangeRate.lastUpdateDate),
        }
    };
};
