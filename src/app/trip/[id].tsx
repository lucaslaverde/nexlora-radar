import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { RadarMap } from '@/components/RadarMap';
import { Avatar, Card, styles } from '@/components/ui';
import { useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import type { Trip } from '@/lib/types';
import { durTxt, kmh, ScoreBadge } from '@/components/DrivingUi';

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profiles } = useApp();
  const [trip, setTrip] = useState<Trip | null>(null);

  useEffect(() => {
    supabase
      .from('trips')
      .select('*')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => setTrip(data as Trip | null));
  }, [id]);

  const p = trip ? profiles[trip.user_id] : null;
  const route = useMemo(
    () => (trip?.path?.length ? { points: trip.path, color: p?.color ?? colors.primary, key: trip.id } : null),
    [trip, p?.color],
  );

  if (!trip) return <View style={styles.screen} />;
  const rows: [string, string][] = [
    ['Distancia', `${(trip.distance_m / 1000).toFixed(1).replace('.', ',')} km`],
    ['Duración', durTxt(trip.duration_s)],
    ['Velocidad media', `${kmh(trip.avg_speed)} km/h`],
    ['Velocidad máxima', `${kmh(trip.top_speed)} km/h`],
    ['Frenazos bruscos', String(trip.hard_brakes)],
    ['Acelerones', String(trip.rapid_accels)],
    ['Tiempo por encima del límite', trip.speeding_s ? durTxt(trip.speeding_s) : '0'],
    ['Usando la app al volante', trip.phone_use_s ? durTxt(trip.phone_use_s) : '0'],
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <Stack.Screen options={{ title: `${trip.start_place ?? 'Salida'} → ${trip.end_place ?? 'Destino'}` }} />
      <View style={{ height: 300 }}>
        <RadarMap people={[]} places={[]} route={route} />
      </View>
      <View style={{ padding: 20, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {p ? <Avatar name={p.name} color={p.color} photo={p.avatar_url} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontFamily: font.extrabold, color: colors.text }}>{p?.name ?? 'Trayecto'}</Text>
            <Text style={{ color: colors.muted }}>
              {new Date(trip.started_at).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} –{' '}
              {new Date(trip.ended_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
          <ScoreBadge score={trip.score} size={56} />
        </View>
        <Card style={{ gap: 2 }}>
          {rows.map(([k, v], i) => (
            <View key={k} style={{ flexDirection: 'row', paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
              <Text style={{ flex: 1, color: colors.muted }}>{k}</Text>
              <Text style={{ fontFamily: font.extrabold, color: colors.text }}>{v}</Text>
            </View>
          ))}
        </Card>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>
          La puntuación empieza en 100 y baja con frenazos, acelerones, exceso de velocidad y uso de la app al volante. Los datos salen del GPS del
          móvil, así que son aproximados.
        </Text>
      </View>
    </ScrollView>
  );
}
