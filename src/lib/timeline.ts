// Línea de tiempo del día (como el historial de Life360): convierte los puntos GPS
// en PARADAS («Casa 0:00–7:48») y TRAYECTOS («🚗 4,1 km · 22 min»).
// Funciona igual con datos reales (location_history) y con la demo.
import { distanceMeters } from './geo';

export type TPoint = { lat: number; lng: number; t: number }; // t en ms, del más antiguo al más reciente

export type Stay = { kind: 'stay'; lat: number; lng: number; start: number; end: number; i0: number; i1: number };
export type Move = { kind: 'drive' | 'walk'; start: number; end: number; km: number; maxKmh: number; i0: number; i1: number };
export type Segment = Stay | Move;

const STAY_RADIUS_M = 150; // moverse menos que esto = sigue en el mismo sitio
const STAY_MIN_MS = 4 * 60_000; // y al menos 4 minutos para contar como parada

export function toTPoints(rows: { lat: number; lng: number; recorded_at: string }[]): TPoint[] {
  return rows
    .map((r) => ({ lat: r.lat, lng: r.lng, t: new Date(r.recorded_at).getTime() }))
    .sort((a, b) => a.t - b.t);
}

export function buildTimeline(pts: TPoint[]): Segment[] {
  const out: Segment[] = [];
  const n = pts.length;
  let moveStart: number | null = null;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && distanceMeters(pts[i].lat, pts[i].lng, pts[j + 1].lat, pts[j + 1].lng) < STAY_RADIUS_M) j++;
    if (pts[j].t - pts[i].t >= STAY_MIN_MS || (j === n - 1 && j > i && moveStart === null)) {
      if (moveStart !== null && moveStart < i) pushMove(out, pts, moveStart, i);
      let lat = 0;
      let lng = 0;
      for (let k = i; k <= j; k++) {
        lat += pts[k].lat;
        lng += pts[k].lng;
      }
      const c = j - i + 1;
      const prev = out[out.length - 1];
      // Dos paradas seguidas en el mismo sitio (un salto del GPS) → una sola.
      if (prev?.kind === 'stay' && distanceMeters(prev.lat, prev.lng, lat / c, lng / c) < STAY_RADIUS_M) {
        prev.end = pts[j].t;
        prev.i1 = j;
      } else out.push({ kind: 'stay', lat: lat / c, lng: lng / c, start: pts[i].t, end: pts[j].t, i0: i, i1: j });
      moveStart = j;
      i = j + 1;
    } else {
      if (moveStart === null) moveStart = i;
      i++;
    }
  }
  if (moveStart !== null && moveStart < n - 1) pushMove(out, pts, moveStart, n - 1);
  return out;
}

function pushMove(out: Segment[], pts: TPoint[], a: number, b: number) {
  let m = 0;
  let maxKmh = 0;
  for (let k = a + 1; k <= b; k++) {
    const d = distanceMeters(pts[k - 1].lat, pts[k - 1].lng, pts[k].lat, pts[k].lng);
    m += d;
    const dt = (pts[k].t - pts[k - 1].t) / 1000;
    if (dt > 0) maxKmh = Math.max(maxKmh, (d / dt) * 3.6);
  }
  if (m < 80) return; // movimientos mínimos: ruido del GPS
  const avgKmh = (m / 1000) / Math.max(1 / 60, (pts[b].t - pts[a].t) / 3_600_000);
  out.push({ kind: avgKmh > 12 || maxKmh > 30 ? 'drive' : 'walk', start: pts[a].t, end: pts[b].t, km: m / 1000, maxKmh, i0: a, i1: b });
}

/** Posición interpolada en el instante t (para reproducir el recorrido). */
export function positionAtTime(pts: TPoint[], t: number): { lat: number; lng: number; idx: number } {
  if (!pts.length) return { lat: 0, lng: 0, idx: 0 };
  if (t <= pts[0].t) return { ...pts[0], idx: 0 };
  let lo = 0;
  let hi = pts.length - 1;
  if (t >= pts[hi].t) return { ...pts[hi], idx: hi };
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const f = (t - a.t) / (b.t - a.t || 1);
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, idx: lo };
}

export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function duration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
