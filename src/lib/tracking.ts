// Rastreo de ubicación: primer plano (watchPosition) + segundo plano (TaskManager).
// Este archivo se importa al principio de src/app/_layout.tsx para que la
// tarea de segundo plano exista antes de que arranque la navegación.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Battery from 'expo-battery';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getBubble, snapToBubble } from './bubble';
import { checkCrashTimeout } from './crash';
import { fireReminders } from './reminders';
import { processDriving } from './driving';
import { distanceMeters } from './geo';
import { flushOutbox, insertOrQueue } from './outbox';
import { isConfigured, supabase } from './supabase';
import type { Place } from './types';

export const LOCATION_TASK = 'nexlora-radar-location';

/** Expo Go no permite ubicación en segundo plano: hace falta la app instalada (build). */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
export const isWeb = Platform.OS === 'web';
/** Solo la app instalada (no Expo Go ni el navegador) puede seguir la ubicación con la app cerrada. */
export const backgroundAvailable = !isExpoGo && !isWeb;

const K = {
  sharing: 'radar.sharing',
  lastSent: 'radar.lastSent',
  lastHistory: 'radar.lastHistory',
  placesCache: 'radar.placesCache',
  insideState: 'radar.insideState',
  lowBatteryAlerted: 'radar.lowBatteryAlerted',
  batterySaver: 'radar.batterySaver',
  lastCircles: 'radar.lastCircles',
};

const ENTER_MARGIN = 0; // dentro si distancia <= radio
const EXIT_MARGIN = 60; // fuera solo si distancia > radio + 60 m (evita avisos falsos por el GPS)
const MAX_ACCURACY = 250; // ignorar lecturas peores que 250 m
const LOW_BATTERY = 0.15;

// ---------------------------------------------------------------------------
// Tarea de segundo plano
// ---------------------------------------------------------------------------
try {
  if (!TaskManager.isTaskDefined(LOCATION_TASK)) {
    TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      const latest = data.locations[data.locations.length - 1];
      await reportLocation(latest).catch(() => {});
    });
  }
} catch {
  // TaskManager no disponible (Expo Go en Android). El primer plano sigue funcionando.
}

// ---------------------------------------------------------------------------
// Estado local
// ---------------------------------------------------------------------------
export async function setSharingLocal(on: boolean) {
  await AsyncStorage.setItem(K.sharing, on ? '1' : '0');
}
async function sharingLocal(): Promise<boolean> {
  return (await AsyncStorage.getItem(K.sharing)) !== '0';
}

async function readJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** circleIds: todos mis círculos (para el SOS). sharedIds: en los que NO he pausado mi ubicación. */
type PlacesCache = { at: number; circleIds: string[]; sharedIds?: string[]; places: Place[] };

/** Llamar cuando cambian los lugares o los círculos para que el geofence los recargue. */
export async function invalidatePlacesCache() {
  await AsyncStorage.removeItem(K.placesCache);
}

async function getPlaces(userId: string): Promise<PlacesCache> {
  const cached = await readJSON<PlacesCache | null>(K.placesCache, null);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached;
  // Copia de seguridad que NO se borra al invalidar: sirve sin conexión.
  const backup = () => readJSON<PlacesCache>(K.lastCircles, { at: 0, circleIds: [], places: [] });
  type Row = { circle_id: string; sharing?: boolean };
  let res = await supabase.from('circle_members').select('circle_id,sharing').eq('user_id', userId);
  // Base de datos sin v7 todavía (no existe la columna): seguir como antes.
  if (res.error && /sharing/.test(res.error.message ?? '')) res = await supabase.from('circle_members').select('circle_id').eq('user_id', userId) as typeof res;
  if (res.error) return cached ?? (await backup());
  const rows = (res.data ?? []) as Row[];
  const circleIds = rows.map((m) => m.circle_id);
  const sharedIds = rows.filter((m) => m.sharing !== false).map((m) => m.circle_id);
  let places: Place[] = [];
  if (circleIds.length) {
    const { data, error } = await supabase.from('places').select('*').in('circle_id', circleIds);
    if (error) return cached ?? (await backup());
    // Solo los lugares de los círculos con los que comparto: en los pausados no se avisa de llegadas.
    places = ((data ?? []) as Place[]).filter((pl) => sharedIds.includes(pl.circle_id));
  }
  const fresh = { at: Date.now(), circleIds, sharedIds, places };
  await AsyncStorage.setItem(K.placesCache, JSON.stringify(fresh));
  await AsyncStorage.setItem(K.lastCircles, JSON.stringify(fresh));
  return fresh;
}

