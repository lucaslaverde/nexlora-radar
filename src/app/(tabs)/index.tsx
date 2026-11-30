import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RadarMap, type MapPerson, type RadarMapHandle } from '@/components/RadarMap';
import { Avatar, Battery, Button } from '@/components/ui';
import { initials } from '@/lib/geo';
import { callEmergency, emergencyNumber, emergencyText, sendEmergency, smsContacts } from '@/lib/emergency';
import { activeSos, isStale, statusLine } from '@/lib/status';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import {
  currentPosition,
  enableBackground,
  getPermissionStatus,
  backgroundAvailable,
  reportLocation,
  requestForeground,
  startTracking,
  type PermissionStatus,
} from '@/lib/tracking';

export default function MapScreen() {
  const { session, me, circle, circles, setCircleId, members, locations, places, events, demo, addDemoEvent } = useApp();
  const insets = useSafeAreaInsets();
  const map = useRef<RadarMapHandle>(null);
  const params = useLocalSearchParams<{ focus?: string; t?: string }>();
  const [perm, setPerm] = useState<PermissionStatus | null>(null);
  const [pickCircle, setPickCircle] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const userId = session?.user.id;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (demo) return; // la demo no consulta ni pide permisos de ubicación
      getPermissionStatus().then(setPerm).catch(() => {});
    }, [demo]),
  );

  const people = useMemo<MapPerson[]>(
    () =>
      members
        .filter((m) => locations[m.user_id] && (m.profile.sharing || m.user_id === userId))
        .map((m) => {
          const l = locations[m.user_id];
          return {
            id: m.user_id,
            name: m.profile.name,
            initials: initials(m.profile.name),
            color: m.profile.color,
            lat: l.lat,
            lng: l.lng,
            accuracy: l.accuracy,
            me: m.user_id === userId,
            stale: isStale(l, now),
            sos: !!activeSos(m.user_id, events, now),
            bubble: l.bubble_radius_m ?? null,
            driving: l.activity === 'driving',
          };
        }),
    [members, locations, userId, events, now],
  );

  const mapPlaces = useMemo(
    () => places.map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, radius: p.radius_m })),
    [places],
  );

  // Enfocar a una persona cuando se llega desde un aviso (?focus=id)
  useEffect(() => {
    if (!params.focus) return;
    const l = locations[params.focus];
    if (l) setTimeout(() => map.current?.focus(l.lat, l.lng, 16), 300);
  }, [params.focus, params.t]); // eslint-disable-line react-hooks/exhaustive-deps

  const myLoc = userId ? locations[userId] : undefined;

  async function askLocation() {
    if (demo) return;
    const ok = await requestForeground();
    if (!ok) {
      Alert.alert('Ubicación desactivada', 'Actívala en los ajustes del móvil para que tu círculo pueda verte.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir ajustes', onPress: () => Linking.openSettings() },
      ]);
    }
    setPerm(await startTracking());
  }

  async function askAlways() {
    Alert.alert(
      'Avisos con la app cerrada',
      'Para avisar a tu círculo cuando llegas o sales de un lugar aunque no tengas la app abierta, elige "Permitir siempre" en el siguiente paso.',
      [
        { text: 'Ahora no', style: 'cancel' },
        {
          text: 'Continuar',
          onPress: async () => {
            const ok = await enableBackground();
            if (!ok) Linking.openSettings();
            setPerm(await getPermissionStatus());
          },
        },
      ],
    );
  }

  async function checkIn() {
    if (!circle || !userId) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (demo) {
      addDemoEvent({ user_id: userId, type: 'checkin', lat: myLoc?.lat ?? null, lng: myLoc?.lng ?? null });
      Alert.alert('Modo demo ✅', `Simulación: en la app real, tu círculo "${circle.name}" recibiría el aviso de que estás bien. No se ha enviado nada.`);
      return;
    }
    const pos = await currentPosition();
    if (pos) await reportLocation(pos, { force: true });
    const { error } = await supabase.from('events').insert({
      circle_id: circle.id,
      user_id: userId,
      type: 'checkin',
      lat: pos?.coords.latitude ?? null,
      lng: pos?.coords.longitude ?? null,
    });
    if (error) Alert.alert('No se pudo enviar', errorMessage(error));
    else Alert.alert('Enviado ✅', `Tu círculo "${circle.name}" sabe que estás bien.`);
  }

  const banner = demo
    ? null
    : perm && !perm.foreground
      ? { text: 'Activa tu ubicación para aparecer en el mapa', action: 'Activar', onPress: askLocation, tone: 'warn' as const }
      : me && !me.sharing
        ? { text: 'Tu ubicación está en pausa', action: 'Reanudar', onPress: () => router.navigate('/ajustes'), tone: 'info' as const }
        : perm && !perm.background && backgroundAvailable
          ? { text: 'Permite "siempre" para avisos con la app cerrada', action: 'Permitir', onPress: askAlways, tone: 'info' as const }
          : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <RadarMap
        ref={map}
        people={people}
        places={mapPlaces}
        onSelectPerson={(id) => router.push({ pathname: '/person/[id]', params: { id } })}
      />

      {/* Cabecera */}
      <View style={{ position: 'absolute', top: insets.top + 10, left: 14, right: 14, gap: 8 }} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} pointerEvents="box-none">
          <Pressable
            onPress={() => setPickCircle(true)}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: '#fff',
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderRadius: 18,
              shadowColor: '#000',
              shadowOpacity: 0.12,
              shadowRadius: 10,
              elevation: 4,
            }}
          >
            <Ionicons name="people" size={18} color={colors.primary} />
            <Text style={{ flex: 1, fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>
              {circle?.name ?? 'Círculo'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={colors.muted} />
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/actividad')}
            accessibilityLabel="Actividad"
            style={{ backgroundColor: '#fff', width: 48, height: 48, borderRadius: 18, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, elevation: 4 }}
          >
            <Ionicons name="notifications" size={20} color={colors.primary} />
          </Pressable>
          <Pressable
            onPress={() => setSosOpen(true)}
            style={{
              backgroundColor: colors.danger,
              paddingHorizontal: 18,
              paddingVertical: 12,
              borderRadius: 18,
              shadowColor: colors.danger,
              shadowOpacity: 0.4,
              shadowRadius: 10,
              elevation: 6,
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 16, letterSpacing: 1 }}>SOS</Text>
          </Pressable>
        </View>
        {banner ? (
          <Pressable
            onPress={banner.onPress}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              backgroundColor: banner.tone === 'warn' ? colors.warningSoft : colors.primarySoft,
              padding: 12,
              borderRadius: 14,
            }}
          >
            <Text style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 13 }}>{banner.text}</Text>
            <Text style={{ color: colors.primary, fontWeight: '800' }}>{banner.action}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Botones del mapa */}
      <View style={{ position: 'absolute', right: 14, bottom: 300, gap: 10 }}>
        <MapButton icon="scan-outline" onPress={() => map.current?.fitAll()} />
        <MapButton
          icon="locate"
          onPress={() => {
            if (myLoc) map.current?.focus(myLoc.lat, myLoc.lng, 16);
            else askLocation();
          }}
        />
      </View>

      {/* Panel de personas */}
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 290,
          backgroundColor: '#fff',
          borderTopLeftRadius: 26,
          borderTopRightRadius: 26,
          paddingTop: 10,
          shadowColor: '#000',
          shadowOpacity: 0.12,
          shadowRadius: 16,
          elevation: 12,
        }}
      >
        <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 4 }}>
          <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: colors.text }}>
            {members.length} {members.length === 1 ? 'persona' : 'personas'}
          </Text>
          <Button title="✅ Estoy bien" variant="secondary" small onPress={checkIn} />
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}>
          {members.map((m) => {
            const l = locations[m.user_id];
            const isMe = m.user_id === userId;
            const sos = activeSos(m.user_id, events, now);
            return (
              <Pressable
                key={m.user_id}
                onPress={() => {
                  if (l) map.current?.focus(l.lat, l.lng, 16);
                }}
                onLongPress={() => router.push({ pathname: '/person/[id]', params: { id: m.user_id } })}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 10,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Avatar name={m.profile.name} color={m.profile.color} ring={sos ? colors.danger : undefined} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: sos ? colors.danger : colors.text }} numberOfLines={1}>
                    {m.profile.name}
                    {isMe ? ' (tú)' : ''}
                    {sos ? '  🚨 SOS' : ''}
                  </Text>
                  <Text style={{ fontSize: 13, color: colors.muted, marginTop: 2 }} numberOfLines={1}>
                    {statusLine(l, places, myLoc, isMe, m.profile.sharing)}
                  </Text>
                </View>
                {l && m.profile.sharing ? <Battery level={l.battery} charging={l.is_charging} /> : null}
                <Pressable hitSlop={10} onPress={() => router.push({ pathname: '/person/[id]', params: { id: m.user_id } })}>
                  <Ionicons name="chevron-forward" size={18} color="#C2C6D0" />
                </Pressable>
              </Pressable>
            );
          })}
          {members.length === 1 ? (
            <Pressable
              onPress={() => router.navigate('/circulo')}
              style={{ marginTop: 6, padding: 14, borderRadius: 14, backgroundColor: colors.primarySoft }}
            >
              <Text style={{ color: colors.primary, fontWeight: '700' }}>➕ Invita a tu familia con el código {circle?.invite_code}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>

      <CirclePicker
        open={pickCircle}
        onClose={() => setPickCircle(false)}
        circles={circles.map((c) => ({ id: c.id, name: c.name }))}
        current={circle?.id}
        onPick={(id) => {
          setCircleId(id);
          setPickCircle(false);
        }}
      />
      <SosModal open={sosOpen} onClose={() => setSosOpen(false)} />
    </View>
  );
}

