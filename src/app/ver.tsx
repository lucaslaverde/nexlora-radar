// Página pública de un enlace temporal: /ver?t=<token>. No necesita cuenta.
// Solo muestra el nombre y el punto de la persona mientras el enlace siga activo.
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RadarMap, type MapPerson } from '@/components/RadarMap';
import { initials, timeAgo } from '@/lib/geo';
import { getSharedLocation, type SharedView } from '@/lib/shareLinks';
import { colors, font } from '@/lib/theme';

const REFRESH_MS = 20_000;

export default function SharedLocation() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const token = typeof t === 'string' ? t : '';
  const [view, setView] = useState<SharedView | null>(null);
  const [offline, setOffline] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    if (!token) {
      setView({ status: 'invalid' });
      return;
    }
    let alive = true;
    const load = () =>
      getSharedLocation(token)
        .then((v) => {
          if (!alive) return;
          setView(v);
          setOffline(false);
        })
        .catch(() => alive && setOffline(true));
    load();
    const id = setInterval(() => {
      load();
      tick((n) => n + 1);
    }, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [token]);

  const people = useMemo<MapPerson[]>(() => {
    if (view?.status !== 'ok') return [];
    return [
      {
        id: 'shared',
        name: view.name,
        initials: initials(view.name),
        color: view.color,
        lat: view.lat,
        lng: view.lng,
        accuracy: view.accuracy,
        me: false,
        stale: Date.now() - new Date(view.updated_at).getTime() > 30 * 60 * 1000,
        sos: false,
        bubble: view.approximate ? view.accuracy : null,
      },
    ];
  }, [view]);

  const until = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  let title = '';
  let body = '';
  if (!view) title = 'Cargando…';
  else if (view.status === 'invalid') {
    title = 'Enlace no válido';
    body = 'Revisa que lo copiaste entero o pide uno nuevo a quien te lo envió.';
  } else if (view.status === 'expired') {
    title = 'Este enlace ya no está activo';
    body = 'Caducó o la persona dejó de compartirlo.';
  } else if (view.status === 'paused') {
    title = `${view.name} pausó su ubicación`;
    body = `El enlace sigue activo hasta las ${until(view.expires_at)}. Vuelve a mirar en un rato.`;
  } else if (view.status === 'nodata') {
    title = `${view.name} aún no ha enviado su ubicación`;
    body = `El enlace sigue activo hasta las ${until(view.expires_at)}.`;
  } else if (view.status === 'ok') {
    title = `Ubicación de ${view.name}`;
    body = `${view.approximate ? 'Zona aproximada' : 'Actualizada'} ${timeAgo(view.updated_at)} · enlace activo hasta las ${until(view.expires_at)}`;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {view?.status === 'ok' ? (
        <RadarMap people={people} places={[]} fitPad={{ top: 140, bottom: 60 }} />
      ) : null}
      <SafeAreaView edges={['top']} style={{ position: 'absolute', left: 0, right: 0, top: 0 }} pointerEvents="box-none">
        <View
          style={{
            margin: 12,
            backgroundColor: '#fff',
            borderRadius: 18,
            padding: 16,
            shadowColor: '#1B2559',
            shadowOpacity: 0.12,
            shadowRadius: 14,
            elevation: 4,
            gap: 4,
          }}
        >
          <Text style={{ color: colors.primary, fontFamily: font.bold, fontSize: 12 }}>NEXLORA RADAR</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {!view ? <ActivityIndicator color={colors.primary} /> : null}
            <Text style={{ color: colors.text, fontFamily: font.extrabold, fontSize: 18, flex: 1 }}>{title}</Text>
          </View>
          {body ? <Text style={{ color: colors.muted, fontSize: 13 }}>{body}</Text> : null}
          {offline ? <Text style={{ color: colors.warning, fontSize: 13 }}>Sin conexión: reintentando…</Text> : null}
        </View>
      </SafeAreaView>
    </View>
  );
}