// ---------------------------------------------------------------------------
// Enviar ubicación (usado por primer y segundo plano)
// ---------------------------------------------------------------------------
let sending = false;

export async function reportLocation(loc: Location.LocationObject, opts: { force?: boolean } = {}) {
  if (!isConfigured || sending) return;
  if (!(await sharingLocal())) return;
  const acc = loc.coords.accuracy ?? 0;
  if (acc > MAX_ACCURACY && !opts.force) return;

  const { data: sess } = await supabase.auth.getSession();
  const userId = sess.session?.user.id;
  if (!userId) return;

  sending = true;
  try {
    await checkCrashTimeout().catch(() => {});
    flushOutbox().catch(() => {}); // si había avisos pendientes por falta de señal, se mandan ya
    const { latitude: exactLat, longitude: exactLng } = loc.coords;
    const cache = await getPlaces(userId);
    const places = cache.places;
    const circleIds = cache.sharedIds ?? cache.circleIds; // avisos normales: solo a los círculos con los que comparto

    // Conducción: se procesa con TODAS las lecturas (antes del ahorro de envíos).
    let driving = false;
    try {
      const r = await processDriving(userId, loc, { places, circleIds });
      driving = r.driving;
      if (r.modeChanged) setDrivingMode(driving).catch(() => {});
    } catch {}

    // Burbuja: solo se envía una zona aproximada.
    const bubble = await getBubble();
    const { lat, lng } = bubble ? snapToBubble(exactLat, exactLng, bubble.radius) : { lat: exactLat, lng: exactLng };

    const last = await readJSON<{ lat: number; lng: number; t: number } | null>(K.lastSent, null);
    const moved = last ? distanceMeters(last.lat, last.lng, lat, lng) : Infinity;
    const elapsed = last ? Date.now() - last.t : Infinity;
    // Ahorro: no enviar si casi no te has movido y se envió hace poco (conduciendo, más a menudo).
    if (!opts.force && (driving ? moved < 10 && elapsed < 10_000 : moved < 20 && elapsed < 60_000)) return;

    let battery: number | null = null;
    let charging: boolean | null = null;
    try {
      const level = await Battery.getBatteryLevelAsync();
      battery = level >= 0 ? level : null;
      const state = await Battery.getBatteryStateAsync();
      charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL;
    } catch {}

    const { error: upErr } = await supabase.from('locations').upsert({
      user_id: userId,
      lat,
      lng,
      accuracy: bubble ? bubble.radius : loc.coords.accuracy,
      speed: bubble ? null : loc.coords.speed != null && loc.coords.speed >= 0 ? loc.coords.speed : null,
      battery,
      is_charging: charging,
      bubble_radius_m: bubble ? bubble.radius : null,
      activity: driving && !bubble ? 'driving' : null,
      updated_at: new Date(loc.timestamp || Date.now()).toISOString(),
    });
    // Si no se pudo guardar (sin señal), no se marca como enviado: la próxima lectura lo reintenta.
    if (!upErr) await AsyncStorage.setItem(K.lastSent, JSON.stringify({ lat, lng, t: Date.now() }));

    // Historial (30 días): como mucho cada 2 minutos o cada 150 m.
    const lh = await readJSON<{ lat: number; lng: number; t: number } | null>(K.lastHistory, null);
    if (!lh || Date.now() - lh.t > 120_000 || distanceMeters(lh.lat, lh.lng, lat, lng) > 150) {
      await insertOrQueue('location_history', [{ user_id: userId, lat, lng, recorded_at: new Date(loc.timestamp || Date.now()).toISOString() }]);
      await AsyncStorage.setItem(K.lastHistory, JSON.stringify({ lat, lng, t: Date.now() }));
    }

    // Con burbuja no se avisa de llegadas y salidas (sería revelar dónde estás).
    if (!bubble) await checkGeofences(userId, exactLat, exactLng, acc, places);
    await checkBattery(userId, battery, charging, circleIds);
  } finally {
    sending = false;
  }
}

