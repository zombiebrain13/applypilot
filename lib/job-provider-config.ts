export function isJobSearchProviderConfigured() {
  return Boolean(process.env.JSEARCH_RAPIDAPI_KEY || process.env.RAPIDAPI_KEY)
    || Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY)
    || Boolean(process.env.SERPAPI_API_KEY);
}
