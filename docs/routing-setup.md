# Address Based Driving Distance Setup

Polar Pals can calculate driving distance from the operation’s origin to a customer or supplier address using Geoapify or Google Routes. Manual total mileage also works without an external account. Neither API key is shipped to the browser.

## Geoapify free account

Geoapify is the simpler option when Google Cloud billing is unavailable. As checked on December 5, 2026, its free plan permits commercial production use with attribution, includes 3,000 credits per day, and does not require a credit card. It still requires a free account and API key. See [current pricing](https://www.geoapify.com/pricing/).

1. Create a free account at [Geoapify](https://myprojects.geoapify.com/).
2. Create a Polar Pals project and copy its API key. A server key must not have browser referrer restrictions; restrict API access to geocoding and routing if the account supports those restrictions.
3. Save the key with a hidden terminal prompt:

```bash
read -rsp "Geoapify API key: " POLAR_PALS_GEO_KEY
printf '\n'
(umask 077; printf 'GEOAPIFY_API_KEY=%s\n' "$POLAR_PALS_GEO_KEY" > "$HOME/.supabase/polar-pals-geoapify.env")
unset POLAR_PALS_GEO_KEY
```

Deploy the saved secret using the Polar Pals CLI account:

```bash
SUPABASE_ACCESS_TOKEN="$(cat "$HOME/.supabase/polar-pals-access-token")" supabase secrets set --env-file "$HOME/.supabase/polar-pals-geoapify.env" --project-ref xfnliyzolacyplkvzbfg
```

The server uses Geoapify when this key is present, otherwise Google Routes when its key is present. A provider error asks you to correct the address or enter mileage manually; it does not silently switch providers or guess a straight-line distance.

Each Geoapify estimate geocodes two US street addresses and computes a driving route. A round trip has three waypoints: headquarters, destination, headquarters. For a route under 500 km, the current pricing formula uses approximately four credits for a round-trip estimate: two geocodes plus two route legs. Longer routes and repeated lookups can consume more. Review [credit calculations](https://www.geoapify.com/pricing-details/) and project usage rather than assuming an unlimited free service.

The form displays matched addresses and the total driving distance. City, postcode and street-only matches are rejected. A lower-confidence building match can be used only when the house number, normalized street and ZIP agree exactly, and the admin explicitly confirms the matched addresses. This supports rural mailing cities that differ from county labels without silently routing to another house. Check the addresses and distance before saving an operation. Attribution appears beside the operation estimator.

## Google Routes alternative

If Google Cloud becomes available, follow [Google Routes setup and pricing](google-routes-setup.md). Google is optional when Geoapify is configured.

## Starting the estimator

Save headquarters, vehicle MPG and fuel price in admin Analytics. Choose a customer to populate their saved address, or type a supplier address for a pickup. The origin defaults to the saved headquarters, but can be changed for a single trip. **Use saved headquarters** restores the default without changing business settings. Select one way or round trip and click **Calculate miles from addresses**. The saved total already includes the return leg when round trip is selected.
