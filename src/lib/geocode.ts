// Geocodificación inversa: convierte coordenadas en una dirección legible
// («Calle de Goya, Salamanca») para mostrarla en la ficha de persona, como Life360.
//
// Usa Nominatim (OpenStreetMap), sin clave. Se cachea por coordenada redondeada
// para no repetir llamadas, y solo se consulta bajo demanda (al abrir una ficha),
// no de forma masiva. Nota de privacidad: es el navegador de quien MIRA el que
// pide la dirección de un punto ya compartido dentro del círculo; nosotros no
// enviamos ubicaciones a terceros con fines de perfilado ni publicidad.

const cache = new Map<string, string | null>();

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=es`,
      { headers: { Accept: 'application/json' } },
    );
    if (!r.ok) {
      cache.set(key, null);
      return null;
    }
    const d = await r.json();
    const a = d.address ?? {};
    const street = a.road ? (a.house_number ? `${a.road} ${a.house_number}` : a.road) : a.pedestrian ?? a.footway ?? null;
    const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.city_district ?? null;
    const city = a.city ?? a.town ?? a.village ?? a.municipality ?? null;
    const parts = [street, area ?? city].filter(Boolean) as string[];
    const label = parts.length ? parts.slice(0, 2).join(', ') : typeof d.display_name === 'string' ? d.display_name.split(',').slice(0, 2).join(',').trim() : null;
    cache.set(key, label);
    return label;
  } catch {
    cache.set(key, null);
    return null;
  }
}
