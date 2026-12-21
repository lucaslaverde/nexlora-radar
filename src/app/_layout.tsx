// La tarea de ubicación en segundo plano debe registrarse antes que nada.
import '@/lib/tracking';
import '@/lib/webAlert';
import '@/lib/rtcSetup';
import '@/lib/textDefault';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertBanner } from '@/components/AlertBanner';
import { CameraCall } from '@/components/CameraCall';
import { CrashGuard } from '@/components/CrashGuard';
import { NotificationRouter } from '@/components/NotificationRouter';
import { useAppFonts } from '@/lib/fonts';
import { AppProvider } from '@/lib/store';
import { colors, font } from '@/lib/theme';

const headerOpts = {
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.bg },
  headerShadowVisible: false,
  headerTitleStyle: { fontFamily: font.bold, color: colors.text },
  headerBackTitle: 'Atrás',
} as const;

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="login" />
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="setup" />
          <Stack.Screen name="bienvenida" options={{ gestureEnabled: false }} />
          <Stack.Screen name="terminos" options={{ presentation: 'modal' }} />
          <Stack.Screen name="ver" />
          <Stack.Screen name="nueva-clave" />
          <Stack.Screen name="lugares" options={{ headerShown: true, title: 'Lugares', ...headerOpts }} />
          <Stack.Screen name="actividad" options={{ headerShown: true, title: 'Actividad', ...headerOpts }} />
          <Stack.Screen name="ajustes" options={{ headerShown: true, title: 'Ajustes', ...headerOpts }} />
          <Stack.Screen name="person/[id]" options={{ headerShown: true, title: '', ...headerOpts, presentation: 'card' }} />
          <Stack.Screen name="trip/[id]" options={{ headerShown: true, title: 'Trayecto', ...headerOpts }} />
        </Stack>
        <AlertBanner />
        <CrashGuard />
        <CameraCall />
        <NotificationRouter />
      </AppProvider>
    </SafeAreaProvider>
  );
}
