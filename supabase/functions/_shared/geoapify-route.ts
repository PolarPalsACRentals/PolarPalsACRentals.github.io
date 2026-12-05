export async function geoapifyDrivingMiles(key: string, origin: string, destination: string, roundTrip: boolean, fetcher: typeof fetch = fetch) {
  const get = async (url: URL) => {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Provider request failed.');
      return await response.json();
    } catch {
      // Never expose the request URL: Geoapify authenticates with a query key.
      throw new Error('Geoapify could not complete the lookup. Check the key, quota and addresses, or enter mileage manually.');
    }
  };
  const geocode = async (address: string) => {
    const url = new URL('https://api.geoapify.com/v1/geocode/search');
    url.search = new URLSearchParams({ text: address, format: 'json', limit: '1', filter: 'countrycode:us', apiKey: key }).toString();
    const data = await get(url);
    const match = data.results?.[0];
    if (!match || !['building','amenity'].includes(match.result_type) ||
      typeof match.rank?.confidence !== 'number' || match.rank.confidence < 0.8 ||
      typeof match.lat !== 'number' || typeof match.lon !== 'number' ||
      !Number.isFinite(match.lat) || !Number.isFinite(match.lon) || Math.abs(match.lat) > 90 || Math.abs(match.lon) > 180) {
      throw new Error('A precise street-address match was not found. Include the street number, city, state and ZIP, or enter actual mileage manually.');
    }
    return { lat: match.lat, lon: match.lon, formatted: String(match.formatted || address) };
  };
  const from = await geocode(origin), to = await geocode(destination);
  const points = [`${from.lat},${from.lon}`, `${to.lat},${to.lon}`];
  if (roundTrip) points.push(points[0]);
  const url = new URL('https://api.geoapify.com/v1/routing');
  url.search = new URLSearchParams({ waypoints: points.join('|'), mode: 'drive', units: 'metric', apiKey: key }).toString();
  const data = await get(url);
  const route = data.features?.[0]?.properties;
  if (!route || typeof route.distance !== 'number' || !Number.isFinite(route.distance) || route.distance < 0 ||
    String(route.distance_units).toLowerCase() !== 'meters') throw new Error('No valid driving route found. Enter actual mileage manually.');
  return { totalMiles: Math.round(route.distance / 1609.344 * 1000) / 1000, matchedOrigin: from.formatted, matchedDestination: to.formatted };
}