async function checkGeofences(userId: string, lat: number, lng: number, acc: number, places: Place[]) {
  const state = await readJSON<Record<string, boolean>>(K.insideState, {});
  const next: Record<string, boolean> = {};
  const events: object[] = [];
  for (const p of places) {
    const d = distanceMeters(lat, lng, p.lat, p.lng);
    const prev = state[p.id];
    let inside: boolean;
    if (prev === true) inside = d <= p.radius_m + EXIT_MARGIN + Math.min(acc, 100);
    else inside = d <= p.radius_m + ENTER_MARGIN;
    next[p.id] = inside;
    if (prev === undefined) continue; // primera lectura: solo guardar el estado, sin avisar
    if (prev !== inside) {
      events.push({
        circle_id: p.circle_id,
        user_id: userId,
        type: inside ? 'arrive' : 'leave',
        place_id: p.id,
        place_name: p.name,
        lat,
        lng,
      });
      fireReminders(p.id, inside).catch(() => {});
    }
  }
  await AsyncStorage.setItem(K.insideState, JSON.stringify(next));
  if (events.length) await insertOrQueue('events', events as Record<string, unknown>[]);
}

async function checkBattery(userId: string, level: number | null, charging: boolean | null, circleIds: string[]) {
  if (level == null) return;
  const alerted = (await AsyncStorage.getItem(K.lowBatteryAlerted)) === '1';
  if (!alerted && level <= LOW_BATTERY && !charging && circleIds.length) {
    await insertOrQueue(
      'events',
      circleIds.map((circle_id) => ({
        circle_id,
        user_id: userId,
        type: 'low_battery',
        message: `Le queda un ${Math.round(level * 100)}% de batería`,
      })),
    );
    await AsyncStorage.setItem(K.lowBatteryAlerted, '1');
  } else if (alerted && (level > 0.25 || charging)) {
    await AsyncStorage.setItem(K.lowBatteryAlerted, '0');
  }
}

// ---------------------------------------------------------------------------
// Control desde la interfaz
// ---------------------------------------------------------------------------
let foregroundSub: Location.LocationSubscription | null = null;

export type PermissionStatus = { foreground: boolean; background: boolean; canAskForeground: boolean };

export async function getPermissionStatus(): Promise<PermissionStatus> {
  const fg = await Location.getForegroundPermissionsAsync();
  let bg = false;
  if (backgroundAvailable) {
    try {
      bg = (await Location.getBackgroundPermissionsAsync()).granted;
    } catch {}
  }
  return { foreground: fg.granted, background: bg, canAskForeground: fg.canAskAgain };
}

export async function requestForeground(): Promise<boolean> {
  const r = await Location.requestForegroundPermissionsAsync();
  return r.granted;
}

/** Pide "Permitir siempre" y arranca el segundo plano. */
export async function enableBackground(): Promise<boolean> {
  if (!backgroundAvailable) return false;
  if (!(await requestForeground())) return false;
  const r = await Location.requestBackgroundPermissionsAsync();
  if (!r.granted) return false;
  await startBackground();
  return true;
}

let drivingMode = false;
let saverMode = false;

export async function getBatterySaver(): Promise<boolean> {
  return (await AsyncStorage.getItem(K.batterySaver)) === '1';
}
/** Modo ahorro: menos lecturas de GPS cuando no estás conduciendo. */
export async function setBatterySaver(on: boolean) {
  saverMode = on;
  await AsyncStorage.setItem(K.batterySaver, on ? '1' : '0');
  if (backgroundAvailable) {
    try {
      if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await startBackground(true);
    } catch {}
  }
}

