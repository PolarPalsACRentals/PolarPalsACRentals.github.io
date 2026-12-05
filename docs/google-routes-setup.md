# Google Routes Setup for Polar Pals

The admin trip estimator sends the saved headquarters and destination addresses to Google Routes from a Supabase server function. The browser never receives the API key. Round trips calculate outbound and return routes separately; manual mileage is available without a Google account.

## Enable address based estimates

1. Sign into [Google Cloud Console](https://console.cloud.google.com/) and select or create a Polar Pals project.
2. Attach a billing account, then enable **Routes API** in **APIs and Services → Library**.
3. Create an API key under **APIs and Services → Credentials**. Restrict its API access to Routes API. Do not apply a website referrer restriction to this server key. If application restrictions by IP are desired, the function needs a stable egress IP configured first.
4. Set a daily request quota and a billing alert. Alerts notify; quotas limit usage. Every round-trip estimate uses two route requests. Repeated clicks and retries also count.
5. Save the key using a hidden terminal prompt. Do not add it to `config.js`, GitHub, or chat:

```bash
read -rsp "Google Routes API key: " POLAR_PALS_MAPS_KEY
printf '\n'
(umask 077; printf 'GOOGLE_MAPS_API_KEY=%s\n' "$POLAR_PALS_MAPS_KEY" > "$HOME/.supabase/polar-pals-google-maps.env")
unset POLAR_PALS_MAPS_KEY
```

Deploy the saved secret using the Polar Pals CLI token:

```bash
SUPABASE_ACCESS_TOKEN="$(cat "$HOME/.supabase/polar-pals-access-token")" supabase secrets set --env-file "$HOME/.supabase/polar-pals-google-maps.env" --project-ref xfnliyzolacyplkvzbfg
```

## Pricing

As checked on December 5, 2026, Google's global price list includes 10,000 monthly free requests for Compute Routes Essentials, then $5 per 1,000 requests in the first paid tier. This implementation requests a basic driving route and distance only, without traffic-aware or advanced route options. A round-trip estimate uses two requests. Google requires billing to be enabled even within free usage. Other Google services and higher feature tiers have separate pricing.

For a small operation, a quota of 100 route requests per day would support approximately 50 round-trip estimates daily and stay below 10,000 monthly requests if that is the only usage sharing the applicable allowance. Confirm the current price and billing-account-wide usage in Google Cloud.

Sources: [Google pricing](https://developers.google.com/maps/billing-and-pricing/pricing), [Routes billing and quotas](https://developers.google.com/maps/documentation/routes/usage-and-billing), [Routes API request fields](https://developers.google.com/maps/documentation/routes/compute_route_directions).

## Verify

Save the full headquarters address, MPG and fuel price in the admin analytics settings. Select a customer in the operations form and check the populated address, choose round trip or one way, then click **Calculate miles from addresses**. Confirm total distance against Google Maps and save a planned operation first. If Google reports no route, billing/access is disabled, or the key is absent, the form shows the error and accepts manually entered total miles. It never substitutes straight-line distance for driving mileage.
