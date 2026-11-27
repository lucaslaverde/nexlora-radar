import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, ScrollView, Text, View } from 'react-native';
import { Avatar, Battery, Button, Card, SectionTitle, styles } from '@/components/ui';
import { distanceMeters, formatDistance, timeAgo } from '@/lib/geo';
import { activeSos, placeAt, statusLine } from '@/lib/status';
import { demoHistory } from '@/lib/demo';
import { describeEvent, useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type Point = { lat: number; lng: number; recorded_at: string };

/** Ficha de una persona: estado, batería, cómo llegar y recorrido de hoy. */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profiles, locations, places, events, session, demo } = useApp();
  const [history, setHistory] = useState<Point[]>([]);
  const p = profiles[id];
  const loc = locations[id];
  const isMe = id === session?.user.id;
  const myLoc = session ? locations[session.user.id] : undefined;
  const sos = activeSos(id, events);

  useEffect(() => {
    if (demo) {
      setHistory(demoHistory(id));
      return;
    }
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    supabase
      .from('location_history')
      .select('lat,lng,recorded_at')
      .eq('user_id', id)
      .gte('recorded_at', since)
      .order('recorded_at', { ascending: false })
      .limit(300)
      .then(({ data }) => setHistory((data ?? []) as Point[]));
  }, [id, demo]);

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
        <Avatar name={p.name} color={p.color} size={88} ring={sos ? colors.danger : undefined} />
        <Text style={styles.h1}>
          {p.name}
          {isMe ? ' (tú)' : ''}
        </Text>
        <Text style={[styles.p, { textAlign: 'center' }]}>{statusLine(loc, places, myLoc, isMe, p.sharing)}</Text>
        {loc && p.sharing ? <Battery level={loc.battery} charging={loc.is_charging} /> : null}
      </View>

      {sos ? (
        <Card style={{ marginTop: 18, backgroundColor: colors.danger }}>
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 18 }}>🚨 SOS activo</Text>
          <Text style={{ color: '#FFE3E3', marginTop: 4 }}>Enviado {timeAgo(sos.created_at)}. Contacta con {p.name} cuanto antes.</Text>
          <Button title="📞 Llamar al 112" variant="secondary" style={{ marginTop: 12 }} onPress={() => Linking.openURL('tel:112')} />
        </Card>
      ) : null}

      {!isMe && loc && p.sharing ? (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
          <Button title="🧭 Cómo llegar" style={{ flex: 1 }} onPress={directions} />
        </View>
      ) : null}

      <SectionTitle>Últimas 24 horas</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>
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
