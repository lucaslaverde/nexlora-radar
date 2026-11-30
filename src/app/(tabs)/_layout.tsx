import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, Tabs } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/lib/store';
import { useTourDone } from '@/lib/tour';
import { isConfigured } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const icon =
  (name: IconName) =>
  ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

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
        tabBarInactiveTintColor: '#9AA0AE',
        tabBarStyle: { borderTopColor: colors.border, ...(Platform.OS === 'web' ? { height: 72, paddingBottom: 12, paddingTop: 6 } : null) },
        tabBarLabelStyle: { fontWeight: '600' },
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
      {/* Se abren desde Círculo y desde el mapa, sin ocupar sitio en la barra. */}
      <Tabs.Screen name="lugares" options={{ title: 'Lugares', href: null }} />
      <Tabs.Screen name="actividad" options={{ title: 'Actividad', href: null }} />
      <Tabs.Screen name="ajustes" options={{ title: 'Ajustes', href: null }} />
    </Tabs>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/** Franja fija arriba mientras se usa la demo, con salida a crear cuenta. */
function DemoBanner() {
  const { exitDemo } = useApp();
  return (
    <SafeAreaView edges={['top']} style={{ backgroundColor: colors.warning }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 }}>
        <Text style={{ flex: 1, color: '#fff', fontWeight: '800', fontSize: 13 }} numberOfLines={2}>
          🧪 Modo demo · datos ficticios
        </Text>
        <Pressable
          onPress={() => {
            exitDemo();
            router.replace('/login');
          }}
          style={{ backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 }}
        >
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>Salir y crear cuenta</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
