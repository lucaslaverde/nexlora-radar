// Detección automática de trayectos en coche e informe de conducción (como Life360 Driving).
// Funciona solo con las lecturas del GPS, también con la app cerrada (app instalada).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type * as Location from 'expo-location';
import { AppState } from 'react-native';
import { suspectCrash } from './crash';
import { getBubble, snapToBubble } from './bubble';
import { distanceMeters } from './geo';
import { insertOrQueue } from './outbox';
import type { Place } from './types';

const KEY = 'radar.trip';
const PREF_LIMIT = 'radar.speedLimitKmh';

const START_SPEED = 7; // m/s ≈ 25 km/h
const MOVING_SPEED = 3; // m/s
const STOP_AFTER_MS = 4 * 60 * 1000; // 4 min parado = fin del trayecto
const HARD_BRAKE = -3.5; // m/s²
const RAPID_ACCEL = 3.0; // m/s²

type Sample = { t: number; lat: number; lng: number; v: number };
type TripState = {
  active: boolean;
  pending: number;
  startedAt: number;
  last?: Sample;
  lastMovingAt: number;
  lastEventAt: number;
  distance: number;
  topSpeed: number;
  brakes: number;
  accels: number;
  speedingS: number;
  phoneS: number;
  path: [number, number][];
  start?: Sample;
};

const fresh = (): TripState => ({
  active: false,
  pending: 0,
  startedAt: 0,
  lastMovingAt: 0,
  lastEventAt: 0,
  distance: 0,
  topSpeed: 0,
  brakes: 0,
  accels: 0,
  speedingS: 0,
  phoneS: 0,
  path: [],
});

export async function getSpeedLimitKmh(): Promise<number> {
  const v = Number(await AsyncStorage.getItem(PREF_LIMIT));
  return v >= 60 && v <= 200 ? v : 120;
}
export async function setSpeedLimitKmh(v: number) {
  await AsyncStorage.setItem(PREF_LIMIT, String(v));
}

