import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Card, SectionTitle, styles } from '@/components/ui';
import { getSpeedLimitKmh, setSpeedLimitKmh } from '@/lib/driving';
import { demoTrips } from '@/lib/demo';
import { useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font, shadow } from '@/lib/theme';
import type { Trip } from '@/lib/types';
import { durTxt, kmh, ScoreBadge } from '@/components/DrivingUi';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexBasis: '30%', flexGrow: 1, backgroundColor: colors.bg, borderRadius: 14, padding: 10 }}>
      <Text style={{ fontSize: 18, fontFamily: font.extrabold, color: colors.text }}>{value}</Text>
      <Text style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

export default function DrivingScreen() {
  const { members, session, demo } = useApp();
  const [who, setWho] = useState<string | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(120);
  const ids = useMemo(() => members.map((m) => m.user_id), [members]);

  const load = useCallback(async () => {
    if (demo) { setTrips(demoTrips()); return; }
    if (!ids.length) return;
    setLoading(true);
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const { data } = await supabase
      .from('trips')
      .select('*')
      .in('user_id', ids)
      .gte('started_at', since)
      .order('started_at', { ascending: false })
      .limit(300);
    setTrips((data ?? []) as Trip[]);
    setLoading(false);
  }, [ids, demo]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => {
    getSpeedLimitKmh().then(setLimit);
  }, []);

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const summary = useMemo(() => {
    const out: Record<string, { trips: number; km: number; top: number; brakes: number; accels: number; speeding: number; score: number }> = {};
    for (const t of trips) {
      if (new Date(t.started_at).getTime() < weekAgo) continue;
      const s = (out[t.user_id] ??= { trips: 0, km: 0, top: 0, brakes: 0, accels: 0, speeding: 0, score: 0 });
      s.trips += 1;
      s.km += t.distance_m / 1000;
      s.top = Math.max(s.top, t.top_speed);
      s.brakes += t.hard_brakes;
      s.accels += t.rapid_accels;
      s.speeding += t.speeding_s;
      s.score += t.score;
    }
    for (const k of Object.keys(out)) out[k].score = Math.round(out[k].score / out[k].trips);
    return out;
  }, [trips, weekAgo]);

  const list = who ? trips.filter((t) => t.user_id === who) : trips;
  const name = (id: string) => members.find((m) => m.user_id === id)?.profile.name ?? '?';

  // Recap de la semana para todo el círculo.
  const recap = useMemo(() => {
    const vals = Object.entries(summary);
    const km = vals.reduce((a, [, s]) => a + s.km, 0);
    const tripsN = vals.reduce((a, [, s]) => a + s.trips, 0);
    const best = vals.sort((a, b) => b[1].score - a[1].score)[0];
    return { km, tripsN, bestId: best?.[0] ?? null, bestScore: best?.[1].score ?? 0, drivers: vals.length };
  }, [summary]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primary} />}>
        <Text style={styles.h1}>Conducción</Text>
        <Text style={[styles.p, { marginTop: 6 }]}>
          Los trayectos en coche se detectan solos (a partir de 25 km/h). Ves velocidad máxima, frenazos, acelerones y una puntuación de 0 a 100.
        </Text>
        {demo ? (
          <Card style={{ marginTop: 14, backgroundColor: colors.warningSoft }}>
            <Text style={{ color: colors.text, fontFamily: font.semibold }}>Datos de ejemplo. En tu cuenta, los trayectos se detectan solos cuando alguien conduce con la app instalada.</Text>
          </Card>
        ) : null}

        {recap.tripsN > 0 ? (
          <View
            style={{
              marginTop: 18,
              borderRadius: 22,
              padding: 18,
              backgroundColor: colors.primary,
              ...shadow(2),
            }}
          >
            <Text style={{ color: '#CDBFFF', fontFamily: font.extrabold, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase' }}>Resumen de la semana</Text>
            <View style={{ flexDirection: 'row', marginTop: 12, gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 26 }}>{recap.km.toFixed(0)}</Text>
                <Text style={{ color: '#CDBFFF', fontFamily: font.semibold, fontSize: 12 }}>km recorridos</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 26 }}>{recap.tripsN}</Text>
                <Text style={{ color: '#CDBFFF', fontFamily: font.semibold, fontSize: 12 }}>trayectos</Text>
              </View>
              <View style={{ flex: 1.2 }}>
                <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 26 }}>{recap.bestScore}</Text>
                <Text style={{ color: '#CDBFFF', fontFamily: font.semibold, fontSize: 12 }} numberOfLines={1}>
                  mejor: {recap.bestId ? name(recap.bestId) : '—'}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        <SectionTitle>Por persona (7 días)</SectionTitle>
        <View style={{ gap: 10 }}>
          {members.map((m) => {
            const s = summary[m.user_id];
            return (
              <Pressable key={m.user_id} onPress={() => setWho(who === m.user_id ? null : m.user_id)}>
                <Card style={{ gap: 10, borderWidth: who === m.user_id ? 2 : 0, borderColor: colors.primary }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Avatar name={m.profile.name} color={m.profile.color} photo={m.profile.avatar_url} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontFamily: font.extrabold, color: colors.text }}>
                        {m.profile.name}
                        {m.user_id === session?.user.id ? ' (tú)' : ''}
                      </Text>
                      <Text style={{ color: colors.muted, fontSize: 13 }}>
                        {s ? `${s.trips} trayectos · ${s.km.toFixed(1).replace('.', ',')} km` : 'Sin trayectos esta semana'}
                      </Text>
                    </View>
                    {s ? <ScoreBadge score={s.score} /> : null}
                  </View>
                  {s ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <Stat label="Velocidad máx." value={`${kmh(s.top)} km/h`} />
                      <Stat label="Frenazos" value={String(s.brakes)} />
                      <Stat label="Acelerones" value={String(s.accels)} />
                      <Stat label={`Más de ${limit} km/h`} value={durTxt(s.speeding)} />
                    </View>
                  ) : null}
                </Card>
              </Pressable>
            );
          })}
        </View>

        <SectionTitle>{who ? `Trayectos de ${name(who)}` : 'Todos los trayectos (30 días)'}</SectionTitle>
        {list.length === 0 ? (
          <Card>
            <Text style={styles.p}>Aún no hay trayectos. Aparecerán solos cuando alguien del círculo vaya en coche con la app instalada.</Text>
          </Card>
        ) : (
          <View style={{ gap: 8 }}>
            {list.map((t) => (
              <Pressable key={t.id} onPress={() => router.push({ pathname: '/trip/[id]', params: { id: t.id } })}>
                <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                  <ScoreBadge score={t.score} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: font.bold, color: colors.text }} numberOfLines={1}>
                      {who ? '' : `${name(t.user_id)} · `}
                      {t.start_place ?? 'Salida'} → {t.end_place ?? 'Destino'}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 13 }}>
                      {new Date(t.started_at).toLocaleString([], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {(t.distance_m / 1000).toFixed(1).replace('.', ',')} km · {durTxt(t.duration_s)} · máx {kmh(t.top_speed)} km/h
                    </Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </View>
        )}

        <SectionTitle>Mi límite de velocidad</SectionTitle>
        <Card style={{ gap: 10 }}>
          <Text style={styles.p}>Por encima de este límite cuenta como exceso, y si lo superas en más de 10 km/h se avisa al círculo.</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {[80, 100, 120, 130].map((v) => (
              <Pressable
                key={v}
                onPress={async () => {
                  await setSpeedLimitKmh(v);
                  setLimit(v);
                  if (v !== limit) Alert.alert('Guardado', `Límite: ${v} km/h (en este móvil).`);
                }}
                style={{
                  paddingVertical: 9,
                  paddingHorizontal: 14,
                  borderRadius: 12,
                  backgroundColor: limit === v ? colors.primary : '#fff',
                  borderWidth: 1,
                  borderColor: limit === v ? colors.primary : colors.border,
                }}
              >
                <Text style={{ color: limit === v ? '#fff' : colors.text, fontFamily: font.bold }}>{v} km/h</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
