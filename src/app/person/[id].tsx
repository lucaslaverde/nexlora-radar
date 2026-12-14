import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { RadarMap, type MapPerson } from '@/components/RadarMap';
import { cameraReady, requestCheckin } from '@/lib/camera';
import { callEmergency, emergencyNumber } from '@/lib/emergency';
import { Avatar, Battery, Button, Card, SectionTitle, styles } from '@/components/ui';
import { distanceMeters, formatDistance, initials, timeAgo } from '@/lib/geo';
import { reverseGeocode } from '@/lib/geocode';
import { activeSos, isStale, placeAt, statusLine } from '@/lib/status';
import { demoHistory } from '@/lib/demo';
import { describeEvent, useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

type Point = { lat: number; lng: number; recorded_at: string };

const QUICK = ['👋 ¿Dónde estás?', '🚗 Voy en camino', '✅ Ya llegué', '🙏 ¿Me recoges?'];

function Chip({ icon, label }: { icon: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F3F2FA', borderRadius: 13, paddingVertical: 9, paddingHorizontal: 13 }}>
      <Text style={{ fontSize: 14 }}>{icon}</Text>
      <Text style={{ fontFamily: font.bold, color: colors.text, fontSize: 13 }}>{label}</Text>
    </View>
  );
}

/** Ficha de una persona, estilo Life360: mapa en vivo, estado, batería, mensajes rápidos y recorrido. */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profiles, locations, places, events, session, demo, circle } = useApp();
  const [history, setHistory] = useState<Point[]>([]);
  const [now, setNow] = useState(Date.now());
  const [address, setAddress] = useState<string | null>(null);
  const p = profiles[id];
  const loc = locations[id];
  const isMe = id === session?.user.id;
  const myLoc = session ? locations[session.user.id] : undefined;
  const sos = activeSos(id, events);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Dirección real (calle/barrio) de la ubicación actual, estilo Life360.
  useEffect(() => {
    let on = true;
    // Con burbuja (zona aproximada) no mostramos dirección: sería revelar el punto.
    if (loc && p?.sharing && !loc.bubble_radius_m) reverseGeocode(loc.lat, loc.lng).then((a) => on && setAddress(a));
    else setAddress(null);
    return () => {
      on = false;
    };
  }, [loc?.lat, loc?.lng, p?.sharing]);

  const [day, setDay] = useState(0); // 0 = hoy, 1 = ayer… hasta 29
  const days = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - i);
        return d;
      }),
    [],
  );

  useEffect(() => {
    if (demo) {
      setHistory(demoHistory(id, day));
      return;
    }
    const from = days[day];
    const to = new Date(from.getTime() + 24 * 3600 * 1000);
    supabase
      .from('location_history')
      .select('lat,lng,recorded_at')
      .eq('user_id', id)
      .gte('recorded_at', from.toISOString())
      .lt('recorded_at', to.toISOString())
      .order('recorded_at', { ascending: false })
      .limit(1000)
      .then(({ data }) => setHistory((data ?? []) as Point[]));
  }, [id, demo, day, days]);

  const route = useMemo(
    () =>
      history.length
        ? { points: [...history].reverse().map((h) => [h.lat, h.lng] as [number, number]), color: profiles[id]?.color ?? colors.primary, key: `${id}-${day}-${history.length}` }
        : null,
    [history, id, day, profiles],
  );

  // Persona en el mapa superior (ubicación actual en vivo).
  const mapPeople = useMemo<MapPerson[]>(() => {
    if (!loc || !p?.sharing) return [];
    return [
      {
        id,
        name: p.name,
        initials: initials(p.name),
        color: p.color,
        lat: loc.lat,
        lng: loc.lng,
        accuracy: loc.accuracy,
        me: isMe,
        stale: isStale(loc, now),
        sos: !!sos,
        bubble: loc.bubble_radius_m ?? null,
        driving: loc.activity === 'driving',
        selected: true,
        photo: p.avatar_url ?? null,
      },
    ];
  }, [loc, p, id, isMe, sos, now]);

  // Resumen del día: tramos en lugares conocidos y kilómetros recorridos.
  const summary = useMemo(() => {
    let km = 0;
    for (let i = 1; i < history.length; i++) {
      km += distanceMeters(history[i - 1].lat, history[i - 1].lng, history[i].lat, history[i].lng) / 1000;
    }
    const stops: { name: string; at: string }[] = [];
    for (const h of [...history].reverse()) {
      const pl = placeAt({ ...h, user_id: id, accuracy: null, speed: null, battery: null, is_charging: null, updated_at: h.recorded_at }, places);
      const label = pl?.name ?? null;
      if (label && stops[stops.length - 1]?.name !== label) stops.push({ name: label, at: h.recorded_at });
    }
    return { km, stops: stops.reverse() };
  }, [history, places, id]);

  if (!p) return <View style={styles.screen} />;
  const personEvents = events.filter((e) => e.user_id === id).slice(0, 15);
  const speedKmh = loc && loc.speed != null && loc.speed > 0 ? Math.round(loc.speed * 3.6) : null;
  const distFromMe = !isMe && loc && myLoc ? distanceMeters(myLoc.lat, myLoc.lng, loc.lat, loc.lng) : null;

  function directions() {
    if (!loc) return;
    const url =
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?daddr=${loc.lat},${loc.lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;
    Linking.openURL(url);
  }

  async function sendQuick(body: string) {
    if (demo) {
      Alert.alert('Mensaje enviado 💬', `Le enviamos a ${p.name}: «${body}»`);
      return;
    }
    if (!circle || !session) return;
    const { error } = await supabase.from('messages').insert({ circle_id: circle.id, user_id: session.user.id, body });
    Alert.alert(error ? 'No se pudo' : 'Mensaje enviado 💬', error ? error.message : `Le enviamos a ${p.name}: «${body}»`);
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: p.name }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 50 }}>
        {/* Mapa en vivo (ubicación actual) */}
        <View style={{ height: 300, backgroundColor: '#E8ECF2' }}>
          <RadarMap
            people={mapPeople}
            places={places.map((pl) => ({ id: pl.id, name: pl.name, lat: pl.lat, lng: pl.lng, radius: pl.radius_m }))}
          />
          {!loc || !p.sharing ? (
            <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
              <Text style={{ backgroundColor: '#fff', padding: 10, borderRadius: 12, color: colors.muted, fontFamily: font.semibold }}>
                {isMe ? 'Activa tu ubicación para verte aquí' : `${p.name} tiene la ubicación en pausa`}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: 20 }}>
          {/* Tarjeta de cabecera que solapa el mapa */}
          <Card style={{ marginTop: -46, alignItems: 'center', gap: 6 }}>
            <View style={{ marginTop: -56 }}>
              <Avatar name={p.name} color={p.color} size={84} photo={p.avatar_url} ring={sos ? colors.danger : '#fff'} />
            </View>
            <Text style={styles.h1}>
              {p.name}
              {isMe ? ' (tú)' : ''}
            </Text>
            <Text style={[styles.p, { textAlign: 'center', marginTop: -2 }]}>{statusLine(loc, places, myLoc, isMe, p.sharing)}</Text>
            {address && loc && p.sharing ? (
              <Text style={{ color: colors.text, fontFamily: font.semibold, fontSize: 14, textAlign: 'center' }}>📍 {address}</Text>
            ) : null}
            {loc && p.sharing ? (
              <Text style={{ color: colors.muted, fontSize: 13 }}>Actualizado {timeAgo(loc.updated_at)}</Text>
            ) : null}

            {/* Chips de datos (batería, velocidad, distancia) */}
            {loc && p.sharing ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 10 }}>
                {loc.battery != null ? (
                  <View style={{ backgroundColor: '#F3F2FA', borderRadius: 13, paddingVertical: 7, paddingHorizontal: 11 }}>
                    <Battery level={loc.battery} charging={loc.is_charging} />
                  </View>
                ) : null}
                {speedKmh != null ? <Chip icon="🚗" label={`${speedKmh} km/h`} /> : null}
                {distFromMe != null ? <Chip icon="🧭" label={`a ${formatDistance(distFromMe)}`} /> : null}
              </View>
            ) : null}
          </Card>

          {sos ? (
            <Card style={{ marginTop: 14, backgroundColor: colors.danger }}>
              <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 18 }}>🚨 SOS activo</Text>
              <Text style={{ color: '#FFE3E3', marginTop: 4 }}>Enviado {timeAgo(sos.created_at)}. Contacta con {p.name} cuanto antes.</Text>
              <Button title={`📞 Llamar al ${emergencyNumber()}`} variant="secondary" style={{ marginTop: 12 }} onPress={callEmergency} />
            </Card>
          ) : null}

          {!isMe ? (
            <>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                {loc && p.sharing ? <Button title="🧭 Cómo llegar" style={{ flex: 1 }} onPress={directions} /> : null}
                {circle ? (
                  <Button
                    title="👋 ¿Estás bien?"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={async () => {
                      const { error } = await supabase.rpc('nudge_member', { c: circle.id, who: id });
                      Alert.alert(error ? 'No se pudo' : 'Enviado 👋', error ? error.message : `Avisamos a ${p.name} para que confirme que está bien.`);
                    }}
                  />
                ) : null}
              </View>
              {cameraReady() && p.camera_consent && circle ? (
                <Button title="📹 Check-in de cámara" variant="secondary" style={{ marginTop: 10 }} onPress={() => requestCheckin(circle.id, id, p.name)} />
              ) : null}

              {/* Mensajes rápidos, tipo Life360 */}
              {circle || demo ? (
                <>
                  <SectionTitle>Mensaje rápido</SectionTitle>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {QUICK.map((q) => (
                      <Pressable
                        key={q}
                        onPress={() => sendQuick(q)}
                        style={{
                          flexGrow: 1,
                          flexBasis: '45%',
                          backgroundColor: '#fff',
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: 14,
                          paddingVertical: 14,
                          paddingHorizontal: 12,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontFamily: font.bold, color: colors.text, fontSize: 14 }}>{q}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          ) : null}

          <SectionTitle>Historial (30 días)</SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
            {days.map((d, i) => (
              <Pressable
                key={i}
                onPress={() => setDay(i)}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  backgroundColor: day === i ? colors.primary : '#fff',
                  borderWidth: 1,
                  borderColor: day === i ? colors.primary : colors.border,
                }}
              >
                <Text style={{ color: day === i ? '#fff' : colors.text, fontFamily: font.bold }}>
                  {i === 0 ? 'Hoy' : i === 1 ? 'Ayer' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ height: 260, borderRadius: 20, overflow: 'hidden', marginBottom: 12, backgroundColor: '#E8ECF2' }}>
            <RadarMap people={[]} places={places.map((pl) => ({ id: pl.id, name: pl.name, lat: pl.lat, lng: pl.lng, radius: pl.radius_m }))} route={route} />
            {!history.length ? (
              <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
                <Text style={{ backgroundColor: '#fff', padding: 10, borderRadius: 12, color: colors.muted, fontFamily: font.semibold }}>Sin recorrido ese día</Text>
              </View>
            ) : null}
          </View>
          <Card style={{ gap: 10 }}>
            <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 16 }}>
              {history.length ? `${formatDistance(summary.km * 1000)} recorridos` : 'Sin recorrido registrado'}
            </Text>
            {summary.stops.map((s, i) => (
              <Text key={i} style={{ color: colors.muted }}>
                📍 {s.name} · {new Date(s.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
              </Text>
            ))}
          </Card>

          <SectionTitle>Avisos recientes</SectionTitle>
          <Card style={{ gap: 10 }}>
            {personEvents.length === 0 ? <Text style={styles.p}>Sin avisos todavía.</Text> : null}
            {personEvents.map((e) => {
              const d = describeEvent(e, p.name);
              return (
                <Text key={e.id} style={{ color: colors.text }}>
                  {d.icon} {d.title} <Text style={{ color: colors.muted }}>· {timeAgo(e.created_at)}</Text>
                </Text>
              );
            })}
          </Card>
        </View>
      </ScrollView>
    </View>
  );
}
