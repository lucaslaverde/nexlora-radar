import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheet, type SheetLevel } from '@/components/BottomSheet';
import { RadarMap, type MapPerson, type RadarMapHandle } from '@/components/RadarMap';
import { Avatar, Battery, Button } from '@/components/ui';
import { initials } from '@/lib/geo';
import { insertOrQueue } from '@/lib/outbox';
import { cameraReady, requestCheckin } from '@/lib/camera';
import { callEmergency, emergencyNumber, emergencyText, sendEmergency, smsContacts } from '@/lib/emergency';
import { activeSos, detailLine, isStale, placeAt, statusLine, whereLine } from '@/lib/status';
import { useAddresses } from '@/lib/useAddresses';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font, radius, shadow } from '@/lib/theme';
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
  const { session, me, circle, circles, setCircleId, members, locations, places, events, demo, addDemoEvent, newActivity } = useApp();
  const insets = useSafeAreaInsets();
  const map = useRef<RadarMapHandle>(null);
  const params = useLocalSearchParams<{ focus?: string; t?: string }>();
  const [perm, setPerm] = useState<PermissionStatus | null>(null);
  const [pickCircle, setPickCircle] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [sheet, setSheet] = useState<SheetLevel>(1);
  const [selected, setSelected] = useState<string | null>(null);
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
            photo: m.profile.avatar_url ?? null,
            lat: l.lat,
            lng: l.lng,
            accuracy: l.accuracy,
            me: m.user_id === userId,
            stale: isStale(l, now),
            sos: !!activeSos(m.user_id, events, now),
            bubble: l.bubble_radius_m ?? null,
            driving: l.activity === 'driving',
            selected: selected === m.user_id,
          };
        }),
    [members, locations, userId, events, now, selected],
  );

  // Dirección real (calle, barrio) de quien no está en un lugar guardado.
  const addrTargets = useMemo(
    () =>
      members
        .map((m) => ({ m, l: locations[m.user_id] }))
        .filter(({ m, l }) => l && m.profile.sharing && !l.bubble_radius_m && !placeAt(l, places))
        .map(({ m, l }) => ({ id: m.user_id, lat: l.lat, lng: l.lng })),
    [members, locations, places],
  );
  const addresses = useAddresses(addrTargets);

  const mapPlaces = useMemo(
    () => places.map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, radius: p.radius_m })),
    [places],
  );

  // Deja libre la zona de la cabecera (arriba) y del panel de personas (abajo),
  // para que los marcadores caigan siempre en la franja visible del mapa.
  const fitPad = useMemo(() => ({ top: insets.top + 118, bottom: 0.49 }), [insets.top]);

  // Enfocar a una persona cuando se llega desde un aviso (?focus=id)
  // Si venimos de otro círculo, sus ubicaciones aún se están cargando: se enfoca en cuanto llegan.
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    pendingFocus.current = params.focus ?? null;
  }, [params.focus, params.t]);
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const l = locations[id];
    if (!l) return;
    pendingFocus.current = null;
    setTimeout(() => map.current?.focus(l.lat, l.lng, 16), 300);
  }, [locations, params.focus, params.t]);

  const myLoc = userId ? locations[userId] : undefined;

  /** Tocar a alguien (en la lista o en el mapa): centra el mapa y muestra sus acciones. */
  function selectPerson(id: string) {
    const next = selected === id ? null : id;
    setSelected(next);
    Haptics.selectionAsync().catch(() => {});
    const l = locations[id];
    if (next && l) map.current?.focus(l.lat, l.lng, 16);
    if (next && sheet === 0) setSheet(1);
  }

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
    const r = await insertOrQueue('events', [
      {
        circle_id: circle.id,
        user_id: userId,
        type: 'checkin',
        lat: pos?.coords.latitude ?? null,
        lng: pos?.coords.longitude ?? null,
      },
    ]);
    if (r.status === 'error') Alert.alert('No se pudo enviar', errorMessage(r.error));
    else if (r.status === 'queued') Alert.alert('Sin conexión', 'Lo enviaremos solo en cuanto vuelva la señal.');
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
        fitPad={fitPad}
        onSelectPerson={selectPerson}
      />

      {/* Cabecera */}
      <View style={{ position: 'absolute', top: insets.top + 10, left: 14, right: 14, gap: 10 }} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} pointerEvents="box-none">
          <Pressable
            onPress={() => setPickCircle(true)}
            style={[
              {
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: '#fff',
                paddingHorizontal: 14,
                paddingVertical: 11,
                borderRadius: radius.pill,
              },
              shadow(2),
            ]}
          >
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="people" size={17} color={colors.primary} />
            </View>
            <Text style={{ flex: 1, fontFamily: font.extrabold, fontSize: 16, color: colors.text, letterSpacing: -0.3 }} numberOfLines={1}>
              {circle?.name ?? 'Círculo'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={colors.muted} />
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/actividad')}
            accessibilityLabel={newActivity ? `Actividad: ${newActivity} avisos nuevos` : 'Actividad'}
            style={[{ backgroundColor: '#fff', width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' }, shadow(2)]}
          >
            <Ionicons name="notifications" size={21} color={colors.primary} />
            {newActivity ? (
              <View style={{ position: 'absolute', top: 7, right: 7, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: '#fff' }}>
                <Text style={{ color: '#fff', fontSize: 10, fontFamily: font.extrabold }}>{newActivity > 9 ? '9+' : newActivity}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => setSosOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="SOS: pedir ayuda a tu círculo"
            style={({ pressed }) => [
              {
                backgroundColor: colors.danger,
                width: 50,
                height: 50,
                borderRadius: 25,
                alignItems: 'center',
                justifyContent: 'center',
                transform: [{ scale: pressed ? 0.94 : 1 }],
              },
              shadow(2),
              { shadowColor: colors.danger, shadowOpacity: 0.5 },
            ]}
          >
            <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 14, letterSpacing: 0.5 }}>SOS</Text>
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
            <Text style={{ flex: 1, color: colors.text, fontFamily: font.semibold, fontSize: 13 }}>{banner.text}</Text>
            <Text style={{ color: colors.primary, fontFamily: font.extrabold }}>{banner.action}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Panel de personas: se arrastra entre pequeño, medio y completo */}
      <BottomSheet
        level={sheet}
        onLevelChange={setSheet}
        above={
          <View style={{ alignItems: 'flex-end', paddingHorizontal: 14, gap: 10 }} pointerEvents="box-none">
            <MapButton icon="scan-outline" label="Ver a todos" onPress={() => map.current?.fitAll()} />
            <MapButton
              icon="locate"
              label="Ir a mi ubicación"
              onPress={() => {
                if (myLoc) map.current?.focus(myLoc.lat, myLoc.lng, 16);
                else askLocation();
              }}
            />
          </View>
        }
        header={
          <View style={{ paddingHorizontal: 18, paddingBottom: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <QuickAction icon="checkmark-circle" label="Estoy bien" tint={colors.success} onPress={checkIn} />
              <QuickAction icon="navigate" label="Trayecto" tint={colors.primary} onPress={() => router.navigate('/seguridad')} />
              <QuickAction icon="ellipse-outline" label="Burbuja" tint="#0984E3" onPress={() => router.navigate('/seguridad')} />
              <QuickAction icon="home" label="Lugares" tint={colors.warning} onPress={() => router.navigate('/lugares')} />
            </View>
          </View>
        }
      >
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 24 }} scrollEnabled={sheet > 0}>
          <Text style={{ fontSize: 13, fontFamily: font.extrabold, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 6, marginBottom: 2 }}>
            {members.length} {members.length === 1 ? 'persona' : 'personas'} en {circle?.name ?? 'el círculo'}
          </Text>
          {members.map((m) => {
            const l = locations[m.user_id];
            const isMe = m.user_id === userId;
            const sos = activeSos(m.user_id, events, now);
            const open = selected === m.user_id;
            return (
              <View
                key={m.user_id}
                style={{
                  marginTop: 6,
                  borderRadius: 18,
                  backgroundColor: open ? colors.primarySoft : sos ? colors.dangerSoft : 'transparent',
                  paddingHorizontal: open || sos ? 10 : 0,
                }}
              >
                <Pressable
                  onPress={() => selectPerson(m.user_id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.profile.name}. ${statusLine(l, places, myLoc, isMe, m.profile.sharing)}`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}
                >
                  <Avatar name={m.profile.name} color={m.profile.color} photo={m.profile.avatar_url} ring={sos ? colors.danger : undefined} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontFamily: font.extrabold, color: sos ? colors.danger : colors.text }} numberOfLines={1}>
                      {m.profile.name}
                      {isMe ? ' (tú)' : ''}
                      {sos ? '  🚨 SOS' : ''}
                    </Text>
                    {(() => {
                      const where = whereLine(l, places, m.profile.sharing, addresses[m.user_id]);
                      return where ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <Ionicons name={where.icon === 'home' ? 'home' : 'location'} size={13} color={where.icon === 'home' ? colors.primary : colors.textSoft} />
                          <Text style={{ flex: 1, fontSize: 13.5, fontFamily: font.semibold, color: colors.textSoft }} numberOfLines={1}>
                            {where.text}
                          </Text>
                        </View>
                      ) : null;
                    })()}
                    <Text style={{ fontSize: 12.5, color: colors.muted, marginTop: 2 }} numberOfLines={1}>
                      {l && m.profile.sharing && !l.bubble_radius_m
                        ? detailLine(l, places, myLoc, isMe)
                        : statusLine(l, places, myLoc, isMe, m.profile.sharing)}
                    </Text>
                  </View>
                  {l && m.profile.sharing ? <Battery level={l.battery} charging={l.is_charging} /> : null}
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#B6BBC7" />
                </Pressable>
                {open ? (
                  <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 12 }}>
                    <PersonAction icon="person" label="Ficha" onPress={() => router.push({ pathname: '/person/[id]', params: { id: m.user_id } })} />
                    {!isMe ? <PersonAction icon="chatbubble" label="Mensaje" onPress={() => router.navigate('/chat')} /> : null}
                    {!isMe && l && m.profile.sharing && !l.bubble_radius_m ? (
                      <PersonAction icon="car" label="Cómo llegar" onPress={() => directionsTo(l.lat, l.lng)} />
                    ) : null}
                    {!isMe && circle ? (
                      <PersonAction
                        icon="hand-left"
                        label="¿Estás bien?"
                        onPress={async () => {
                          const { error } = await supabase.rpc('nudge_member', { c: circle.id, who: m.user_id });
                          Alert.alert(error ? 'No se pudo' : 'Enviado 👋', error ? error.message : `Avisamos a ${m.profile.name} para que confirme que está bien.`);
                        }}
                      />
                    ) : null}
                    {!isMe && cameraReady() && m.profile.camera_consent && circle ? (
                      <PersonAction icon="videocam" label="Cámara" onPress={() => requestCheckin(circle.id, m.user_id, m.profile.name)} />
                    ) : null}
                    <PersonAction icon="time" label="Historial" onPress={() => router.push({ pathname: '/person/[id]', params: { id: m.user_id } })} />
                  </View>
                ) : null}
              </View>
            );
          })}
          {members.length === 1 ? (
            <Pressable
              onPress={() => router.navigate('/circulo')}
              style={{ marginTop: 12, padding: 16, borderRadius: 18, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <Ionicons name="person-add" size={24} color="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 16 }}>Invita a tu familia</Text>
                <Text style={{ color: '#E4E0FF', marginTop: 2 }}>Comparte el código {circle?.invite_code}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#fff" />
            </Pressable>
          ) : null}
        </ScrollView>
      </BottomSheet>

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

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function directionsTo(lat: number, lng: number) {
  const url = Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${lat},${lng}` : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  Linking.openURL(url).catch(() => {});
}

function QuickAction({ icon, label, tint, onPress }: { icon: IconName; label: string; tint: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: tint + '1F', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={24} color={tint} />
      </View>
      <Text style={{ fontSize: 12, fontFamily: font.bold, color: colors.text }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function PersonAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: 'center',
        gap: 4,
        paddingVertical: 10,
        borderRadius: 14,
        backgroundColor: '#fff',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Ionicons name={icon} size={20} color={colors.primary} />
      <Text style={{ fontSize: 12, fontFamily: font.bold, color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

function MapButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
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
          <Text style={{ fontSize: 18, fontFamily: font.extrabold, marginBottom: 8, color: colors.text }}>Tus círculos</Text>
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
              <Text style={{ flex: 1, fontFamily: font.bold, fontSize: 16, color: colors.text }}>{c.name}</Text>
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
      if (!r.ok) {
        setSent({ lat: r.lat, lng: r.lng }); // para que el SMS lleve la ubicación aunque no haya internet
        throw new Error(r.error);
      }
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
            <Text style={{ color: '#fff', fontSize: 22, fontFamily: font.bold, textAlign: 'center' }}>
              {demo ? 'Modo demo: simulando un SOS en' : 'Enviando SOS a todos tus círculos en'}
            </Text>
            <Text style={{ color: '#fff', fontSize: 120, fontFamily: font.extrabold, textAlign: 'center' }}>{count}</Text>
            <Button title="Enviar ya" variant="secondary" onPress={() => setCount(0)} />
            <Button title="Cancelar" variant="ghost" color="#fff" style={{ borderWidth: 2, borderColor: '#fff' }} onPress={onClose} />
          </>
        )}
        {state === 'sending' && <Text style={{ color: '#fff', fontSize: 24, fontFamily: font.extrabold, textAlign: 'center' }}>Enviando…</Text>}
        {state === 'sent' && (
          <>
            <Text style={{ fontSize: 64, textAlign: 'center' }}>🚨</Text>
            <Text style={{ color: '#fff', fontSize: 26, fontFamily: font.extrabold, textAlign: 'center' }}>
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
            <Text style={{ color: '#fff', fontSize: 22, fontFamily: font.extrabold, textAlign: 'center' }}>No se pudo enviar el SOS</Text>
            <Text style={{ color: '#fff', textAlign: 'center' }}>{err}</Text>
            <Button title={`📞 Llamar al ${num}`} variant="secondary" onPress={callEmergency} />
            <Button
              title="💬 Avisar por SMS a mis contactos"
              variant="secondary"
              onPress={async () => {
                const r = await smsContacts(emergencyText('sos', me?.name ?? 'Yo', sent?.lat, sent?.lng));
                if (r === 'no_contacts') Alert.alert('Sin contactos', 'Añádelos en la pestaña Seguridad → Contactos de emergencia.');
                if (r === 'unavailable') Alert.alert('No disponible', 'Este dispositivo no puede enviar SMS.');
              }}
            />
            <Button title="Reintentar" variant="secondary" onPress={send} />
            <Button title="Cerrar" variant="ghost" color="#fff" style={{ borderWidth: 2, borderColor: '#fff' }} onPress={onClose} />
          </>
        )}
      </View>
    </Modal>
  );
}
