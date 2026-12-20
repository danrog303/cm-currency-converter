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
    let exchangeRateJson;
    try {
        exchangeRateJson = await fetch(exchangeRateEndpoint);
    } catch (error) {
        // node-fetch puts the request URL, and with it the API key, in its error message.
        throw new Error(`Exchange Rates API request failed: ${error.code ?? error.type ?? error.name}`);
    }

    const exchangeRateData = await exchangeRateJson.json().catch(() => null);
    if (!exchangeRateJson.ok || exchangeRateData?.result !== "success") {
        const errorType = exchangeRateData?.["error-type"] ?? "unknown";
        throw new Error(`Exchange Rates API request failed: HTTP ${exchangeRateJson.status}, error type: ${errorType}`);
    }

    const rates = exchangeRateData['conversion_rates'];
    const lastUpdateDate = new Date(exchangeRateData['time_last_update_utc']).toISOString().slice(0, 10);
    return {sourceCurrency, rates, lastUpdateDate};
};

/**
 * Handles GET request to the API Gateway HTTP endpoint.
 */
export const lambdaHandler = async (event) => {
    let { sourceCurrencySymbol } = event.pathParameters;
    sourceCurrencySymbol = sourceCurrencySymbol.toUpperCase();

    let currencyExchangeRate = await fetchExchangeRatesFromCache(sourceCurrencySymbol);
    const cacheHit = currencyExchangeRate !== null;
    // One short line per request. JSON.stringify escapes the user-supplied path parameter,
    // and slice() caps its length, so it cannot inject or bloat log lines.
    console.log(JSON.stringify({ currency: sourceCurrencySymbol.slice(0, 16), cacheHit }));
    if (!cacheHit) {
        currencyExchangeRate = await fetchExchangeRateFromRemoteApi(sourceCurrencySymbol);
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
        }
    };
};