function MapButton({ icon, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: '#fff',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 8,
        elevation: 4,
      }}
    >
      <Ionicons name={icon} size={22} color={colors.primary} />
    </Pressable>
  );
}

function CirclePicker({
  open,
  onClose,
  circles,
  current,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  circles: { id: string; name: string }[];
  current?: string;
  onPick: (id: string) => void;
}) {
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(15,20,40,0.4)', justifyContent: 'flex-end' }}>
        <Pressable style={{ backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: 40, gap: 6 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 8, color: colors.text }}>Tus círculos</Text>
          {circles.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => onPick(c.id)}
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: c.id === current ? colors.primarySoft : colors.bg,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <Text style={{ flex: 1, fontWeight: '700', fontSize: 16, color: colors.text }}>{c.name}</Text>
              {c.id === current ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
            </Pressable>
          ))}
          <Button
            title="➕ Crear o unirme a otro círculo"
            variant="ghost"
            onPress={() => {
              onClose();
              router.push('/onboarding');
            }}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** SOS con cuenta atrás de 5 segundos para evitar envíos sin querer. */
function SosModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, circles, demo, addDemoEvent, locations } = useApp();
  const [count, setCount] = useState(5);
  const [state, setState] = useState<'counting' | 'sending' | 'sent' | 'error'>('counting');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState<{ lat?: number; lng?: number }>({});
  const { me } = useApp();
  const num = emergencyNumber();

  useEffect(() => {
    if (!open) return;
    setCount(5);
    setState('counting');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || state !== 'counting') return;
    if (count <= 0) {
      send();
      return;
    }
    const t = setTimeout(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      setCount((c) => c - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [open, count, state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    if (!session) return;
    setState('sending');
    if (demo) {
      const l = locations[session.user.id];
      addDemoEvent({ user_id: session.user.id, type: 'sos', lat: l?.lat ?? null, lng: l?.lng ?? null });
      setState('sent');
      return;
    }
    try {
      // El SOS va a TODOS tus círculos y rompe la burbuja si la había.
      const r = await sendEmergency(session.user.id, 'sos');
      if (!r.ok) throw new Error(r.error);
      setSent({ lat: r.lat, lng: r.lng });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setState('sent');
    } catch (e) {
      setErr(errorMessage(e));
      setState('error');
    }
  }

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: state === 'sent' ? '#1B1F2E' : colors.danger, padding: 28, justifyContent: 'center', gap: 22 }}>
        {state === 'counting' && (
          <>
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700', textAlign: 'center' }}>
              {demo ? 'Modo demo: simulando un SOS en' : 'Enviando SOS a todos tus círculos en'}
            </Text>
            <Text style={{ color: '#fff', fontSize: 120, fontWeight: '900', textAlign: 'center' }}>{count}</Text>
            <Button title="Enviar ya" variant="secondary" onPress={() => setCount(0)} />
            <Button title="Cancelar" variant="ghost" color="#fff" style={{ borderWidth: 2, borderColor: '#fff' }} onPress={onClose} />
          </>
        )}
        {state === 'sending' && <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center' }}>Enviando…</Text>}
        {state === 'sent' && (
          <>
            <Text style={{ fontSize: 64, textAlign: 'center' }}>🚨</Text>
            <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900', textAlign: 'center' }}>
              {demo ? 'SOS simulado' : 'SOS enviado'}
            </Text>
            <Text style={{ color: '#C9CEDD', fontSize: 16, textAlign: 'center', lineHeight: 23 }}>
              {demo
                ? 'Modo demo: no se ha avisado a nadie. En la app real, todo tu círculo recibiría un aviso con tu ubicación. Pulsa "Estoy bien" para cancelarlo.'
                : 'Tu círculo ha recibido un aviso con tu ubicación. Si estás en peligro, llama a emergencias.'}
            </Text>
            {demo ? null : <Button title={`📞 Llamar al ${num}`} variant="danger" onPress={callEmergency} />}
            {demo ? null : (
              <Button
                title="💬 Avisar por SMS a mis contactos"
                variant="secondary"
                onPress={async () => {
                  const r = await smsContacts(emergencyText('sos', me?.name ?? 'Yo', sent.lat, sent.lng));
                  if (r === 'no_contacts') Alert.alert('Sin contactos', 'Añádelos en la pestaña Seguridad → Contactos de emergencia.');
                  if (r === 'unavailable') Alert.alert('No disponible', 'Este dispositivo no puede enviar SMS.');
                }}
              />
            )}
            <Button title="Cerrar" variant="secondary" onPress={onClose} />
          </>
        )}
        {state === 'error' && (
          <>
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center' }}>No se pudo enviar el SOS</Text>
            <Text style={{ color: '#fff', textAlign: 'center' }}>{err}</Text>
            <Button title={`📞 Llamar al ${num}`} variant="secondary" onPress={callEmergency} />
            <Button title="Reintentar" variant="secondary" onPress={send} />
            <Button title="Cerrar" variant="ghost" color="#fff" style={{ borderWidth: 2, borderColor: '#fff' }} onPress={onClose} />
          </>
        )}
      </View>
    </Modal>
  );
}