function backgroundOptions(driving: boolean): Location.LocationTaskOptions {
  const common = {
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Nexlora Radar',
      notificationBody: driving ? 'Conduciendo: registrando el trayecto' : 'Compartiendo tu ubicación con tu círculo',
      notificationColor: '#6C5CE7',
      killServiceOnDestroy: false,
    },
  };
  // Conduciendo: lecturas cada pocos segundos (velocidad, frenazos, accidentes).
  // Parado o caminando: modo ahorro de batería.
  return driving
    ? {
        ...common,
        accuracy: Location.Accuracy.High,
        distanceInterval: 15,
        timeInterval: 4_000,
        deferredUpdatesInterval: 0,
        activityType: Location.ActivityType.AutomotiveNavigation,
      }
    : saverMode
      ? {
          ...common,
          accuracy: Location.Accuracy.Low,
          distanceInterval: 120,
          timeInterval: 150_000,
          deferredUpdatesInterval: 150_000,
          deferredUpdatesDistance: 120,
          activityType: Location.ActivityType.Other,
        }
      : {
          ...common,
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 40,
          timeInterval: 30_000,
          deferredUpdatesInterval: 30_000,
          deferredUpdatesDistance: 40,
          activityType: Location.ActivityType.Other,
        };
}

async function startBackground(force = false) {
  if (!backgroundAvailable) return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
    if (started && !force) return;
    await Location.startLocationUpdatesAsync(LOCATION_TASK, backgroundOptions(drivingMode));
  } catch (e) {
    console.warn('No se pudo iniciar el segundo plano', e);
  }
}

/** Cambia el GPS a modo conducción (más lecturas) o a modo ahorro. */
export async function setDrivingMode(on: boolean) {
  if (drivingMode === on) return;
  drivingMode = on;
  if (!backgroundAvailable) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await startBackground(true);
  } catch {}
}

async function stopBackground() {
  if (!backgroundAvailable) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    }
  } catch {}
}

/** Arranca el rastreo con los permisos que ya haya. Seguro de llamar varias veces. */
export async function startTracking(): Promise<PermissionStatus> {
  const status = await getPermissionStatus();
  if (!(await sharingLocal())) return status;
  saverMode = await getBatterySaver();
  if (status.foreground && !foregroundSub) {
    try {
      foregroundSub = await Location.watchPositionAsync(
        saverMode
          ? { accuracy: Location.Accuracy.Balanced, distanceInterval: 60, timeInterval: 60_000 }
          : { accuracy: Location.Accuracy.High, distanceInterval: 15, timeInterval: 15_000 },
        (loc) => {
          reportLocation(loc).catch(() => {});
        },
      );
      const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await reportLocation(now, { force: true });
    } catch (e) {
      console.warn('Error de ubicación', e);
    }
  }
  if (status.background) await startBackground();
  return status;
}

export async function stopTracking() {
  foregroundSub?.remove();
  foregroundSub = null;
  await stopBackground();
}

/** Pausa o reanuda compartir la ubicación (la base de datos oculta la ubicación en pausa). */
export async function setSharing(userId: string, on: boolean) {
  await setSharingLocal(on);
  await supabase.from('profiles').update({ sharing: on, updated_at: new Date().toISOString() }).eq('id', userId);
  if (on) await startTracking();
  else await stopTracking();
}

/** Limpia el estado local al cerrar sesión. */
export async function resetLocalState() {
  await stopTracking();
  await AsyncStorage.multiRemove([...Object.values(K), 'radar.outbox']);
}

/** Círculos guardados en el móvil (sirven aunque no haya conexión, p. ej. para un SOS). */
export async function cachedCircleIds(): Promise<string[]> {
  return (await readJSON<PlacesCache | null>(K.lastCircles, null))?.circleIds ?? [];
}

export async function currentPosition(): Promise<Location.LocationObject | null> {
  try {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
    if (last) return last;
    return await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  } catch {
    return null;
  }
}

export const platformName = Platform.OS;
