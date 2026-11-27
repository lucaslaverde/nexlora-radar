import { Ionicons } from '@expo/vector-icons';
import { Redirect, Tabs } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useApp } from '@/lib/store';
import { isConfigured } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const icon =
  (name: IconName) =>
  ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  const { ready, session, circlesLoaded, circles } = useApp();

  if (!isConfigured) return <Redirect href="/setup" />;
  if (!ready || (session && !circlesLoaded)) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }
  if (!session) return <Redirect href="/login" />;
  if (circles.length === 0) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: '#9AA0AE',
        tabBarStyle: { borderTopColor: colors.border, ...(Platform.OS === 'web' ? { height: 72, paddingBottom: 12, paddingTop: 6 } : null) },
        tabBarLabelStyle: { fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Mapa', tabBarIcon: icon('map') }} />
      <Tabs.Screen name="lugares" options={{ title: 'Lugares', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="actividad" options={{ title: 'Actividad', tabBarIcon: icon('notifications') }} />
      <Tabs.Screen name="circulo" options={{ title: 'Círculo', tabBarIcon: icon('people') }} />
      <Tabs.Screen name="ajustes" options={{ title: 'Ajustes', tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}
