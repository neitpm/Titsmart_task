const geocodeCache = new Map<string, string>();

/**
 * Reverse geocode GPS coordinates to a concise Vietnamese street/ward/district/city address.
 * Always resolves (never throws) and enforces a 3000ms timeout so attendance is never blocked.
 */
export async function reverseGeocodeCoords(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey) || null;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3000);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&accept-language=vi`;

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const data = await res.json();
    const addr = data?.address || {};
    const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
    const ward = addr.suburb || addr.quarter || addr.neighbourhood || addr.village || '';
    const district = addr.city_district || addr.town || addr.county || '';
    const city = addr.city || addr.state || '';

    const parts = [street, ward, district, city].filter((p) => String(p || '').trim().length > 0);
    let formatted = parts.join(', ');

    if (!formatted && typeof data?.display_name === 'string') {
      formatted = data.display_name
        .split(',')
        .slice(0, 4)
        .map((s: string) => s.trim())
        .filter(Boolean)
        .join(', ');
    }

    if (formatted) {
      geocodeCache.set(cacheKey, formatted);
      return formatted;
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
