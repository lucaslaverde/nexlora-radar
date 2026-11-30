// Detección de accidentes (como "Crash Detection" de Life360):
// 1. Algo sospechoso: frenazo brusco de >50 km/h a parado (GPS, también en segundo plano)
//    o un golpe fuerte en el acelerómetro mientras conduces (con la app abierta).
// 2. Se pregunta "¿Estás bien?" durante 60 s (pantalla + notificación con botones).
// 3. Si nadie responde, se avisa a todos tus círculos con tu ubicación.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { sendEmergency } from './emergency';
import { supabase } from './supabase';

export const CRASH_WAIT_S = 60;
const KEY = 'radar.crashPending';

export type CrashPending = { at: number; reason: string; test?: boolean };

type Listener = (p: CrashPending | null) => void;
const listeners = new Set<Listener>();
export function onCrashChange(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (p: CrashPending | null) => listeners.forEach((fn) => fn(p));

let categoryReady = false;
async function ensureCategory() {
  if (categoryReady || Platform.OS === 'web') return;
  try {
    await Notifications.setNotificationCategoryAsync('crash', [
      { identifier: 'crash_ok', buttonTitle: 'Estoy bien', options: { opensAppToForeground: false } },
      { identifier: 'crash_help', buttonTitle: 'Necesito ayuda', options: { opensAppToForeground: true } },
    ]);
    categoryReady = true;
  } catch {}
}

export async function getPending(): Promise<CrashPending | null> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null');
  } catch {
    return null;
  }
}

/** Arranca la cuenta atrás de "¿Estás bien?". `test` = simulacro: no avisa a nadie. */
export async function suspectCrash(reason: string, test = false) {
  if (await getPending()) return;
  const p: CrashPending = { at: Date.now(), reason, test };
  await AsyncStorage.setItem(KEY, JSON.stringify(p));
  emit(p);
  if (Platform.OS === 'web') return;
  await ensureCategory();
  await Notifications.scheduleNotificationAsync({
    identifier: 'crash-check',
    content: {
      title: test ? '🧪 Simulacro: ¿estás bien?' : '💥 ¿Estás bien?',
      body: `Parece que tuviste un accidente. Si no respondes en ${CRASH_WAIT_S} s avisaremos a tu círculo.`,
      sound: 'default',
      categoryIdentifier: 'crash',
      priority: Notifications.AndroidNotificationPriority.MAX,
    },
    trigger: Platform.OS === 'android' ? { channelId: 'sos' } : null,
  }).catch(() => {});
}

export async function resolveCrash() {
  await AsyncStorage.removeItem(KEY);
  emit(null);
  Notifications.dismissNotificationAsync('crash-check').catch(() => {});
}

/** Envía el aviso ya (botón "Necesito ayuda" o cuenta atrás terminada). */
export async function escalateCrash(): Promise<boolean> {
  const p = await getPending();
  await resolveCrash();
  if (!p || p.test) return false;
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return false;
  const r = await sendEmergency(uid, 'crash', {
    message: `El móvil detectó un posible accidente (${p.reason}) y no respondió en ${CRASH_WAIT_S} s.`,
  });
  return r.ok;
}

/** Se llama en cada lectura de ubicación (también en segundo plano): si pasó el tiempo, avisa. */
export async function checkCrashTimeout() {
  const p = await getPending();
  if (p && Date.now() - p.at >= CRASH_WAIT_S * 1000) await escalateCrash();
}

/** Respuestas desde la notificación (botones). Se registra una vez en el layout raíz. */
export function listenCrashResponses() {
  if (Platform.OS === 'web') return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    if (r.notification.request.identifier !== 'crash-check') return;
    if (r.actionIdentifier === 'crash_ok') resolveCrash();
    else if (r.actionIdentifier === 'crash_help') escalateCrash();
  });
  return () => sub.remove();
}
