import { distanceMeters, formatDistance, timeAgo } from './geo';
import type { Loc, Place, RadarEvent } from './types';

export const STALE_MS = 30 * 60 * 1000;

export function placeAt(loc: Loc, places: Place[]): Place | null {
  let best: Place | null = null;
  let bestD = Infinity;
  for (const p of places) {
    const d = distanceMeters(loc.lat, loc.lng, p.lat, p.lng);
    if (d <= p.radius_m && d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

export function isStale(loc: Loc, now = Date.now()) {
  return now - new Date(loc.updated_at).getTime() > STALE_MS;
}

export function activeSos(userId: string, events: RadarEvent[], now = Date.now()): RadarEvent | null {
  for (const e of events) {
    if (now - new Date(e.created_at).getTime() > 60 * 60 * 1000) break;
    if (e.user_id !== userId) continue;
    if (e.type === 'checkin') return null; // un "estoy bien" posterior cancela el SOS
    if (e.type === 'sos' || e.type === 'crash') return e;
  }
  return null;
}

/** Texto corto tipo "En Casa · hace 2 min" o "🚗 45 km/h · a 3,2 km". */
export function statusLine(
  loc: Loc | undefined,
  places: Place[],
  myLoc: Loc | undefined,
  isMe: boolean,
  sharing: boolean,
): string {
  if (!sharing) return '⏸️ Ubicación en pausa';
  if (!loc) return 'Aún no ha compartido su ubicación';
  const parts: string[] = [];
  if (loc.bubble_radius_m) {
    const km = loc.bubble_radius_m >= 1000 ? `${loc.bubble_radius_m / 1000} km` : `${loc.bubble_radius_m} m`;
    return `🫧 Burbuja: zona de ${km} · ${timeAgo(loc.updated_at)}`;
  }
  const place = placeAt(loc, places);
  const kmh = loc.speed != null ? loc.speed * 3.6 : 0;
  if (kmh > 25 || loc.activity === 'driving') parts.push(`🚗 Conduciendo${kmh > 5 ? ` · ${Math.round(kmh)} km/h` : ''}`);
  else if (place) parts.push(`En ${place.name}`);
  if (!isMe && myLoc && !place) parts.push(`a ${formatDistance(distanceMeters(myLoc.lat, myLoc.lng, loc.lat, loc.lng))}`);
  parts.push(timeAgo(loc.updated_at));
  return parts.join(' · ');
}
