import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { isExpoGo } from './tracking';

if (Platform.OS !== 'web') Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Avisos del círculo',
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#6C5CE7',
  });
  await Notifications.setNotificationChannelAsync('sos', {
    name: 'SOS y emergencias',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    lightColor: '#E5383B',
    bypassDnd: true,
  });
}

export type PushStatus = 'enabled' | 'denied' | 'unavailable';

/** Pide permiso de notificaciones y guarda el token push en el perfil. */
export async function registerForPush(userId: string): Promise<PushStatus> {
  if (Platform.OS === 'web') return 'unavailable'; // en el navegador los avisos salen dentro de la app
  try {
    await ensureChannels();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';

    // Push remoto: necesita móvil real y un proyecto EAS. En Expo Go (Android) no existe.
    if (!Device.isDevice || (isExpoGo && Platform.OS === 'android')) return 'unavailable';
    const projectId =
      Constants.easConfig?.projectId ??
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    if (!projectId) return 'unavailable';

    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await savePushToken(userId, token);
    return 'enabled';
  } catch (e) {
    console.warn('Push no disponible', e);
    return 'unavailable';
  }
}

/**
 * Guarda el token push en la tabla privada push_tokens (solo la ve su dueño).
 * Si la base de datos todavía no tiene esa tabla (falta correr supabase/v5.sql),
 * lo guarda en el perfil como antes para no perder las notificaciones.
 */
async function savePushToken(userId: string, token: string) {
  const { error } = await supabase
    .from('push_tokens')
    .upsert({ user_id: userId, token, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) await supabase.from('profiles').update({ push_token: token }).eq('id', userId);
}

/** Borra el token push de este usuario (al cerrar sesión). */
export async function clearPushToken(userId: string) {
  await Promise.allSettled([
    supabase.from('push_tokens').delete().eq('user_id', userId),
    supabase.from('profiles').update({ push_token: null }).eq('id', userId),
  ]);
}

/** Aviso local inmediato (sirve también en Expo Go). */
export async function localNotify(title: string, body: string, sos = false) {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default' },
      trigger: Platform.OS === 'android' ? { channelId: sos ? 'sos' : 'default' } : null,
    });
  } catch {}
}
