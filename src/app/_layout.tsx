// La tarea de ubicación en segundo plano debe registrarse antes que nada.
import '@/lib/tracking';
import '@/lib/webAlert';
import '@/lib/rtcSetup';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertBanner } from '@/components/AlertBanner';
import { CameraCall } from '@/components/CameraCall';
import { CrashGuard } from '@/components/CrashGuard';
import { AppProvider } from '@/lib/store';
import { colors } from '@/lib/theme';

export default function RootLayout() {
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
          <Stack.Screen name="lugares" options={{ headerShown: true, title: 'Lugares', headerBackTitle: 'Atrás', headerTintColor: colors.primary }} />
          <Stack.Screen name="actividad" options={{ headerShown: true, title: 'Actividad', headerBackTitle: 'Atrás', headerTintColor: colors.primary }} />
          <Stack.Screen name="ajustes" options={{ headerShown: true, title: 'Ajustes', headerBackTitle: 'Atrás', headerTintColor: colors.primary }} />
          <Stack.Screen
            name="person/[id]"
            options={{ headerShown: true, title: '', headerBackTitle: 'Atrás', headerTintColor: colors.primary, presentation: 'card' }}
          />
          <Stack.Screen
            name="trip/[id]"
            options={{ headerShown: true, title: 'Trayecto', headerBackTitle: 'Atrás', headerTintColor: colors.primary }}
          />
        </Stack>
        <AlertBanner />
        <CrashGuard />
        <CameraCall />
      </AppProvider>
    </SafeAreaProvider>
  );
}
