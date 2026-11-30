// Burbujas: compartir solo una zona aproximada durante un tiempo (como las "Bubbles" de Life360).
// La posición se redondea EN EL MÓVIL antes de enviarla, así el servidor nunca recibe la exacta.
// Un SOS o un accidente rompen la burbuja al instante.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const KEY = 'radar.bubble';

export type Bubble = { radius: number; until: number };

export async function getBubble(): Promise<Bubble | null> {
  try {
    const b = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Bubble | null;
    if (!b || b.until < Date.now()) return null;
    return b;
  } catch {
    return null;
  }
}

/** Redondea a una cuadrícula del tamaño del radio: misma zona → mismo punto, sin revelar dónde dentro. */
export function snapToBubble(lat: number, lng: number, radius: number): { lat: number; lng: number } {
  const latStep = radius / 111320;
  const lngStep = radius / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return {
    lat: (Math.floor(lat / latStep) + 0.5) * latStep,
    lng: (Math.floor(lng / lngStep) + 0.5) * lngStep,
  };
}

export async function startBubble(userId: string, radius: number, hours: number) {
  const until = Date.now() + hours * 3600 * 1000;
  await AsyncStorage.setItem(KEY, JSON.stringify({ radius, until }));
  await AsyncStorage.removeItem('radar.lastSent'); // que el siguiente envío ya vaya aproximado
  await supabase
    .from('profiles')
    .update({ bubble_radius_m: radius, bubble_until: new Date(until).toISOString() })
    .eq('id', userId);
  const { data: mem } = await supabase.from('circle_members').select('circle_id').eq('user_id', userId);
  const km = radius >= 1000 ? `${radius / 1000} km` : `${radius} m`;
  const h = hours === 1 ? '1 hora' : `${hours} horas`;
  if (mem?.length) {
    await supabase.from('events').insert(
      mem.map((m: { circle_id: string }) => ({
        circle_id: m.circle_id,
        user_id: userId,
        type: 'bubble',
        message: `Verás una zona de ${km} durante ${h}. Si pasa algo, se rompe sola.`,
      })),
    );
  }
}

export async function clearBubble(userId: string, opts: { silent?: boolean } = {}) {
  const had = await getBubble();
  await AsyncStorage.removeItem(KEY);
  if (!had && opts.silent) return;
  await AsyncStorage.removeItem('radar.lastSent');
  await supabase.from('profiles').update({ bubble_radius_m: null, bubble_until: null }).eq('id', userId);
  await supabase.from('locations').update({ bubble_radius_m: null }).eq('user_id', userId);
}
