// Al tocar una notificación (SOS, llegada, chat…), abre la app en el sitio correcto:
// cambia al círculo del aviso y centra el mapa en la persona, o abre el chat.
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useApp } from '@/lib/store';

type PushData = { type?: string; circle_id?: string; user_id?: string };

export function NotificationRouter() {
  const { session, circles, setCircleId } = useApp();
  const ready = !!session && circles.length > 0;
  const pending = useRef<PushData | null>(null);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const take = (r: Notifications.NotificationResponse | null) => {
      if (!r || r.notification.request.identifier === 'crash-check') return; // la alerta de accidente tiene su propio manejo
      if (handled.current === r.notification.request.identifier) return;
      handled.current = r.notification.request.identifier;
      pending.current = (r.notification.request.content.data ?? {}) as PushData;
    };
    Notifications.getLastNotificationResponseAsync().then(take).catch(() => {}); // app abierta desde cero con el toque
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      take(r);
      flush();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function flush() {
    const d = pending.current;
    if (!d || !ready) return;
    pending.current = null;
    if (d.circle_id && circles.some((c) => c.id === d.circle_id)) setCircleId(d.circle_id);
    if (d.type === 'chat') router.navigate('/chat');
    else if (d.user_id) router.navigate({ pathname: '/', params: { focus: d.user_id, t: String(Date.now()) } });
  }

  useEffect(flush);
  return null;
}
