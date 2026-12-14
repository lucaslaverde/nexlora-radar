import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, Tabs } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/lib/store';
import { useTourDone } from '@/lib/tour';
import { isConfigured } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const icon =
  (name: IconName) =>
  ({ color }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={23} />;

export default function TabsLayout() {
  const { ready, session, circlesLoaded, circles, demo, unreadChat } = useApp();
  const insets = useSafeAreaInsets();
  const tourDone = useTourDone();

  if (!isConfigured && !demo) return <Redirect href="/setup" />;
  if (!ready || (session && !circlesLoaded) || (session && !demo && tourDone === null)) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }
  if (!session) return <Redirect href="/login" />;
  if (circles.length === 0) return <Redirect href="/onboarding" />;
  if (!demo && tourDone === false) return <Redirect href="/bienvenida" />;

  return (
    <View style={{ flex: 1 }}>
      {demo ? <DemoBanner /> : null}
      {/* La franja demo ya ocupa la zona superior segura: debajo, el margen superior es 0. */}
      <SafeAreaInsetsContext.Provider value={demo ? { ...insets, top: 0 } : insets}>
      <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: {
          borderTopColor: colors.hairline,
          backgroundColor: '#fff',
          height: Platform.OS === 'web' ? 78 : 60 + insets.bottom,
          paddingBottom: Platform.OS === 'web' ? 18 : insets.bottom ? insets.bottom : 12,
          paddingTop: 8,
        },
        tabBarLabelStyle: { fontFamily: font.bold, fontSize: 10.5, letterSpacing: -0.2, lineHeight: 14, marginTop: 3 },
        tabBarItemStyle: { paddingTop: 2 },
        tabBarIconStyle: { marginBottom: -1 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Mapa', tabBarIcon: icon('map') }} />
      <Tabs.Screen name="conduccion" options={{ title: 'Conducción', tabBarIcon: icon('car-sport') }} />
      <Tabs.Screen name="seguridad" options={{ title: 'Seguridad', tabBarIcon: icon('shield-checkmark') }} />
      <Tabs.Screen
        name="chat"
        options={{ title: 'Chat', tabBarIcon: icon('chatbubbles'), tabBarBadge: unreadChat ? (unreadChat > 9 ? '9+' : unreadChat) : undefined }}
      />
      <Tabs.Screen name="circulo" options={{ title: 'Círculo', tabBarIcon: icon('people') }} />
    </Tabs>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/** Franja fija arriba mientras se usa la demo, con salida a crear cuenta. */
function DemoBanner() {
  const { exitDemo } = useApp();
  return (
    <SafeAreaView edges={['top']} style={{ backgroundColor: colors.primaryDeep }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 9 }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 12 }}>✦</Text>
        </View>
        <Text style={{ flex: 1, color: '#fff', fontFamily: font.bold, fontSize: 13 }} numberOfLines={1}>
          Demo · datos de ejemplo
        </Text>
        <Pressable
          onPress={() => {
            exitDemo();
            router.replace('/login');
          }}
          style={{ backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 }}
        >
          <Text style={{ color: colors.primaryDeep, fontFamily: font.extrabold, fontSize: 13 }}>Crear mi cuenta</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
