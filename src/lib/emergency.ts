// Emergencias: SOS (normal o silencioso), contactos de emergencia por SMS y número local.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SMS from 'expo-sms';
import { Linking, Platform } from 'react-native';
import { clearBubble } from './bubble';
import { supabase } from './supabase';
import { insertOrQueue } from './outbox';
import { cachedCircleIds, currentPosition, reportLocation } from './tracking';

const CONTACTS_KEY = 'radar.emergencyContacts';

export type EmergencyContact = { name: string; phone: string };

/** Número de emergencias según la zona horaria del móvil (Colombia 123, Europa 112, EE. UU. 911…). */
export function emergencyNumber(): string {
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {}
  if (tz === 'America/Bogota') return '123';
  if (tz === 'America/Sao_Paulo' || tz === 'America/Manaus' || tz === 'America/Fortaleza' || tz === 'America/Recife' || tz === 'America/Bahia' || tz === 'America/Belem') return '190';
  if (tz === 'America/La_Paz') return '110';
  if (tz === 'America/Havana') return '106';
  if (tz.startsWith('Australia/')) return '000';
  if (tz === 'Pacific/Auckland') return '111';
  if (tz === 'Asia/Tokyo') return '110';
  if (tz === 'America/Mexico_City' || tz.startsWith('America/Monterrey') || tz.startsWith('America/Cancun')) return '911';
  if (tz.startsWith('America/Argentina')) return '911';
  if (tz === 'America/Santiago') return '131';
  if (tz === 'America/Lima') return '105';
  if (tz === 'America/Caracas') return '911';
  if (tz.startsWith('America/') || tz.startsWith('US/') || tz.startsWith('Canada/')) return '911';
  return '112';
}

export function callEmergency() {
  Linking.openURL(`tel:${emergencyNumber()}`).catch(() => {});
}

export async function getContacts(): Promise<EmergencyContact[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CONTACTS_KEY)) ?? '[]');
  } catch {
    return [];
  }
}

export async function saveContacts(list: EmergencyContact[]) {
  await AsyncStorage.setItem(CONTACTS_KEY, JSON.stringify(list.slice(0, 5)));
}

export function mapsLink(lat: number, lng: number) {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * Abre los SMS con el mensaje listo para tus contactos de emergencia (personas sin la app).
 * El sistema obliga a que tú pulses "Enviar".
 */
export async function smsContacts(text: string): Promise<'opened' | 'no_contacts' | 'unavailable'> {
  const contacts = await getContacts();
  if (!contacts.length) return 'no_contacts';
  if (Platform.OS === 'web' || !(await SMS.isAvailableAsync().catch(() => false))) return 'unavailable';
  await SMS.sendSMSAsync(
    contacts.map((c) => c.phone),
    text,
  ).catch(() => {});
  return 'opened';
}

export type AlertKind = 'sos' | 'crash';

/**
 * Envía un SOS (o aviso de accidente) a TODOS tus círculos con tu ubicación exacta.
 * Rompe la burbuja si había una, igual que Life360.
 */
export async function sendEmergency(
  userId: string,
  kind: AlertKind,
  opts: { message?: string } = {},
): Promise<{ ok: boolean; queued?: boolean; lat?: number; lng?: number; error?: string }> {
  let lat: number | undefined;
  let lng: number | undefined;
  try {
    await clearBubble(userId, { silent: true }).catch(() => {});
    const pos = await currentPosition();
    lat = pos?.coords.latitude;
    lng = pos?.coords.longitude;
    if (pos) await reportLocation(pos, { force: true }).catch(() => {});
    // Sin señal la consulta falla: entonces usamos los círculos guardados en el móvil.
    const { data: mem, error: memErr } = await supabase.from('circle_members').select('circle_id').eq('user_id', userId);
    const circleIds = memErr ? await cachedCircleIds() : (mem ?? []).map((m: { circle_id: string }) => m.circle_id);
    if (!circleIds.length) {
      return memErr
        ? { ok: false, lat, lng, error: 'Sin conexión. Llama a emergencias o avisa por SMS.' }
        : { ok: false, lat, lng, error: 'No estás en ningún círculo.' };
    }
    const r = await insertOrQueue(
      'events',
      circleIds.map((circle_id) => ({
        circle_id,
        user_id: userId,
        type: kind,
        lat: lat ?? null,
        lng: lng ?? null,
        message: opts.message ?? null,
      })),
    );
    if (r.status === 'sent') return { ok: true, lat, lng };
    if (r.status === 'queued') {
      return {
        ok: false,
        queued: true,
        lat,
        lng,
        error: 'Sin conexión: el aviso se enviará solo en cuanto vuelva la señal. Mientras tanto, llama o manda un SMS.',
      };
    }
    return { ok: false, lat, lng, error: (r.error as { message?: string })?.message ?? 'Error al enviar' };
  } catch (e) {
    return { ok: false, lat, lng, error: (e as Error).message };
  }
}

export function emergencyText(kind: AlertKind, name: string, lat?: number, lng?: number) {
  const where = lat != null && lng != null ? ` Mi ubicación: ${mapsLink(lat, lng)}` : '';
  return kind === 'crash'
    ? `⚠️ ${name}: mi móvil detectó un posible accidente y no respondí.${where}`
    : `🚨 ${name}: necesito ayuda (SOS).${where}`;
}
