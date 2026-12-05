export async function drivingMiles(key: string, origin: string, destination: string, roundTrip: boolean, fetcher: typeof fetch = fetch) {
  const route = async (from: string, to: string) => {
    const response = await fetcher('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.distanceMeters' },
      body: JSON.stringify({ origin: { address: from }, destination: { address: to }, travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('The driving route service could not calculate a route. Check the address and Routes API configuration, or enter miles manually.');
    const data = await response.json();
    const meters = data.routes?.[0]?.distanceMeters;
    if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) throw new Error('No driving route found. Enter miles manually.');
    return meters;
  };
  let meters = await route(origin, destination);
  if (roundTrip) meters += await route(destination, origin);
  return Math.round(meters / 1609.344 * 1000) / 1000;
}

// Older clients omit origin and retain the saved-headquarters default. New
// clients send the origin actually shown in the operation form.
export function resolveTripOrigin(value: unknown, headquarters: string) {
  const origin = value === undefined ? headquarters : value;
  if (typeof origin !== 'string' || !origin.trim() || origin.length > 1000) {
    throw new Error('Enter an origin address, or choose Use saved headquarters.');
  }
  return origin.trim();
}
