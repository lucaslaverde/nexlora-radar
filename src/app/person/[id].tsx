import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { RadarMap } from '@/components/RadarMap';
import { cameraReady, requestCheckin } from '@/lib/camera';
import { callEmergency, emergencyNumber } from '@/lib/emergency';
import { Avatar, Battery, Button, Card, SectionTitle, styles } from '@/components/ui';
import { distanceMeters, formatDistance, timeAgo } from '@/lib/geo';
import { activeSos, placeAt, statusLine } from '@/lib/status';
import { demoHistory } from '@/lib/demo';
import { describeEvent, useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

type Point = { lat: number; lng: number; recorded_at: string };

/** Ficha de una persona: estado, batería, cómo llegar y recorrido de hoy. */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profiles, locations, places, events, session, demo, circle } = useApp();
  const [history, setHistory] = useState<Point[]>([]);
  const p = profiles[id];
  const loc = locations[id];
  const isMe = id === session?.user.id;
  const myLoc = session ? locations[session.user.id] : undefined;
  const sos = activeSos(id, events);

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

  function directions() {
    if (!loc) return;
    const url =
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?daddr=${loc.lat},${loc.lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;
    Linking.openURL(url);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
      <Stack.Screen options={{ title: p.name }} />
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={p.name} color={p.color} size={88} photo={p.avatar_url} ring={sos ? colors.danger : undefined} />
        <Text style={styles.h1}>
          {p.name}
          {isMe ? ' (tú)' : ''}
        </Text>
        <Text style={[styles.p, { textAlign: 'center' }]}>{statusLine(loc, places, myLoc, isMe, p.sharing)}</Text>
        {loc && p.sharing ? <Battery level={loc.battery} charging={loc.is_charging} /> : null}
      </View>

      {sos ? (
        <Card style={{ marginTop: 18, backgroundColor: colors.danger }}>
          <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 18 }}>🚨 SOS activo</Text>
          <Text style={{ color: '#FFE3E3', marginTop: 4 }}>Enviado {timeAgo(sos.created_at)}. Contacta con {p.name} cuanto antes.</Text>
          <Button title={`📞 Llamar al ${emergencyNumber()}`} variant="secondary" style={{ marginTop: 12 }} onPress={callEmergency} />
        </Card>
      ) : null}

      {!isMe ? (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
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
          {cameraReady() && p.camera_consent && circle ? (
            <Button title="📹 Check-in de cámara" variant="secondary" style={{ flex: 1 }} onPress={() => requestCheckin(circle.id, id, p.name)} />
          ) : null}
        </View>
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
    </ScrollView>
  );
}
