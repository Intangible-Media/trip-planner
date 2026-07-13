// Turns a free-text location ("Shibuya, Tokyo") into lat/lng using OpenStreetMap's
// free Nominatim search -- no API key needed. Results are cached in memory per
// session and geocoding only ever runs once per item (when its location text
// changes), so we stay well within Nominatim's fair-use rate limits.

const Geocode = (() => {
  const cache = new Map();

  async function lookup(text) {
    const query = (text || "").trim();
    if (!query) return null;
    if (cache.has(query)) return cache.get(query);

    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query + ", Japan")}`;
    let result = null;
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const data = await res.json();
        if (data && data[0]) {
          result = { lat: Number(data[0].lat), lng: Number(data[0].lon) };
        }
      }
    } catch {
      result = null;
    }

    cache.set(query, result);
    return result;
  }

  return { lookup };
})();
