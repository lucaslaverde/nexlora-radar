// Geocodificación inversa: convierte coordenadas en una dirección legible
// («Calle de Goya, Salamanca») para mostrarla en la ficha de persona, como Life360.
//
// Privacidad (es nuestra bandera frente a 360):
//  - En el MÓVIL instalado usamos el geocodificador del propio sistema operativo
//    (Apple / Google), así la ubicación NO sale hacia ningún tercero nuestro.
//  - En la WEB (demo) no hay geocodificador nativo, así que consultamos Nominatim
//    (OpenStreetMap) pero REDONDEANDO las coordenadas a ~100 m: nunca el punto
//    exacto. Nunca para perfilado ni publicidad.
//  - Con la «burbuja» activada no se geocodifica (el llamador lo omite).
//  - Se cachea por coordenada y solo se consulta bajo demanda (al abrir una ficha).
import { Platform } from 'react-native';
import * as Location from 'expo-location';

const cache = new Map<string, string | null>();

function makeLabel(parts: (string | null | undefined)[]): string | null {
  const p = parts.filter(Boolean) as string[];
  return p.length ? p.slice(0, 2).join(', ') : null;
}

const inflight = new Map<string, Promise<string | null>>();
// Nominatim pide como máximo 1 consulta por segundo: en web las encolamos.
let queue: Promise<unknown> = Promise.resolve();
const GAP_MS = 1100;

/** Dirección ya conocida (sin consultar), o undefined si aún no se ha pedido. */
export function cachedAddress(lat: number, lng: number): string | null | undefined {
  return cache.get(`${lat.toFixed(3)},${lng.toFixed(3)}`);
}

export function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const running = inflight.get(key);
  if (running) return running;
  const job =
    Platform.OS === 'web'
      ? (queue = queue.then(() => lookup(key, lat, lng)).then((r) => new Promise<string | null>((ok) => setTimeout(() => ok(r), GAP_MS)))) as Promise<string | null>
      : lookup(key, lat, lng);
  const p = job.finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function lookup(key: string, lat: number, lng: number): Promise<string | null> {
  if (cache.has(key)) return cache.get(key) ?? null;

  let result: string | null = null;
  try {
    if (Platform.OS !== 'web') {
      // Geocodificador del sistema: la ubicación no sale a terceros nuestros.
      const r = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      const a = r[0];
      if (a) {
        const street = a.street ? (a.streetNumber ? `${a.street} ${a.streetNumber}` : a.street) : a.name ?? null;
        const area = a.district ?? a.subregion ?? a.city ?? null;
        result = makeLabel([street, area]);
      }
    } else {
      // Web: redondeamos a ~100 m para no exponer el punto exacto.
      const rlat = Math.round(lat * 1000) / 1000;
      const rlng = Math.round(lng * 1000) / 1000;
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${rlat}&lon=${rlng}&zoom=16&addressdetails=1&accept-language=es`,
        { headers: { Accept: 'application/json' } },
      );
      if (resp.ok) {
        const d = await resp.json();
        const a = d.address ?? {};
        const street = a.road ?? a.pedestrian ?? a.footway ?? null;
        const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.city_district ?? a.city ?? a.town ?? null;
        result = makeLabel([street, area]) ?? (typeof d.display_name === 'string' ? d.display_name.split(',').slice(0, 2).join(',').trim() : null);
      }
    }
  } catch {
    result = null;
  }
  cache.set(key, result);
  return result;
}