async function load(): Promise<TripState> {
  try {
    return { ...fresh(), ...JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') };
  } catch {
    return fresh();
  }
}
const save = (s: TripState) => AsyncStorage.setItem(KEY, JSON.stringify(s));

export async function isDriving(): Promise<boolean> {
  return (await load()).active;
}

/** Puntuación 0-100 como la de Life360: resta por frenazos, acelerones y exceso de velocidad. */
export function tripScore(t: { hard_brakes: number; rapid_accels: number; speeding_s: number; phone_use_s: number; duration_s: number }) {
  const hours = Math.max(t.duration_s / 3600, 0.25);
  const perHour = (n: number) => n / hours;
  const penalty =
    perHour(t.hard_brakes) * 6 + perHour(t.rapid_accels) * 4 + (t.speeding_s / Math.max(t.duration_s, 1)) * 60 + (t.phone_use_s / Math.max(t.duration_s, 1)) * 30;
  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

function simplify(path: [number, number][], max = 200): [number, number][] {
  if (path.length <= max) return path;
  const step = path.length / max;
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) out.push(path[Math.floor(i * step)]);
  out.push(path[path.length - 1]);
  return out;
}

function nearestPlace(lat: number, lng: number, places: Place[]): string | null {
  for (const p of places) if (distanceMeters(lat, lng, p.lat, p.lng) <= p.radius_m + 100) return p.name;
  return null;
}

/**
 * Procesa una lectura de ubicación. Devuelve si ahora mismo estás conduciendo
 * y si hay que cambiar el modo del GPS (más lecturas mientras conduces).
 */
export async function processDriving(
  userId: string,
  loc: Location.LocationObject,
  ctx: { places: Place[]; circleIds: string[] },
): Promise<{ driving: boolean; modeChanged: boolean }> {
  const s = await load();
  const t = loc.timestamp || Date.now();
  const { latitude: lat, longitude: lng } = loc.coords;
  let v = loc.coords.speed != null && loc.coords.speed >= 0 ? loc.coords.speed : -1;
  if (v < 0 && s.last) {
    const dt = (t - s.last.t) / 1000;
    v = dt > 0 ? distanceMeters(s.last.lat, s.last.lng, lat, lng) / dt : 0;
  }
  if (v < 0) v = 0;
  const sample: Sample = { t, lat, lng, v };
  const wasActive = s.active;

  if (!s.active) {
    if (v >= START_SPEED) {
      s.pending += 1;
      if (!s.start) s.start = s.last && s.last.v > 1 ? s.last : sample;
      if (s.pending >= 2) {
        Object.assign(s, { ...fresh(), active: true, startedAt: s.start.t, start: s.start, lastMovingAt: t });
        s.path = [[s.start.lat, s.start.lng], [lat, lng]];
        s.distance = distanceMeters(s.start.lat, s.start.lng, lat, lng);
        s.topSpeed = v;
      }
    } else {
      s.pending = 0;
      s.start = undefined;
    }
    s.last = sample;
    await save(s);
    return { driving: s.active, modeChanged: s.active !== wasActive };
  }

  // --- En trayecto ---
  const prev = s.last;
  if (prev && t > prev.t) {
    const dt = (t - prev.t) / 1000;
    const d = distanceMeters(prev.lat, prev.lng, lat, lng);
    if (d / Math.max(dt, 1) < 70) s.distance += d; // descarta saltos absurdos del GPS (>250 km/h)
    if (dt <= 8) {
      const a = (v - prev.v) / dt;
      const debounce = t - s.lastEventAt > 10_000;
      if (a <= HARD_BRAKE && debounce) {
        s.brakes += 1;
        s.lastEventAt = t;
      } else if (a >= RAPID_ACCEL && debounce) {
        s.accels += 1;
        s.lastEventAt = t;
      }
      // Posible accidente: de más de 50 km/h a casi parado en pocos segundos.
      if (prev.v >= 13.9 && v <= 1.5 && dt <= 6) suspectCrash('frenazo brusco hasta pararse').catch(() => {});
    }
    const limit = (await getSpeedLimitKmh()) / 3.6;
    if (v > limit) s.speedingS += Math.min(dt, 30);
    if (AppState.currentState === 'active' && v > MOVING_SPEED) s.phoneS += Math.min(dt, 30);
  }
  s.topSpeed = Math.max(s.topSpeed, v);
  if (v > MOVING_SPEED) s.lastMovingAt = t;
  const lastPt = s.path[s.path.length - 1];
  if (!lastPt || distanceMeters(lastPt[0], lastPt[1], lat, lng) > 25) s.path.push([lat, lng]);
  s.last = sample;

  if (t - s.lastMovingAt >= STOP_AFTER_MS) {
    await finishTrip(userId, s, ctx);
    await save({ ...fresh(), last: sample });
    return { driving: false, modeChanged: true };
  }
  await save(s);
  return { driving: true, modeChanged: false };
}

async function finishTrip(userId: string, s: TripState, ctx: { places: Place[]; circleIds: string[] }) {
  const end = s.last;
  if (!end || !s.start) return;
  const endT = s.lastMovingAt || end.t;
  const duration = Math.round((endT - s.startedAt) / 1000);
  if (s.distance < 500 || duration < 90) return; // demasiado corto: no era un trayecto
  const row = {
    user_id: userId,
    started_at: new Date(s.startedAt).toISOString(),
    ended_at: new Date(endT).toISOString(),
    start_lat: s.start.lat,
    start_lng: s.start.lng,
    end_lat: end.lat,
    end_lng: end.lng,
    start_place: nearestPlace(s.start.lat, s.start.lng, ctx.places),
    end_place: nearestPlace(end.lat, end.lng, ctx.places),
    distance_m: Math.round(s.distance),
    duration_s: duration,
    top_speed: s.topSpeed,
    avg_speed: duration > 0 ? s.distance / duration : 0,
    hard_brakes: s.brakes,
    rapid_accels: s.accels,
    speeding_s: Math.round(s.speedingS),
    phone_use_s: Math.round(s.phoneS),
    score: 100,
    path: simplify(s.path),
  };
  row.score = tripScore(row);
  // Con burbuja activa no se sube el recorrido exacto (revelaría dónde estás): solo las cifras.
  const bubble = await getBubble();
  if (bubble) {
    const a = snapToBubble(s.start.lat, s.start.lng, bubble.radius);
    const b = snapToBubble(end.lat, end.lng, bubble.radius);
    Object.assign(row, { start_lat: a.lat, start_lng: a.lng, end_lat: b.lat, end_lng: b.lng, start_place: null, end_place: null, path: [] });
  }
  await insertOrQueue('trips', [row as unknown as Record<string, unknown>]);
  const limit = await getSpeedLimitKmh();
  if (s.topSpeed * 3.6 > limit + 10 && ctx.circleIds.length) {
    await insertOrQueue(
      'events',
      ctx.circleIds.map((circle_id) => ({
        circle_id,
        user_id: userId,
        type: 'speeding',
        message: `Llegó a ${Math.round(s.topSpeed * 3.6)} km/h en un trayecto de ${(s.distance / 1000).toFixed(1)} km.`,
        lat: bubble ? null : end.lat,
        lng: bubble ? null : end.lng,
      })),
    );
  }
}

export async function resetDriving() {
  await AsyncStorage.removeItem(KEY);
}
