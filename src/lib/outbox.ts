// Cola de envíos sin conexión: si no hay red, los avisos (llegadas, salidas, SOS…)
// y los puntos del historial se guardan en el móvil y se mandan solos al volver la señal.
// Solo se encolan fallos de RED: si el servidor rechaza algo (permisos, datos no válidos)
// reintentarlo no serviría de nada.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const KEY = 'radar.outbox';
const MAX_ITEMS = 300;
/** Los avisos que lleven más de un día sin poder enviarse ya no tienen sentido. */
const MAX_AGE_MS = 24 * 3600 * 1000;

type Table = 'events' | 'location_history' | 'trips';
type Item = { table: Table; rows: Record<string, unknown>[]; at: number };

/** ¿El error es de red (sin señal, servidor inalcanzable) y no un rechazo del servidor? */
export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string; status?: number };
  if (e.code && e.code !== '' && !/^PGRST00/.test(e.code)) return false; // código de Postgres/PostgREST = rechazo real
  const m = String(e.message ?? err).toLowerCase();
  return (
    m.includes('network') ||
    m.includes('failed to fetch') ||
    m.includes('fetch failed') ||
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('load failed') ||
    m.includes('internet') ||
    e.status === 0
  );
}

async function read(): Promise<Item[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Item[];
  } catch {
    return [];
  }
}

async function write(items: Item[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(items.slice(-MAX_ITEMS)));
}

export async function pendingCount(): Promise<number> {
  return (await read()).length;
}

/**
 * Inserta filas; si falla por la red, las guarda para reenviarlas.
 * Devuelve 'sent', 'queued' o el error del servidor.
 */
export async function insertOrQueue(
  table: Table,
  rows: Record<string, unknown>[],
): Promise<{ status: 'sent' | 'queued' | 'error'; error?: unknown }> {
  if (!rows.length) return { status: 'sent' };
  // Guardamos la hora real para que, si se envía más tarde, el aviso salga con su hora.
  const stamped = rows.map((r) =>
    table === 'events'
      ? { created_at: new Date().toISOString(), ...r }
      : table === 'location_history'
        ? { recorded_at: new Date().toISOString(), ...r }
        : r,
  );
  let error: unknown = null;
  try {
    ({ error } = await supabase.from(table).insert(stamped));
  } catch (e) {
    error = e;
  }
  if (!error) return { status: 'sent' };
  if (!isNetworkError(error)) return { status: 'error', error };
  const items = await read();
  items.push({ table, rows: stamped, at: Date.now() });
  await write(items);
  return { status: 'queued', error };
}

let flushing = false;

/** Intenta mandar lo pendiente, en orden. Seguro de llamar a menudo. */
export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const items = (await read()).filter((i) => Date.now() - i.at < MAX_AGE_MS);
    const left: Item[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let error: unknown = null;
      try {
        ({ error } = await supabase.from(it.table).insert(it.rows));
      } catch (e) {
        error = e;
      }
      if (!error) {
        sent++;
        continue;
      }
      if (isNetworkError(error)) {
        left.push(...items.slice(i)); // sigue sin red: lo demás espera
        break;
      }
      // Rechazo del servidor (p. ej. ya no estás en ese círculo): se descarta.
    }
    await write(left);
  } finally {
    flushing = false;
  }
  return sent;
}

export async function clearOutbox() {
  await AsyncStorage.removeItem(KEY);
}
