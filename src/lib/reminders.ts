// Recordatorios de lugar ("cuando llegue/salga de X, recuérdame…").
// Guardados solo en este móvil; se disparan como notificación local al entrar
// o salir de un lugar. Es la "to-do por ubicación" que piden a Life360.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localNotify } from './notifications';

const KEY = 'radar.reminders';

export type Reminder = {
  id: string;
  placeId: string;
  placeName: string;
  trigger: 'arrive' | 'leave';
  text: string;
  once: boolean;
};

export async function getReminders(): Promise<Reminder[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
  } catch {
    return [];
  }
}

async function save(list: Reminder[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
}

export async function addReminder(r: Omit<Reminder, 'id'>): Promise<Reminder[]> {
  const list = await getReminders();
  const item: Reminder = { ...r, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` };
  const next = [item, ...list];
  await save(next);
  return next;
}

export async function removeReminder(id: string): Promise<Reminder[]> {
  const next = (await getReminders()).filter((r) => r.id !== id);
  await save(next);
  return next;
}

/** Se llama desde el geofence cuando entro o salgo de un lugar. */
export async function fireReminders(placeId: string, entered: boolean) {
  const list = await getReminders();
  const trigger = entered ? 'arrive' : 'leave';
  const matches = list.filter((r) => r.placeId === placeId && r.trigger === trigger);
  if (!matches.length) return;
  for (const r of matches) {
    await localNotify(`📌 Recordatorio · ${r.placeName}`, r.text);
  }
  const once = matches.filter((r) => r.once).map((r) => r.id);
  if (once.length) await save(list.filter((r) => !once.includes(r.id)));
}
