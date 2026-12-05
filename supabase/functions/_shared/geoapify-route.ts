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
  const normalizeStreet = (value: string) => value.toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).map((word) => ({
      drive: 'dr', road: 'rd', street: 'st', avenue: 'ave', boulevard: 'blvd', lane: 'ln',
      court: 'ct', circle: 'cir', highway: 'hwy', parkway: 'pkwy', place: 'pl', terrace: 'ter',
      north: 'n', south: 's', east: 'e', west: 'w'
    }[word] || word)).join(' ');
  const geocode = async (address: string, label: string) => {
    const url = new URL('https://api.geoapify.com/v1/geocode/search');
    url.search = new URLSearchParams({ text: address, format: 'json', limit: '1', filter: 'countrycode:us', apiKey: key }).toString();
    const data = await get(url);
    const match = data.results?.[0];
    const house = address.match(/^\s*(\d+[a-z]?(?:-\d+[a-z]?)?)\b/i)?.[1];
    const zip = address.match(/\b(\d{5})(?:-\d{4})?\s*(?:,?\s*(?:USA|US|United States(?: of America)?))?\s*$/i)?.[1];
    const street = house ? address.split(',')[0].replace(new RegExp('^\\s*' + house, 'i'), '')
      .replace(/\s+(?:apt\.?|unit|suite|#)\s*.*$/i, '') : '';
    const houseMatches = Boolean(house && String(match?.housenumber).toLowerCase() === house.toLowerCase());
    const zipMatches = Boolean(zip && String(match?.postcode).slice(0,5) === zip);
    const exactComponents = houseMatches && zipMatches && normalizeStreet(street) === normalizeStreet(String(match?.street || ''));
    const confidence = match?.rank?.confidence;
    const needsConfirmation = typeof confidence === 'number' && confidence >= 0.5 && confidence < 0.8 && exactComponents;
    if (!match || !['building','amenity'].includes(match.result_type) ||
      typeof confidence !== 'number' || (confidence < 0.8 && !needsConfirmation) ||
      (house && !houseMatches) || (zip && !zipMatches) ||
      typeof match.lat !== 'number' || typeof match.lon !== 'number' ||
      !Number.isFinite(match.lat) || !Number.isFinite(match.lon) || Math.abs(match.lat) > 90 || Math.abs(match.lon) > 180) {
      throw new Error(`The ${label} address could not be matched precisely. Use: street number and street, city, state ZIP (for example, 100 Main St, Richmond, VA 23220). Check the house number and ZIP, or enter mileage manually.`);
    }
    return { lat: match.lat, lon: match.lon, formatted: String(match.formatted || address), needsConfirmation };
  };
  const from = await geocode(origin, 'headquarters'), to = await geocode(destination, 'destination');
  const points = [`${from.lat},${from.lon}`, `${to.lat},${to.lon}`];
  if (roundTrip) points.push(points[0]);
  const url = new URL('https://api.geoapify.com/v1/routing');
  url.search = new URLSearchParams({ waypoints: points.join('|'), mode: 'drive', units: 'metric', apiKey: key }).toString();
  const data = await get(url);
  const route = data.features?.[0]?.properties;
  if (!route || typeof route.distance !== 'number' || !Number.isFinite(route.distance) || route.distance < 0 ||
    String(route.distance_units).toLowerCase() !== 'meters') throw new Error('No valid driving route found. Enter actual mileage manually.');
  return { totalMiles: Math.round(route.distance / 1609.344 * 1000) / 1000, matchedOrigin: from.formatted, matchedDestination: to.formatted, requiresAddressConfirmation: from.needsConfirmation || to.needsConfirmation };
}
