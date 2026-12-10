import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, styles } from '@/components/ui';
import { timeAgo } from '@/lib/geo';
import { describeEvent, isCritical, useApp } from '@/lib/store';
import { colors, font } from '@/lib/theme';

export default function Activity() {
  const { events, profiles, session, reloadCircle, markActivitySeen } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(
    useCallback(() => {
      markActivitySeen();
      return () => markActivitySeen();
    }, [markActivitySeen]),
  );

  return (
    <SafeAreaView style={styles.screen} edges={[]}>
      <FlatList
        data={events}
        keyExtractor={(e) => String(e.id)}
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 10 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await reloadCircle();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: 8 }}>
            <Text style={styles.h1}>Actividad</Text>
            <Text style={[styles.p, { marginTop: 6 }]}>Llegadas, salidas, SOS y avisos de tu círculo.</Text>
          </View>
        }
        ListEmptyComponent={
          <View style={{ alignItems: 'center', padding: 40, gap: 8 }}>
            <Text style={{ fontSize: 40 }}>🔔</Text>
            <Text style={[styles.p, { textAlign: 'center' }]}>
              Aquí aparecerán los avisos. Añade un lugar (por ejemplo, Casa) para recibir llegadas y salidas.
            </Text>
          </View>
        }
        renderItem={({ item: e }) => {
          const p = profiles[e.user_id];
          const who = e.user_id === session?.user.id ? 'Tú' : (p?.name ?? 'Alguien');
          const d = describeEvent(e, who);
          const sos = isCritical(e.type);
          return (
            <Pressable
              onPress={() => router.navigate({ pathname: '/', params: { focus: e.user_id, t: String(Date.now()) } })}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                borderRadius: 18,
                backgroundColor: sos ? colors.dangerSoft : '#fff',
                borderWidth: sos ? 1 : 0,
                borderColor: colors.danger,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View>
                <Avatar name={p?.name ?? '?'} color={p?.color ?? colors.muted} size={42} photo={p?.avatar_url} />
                <Text style={{ position: 'absolute', right: -6, bottom: -6, fontSize: 18 }}>{d.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: font.bold, fontSize: 15, color: sos ? colors.danger : colors.text }}>{d.title}</Text>
                {e.message ? <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{e.message}</Text> : null}
                <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>
                  {timeAgo(e.created_at)} ·{' '}
                  {new Date(e.created_at).toLocaleString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}
