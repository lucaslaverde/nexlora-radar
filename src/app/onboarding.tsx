import { Redirect, router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, styles } from '@/components/ui';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import { invalidatePlacesCache } from '@/lib/tracking';
import type { Circle } from '@/lib/types';

/** Crear un círculo nuevo o unirse a uno con código. También se usa desde Ajustes (?add=1). */
export default function Onboarding() {
  const { session, circles, circlesLoaded, reloadCircles, setCircleId, signOut, demo } = useApp();
  const [name, setName] = useState('Familia');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!session) return <Redirect href="/login" />;
  if (demo) return <DemoOnly />;
  const first = circlesLoaded && circles.length === 0;

  async function done(c: Circle) {
    await invalidatePlacesCache();
    await reloadCircles();
    setCircleId(c.id);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  async function create() {
    setError(null);
    setBusy('create');
    try {
      const { data, error } = await supabase.rpc('create_circle', { circle_name: name.trim() || 'Mi círculo' });
      if (error) throw error;
      await done(data as Circle);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function join() {
    setError(null);
    const c = code.trim().toUpperCase();
    if (c.length !== 6) return setError('El código tiene 6 caracteres.');
    setBusy('join');
    try {
      const { data, error } = await supabase.rpc('join_circle', { code: c });
      if (error) throw error;
      const joined = data as Circle | null;
      if (!joined?.id) return setError('Ese código no existe o ya caducó. Pide a quien te invitó que te pase uno nuevo.');
      await done(joined);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 44 }}>👨‍👩‍👧‍👦</Text>
          <Text style={styles.h1}>{first ? 'Crea tu círculo' : 'Añadir círculo'}</Text>
          <Text style={styles.p}>
            Un círculo es tu grupo de confianza: familia, pareja o amigos. Solo quienes estén dentro pueden ver tu ubicación, y
            puedes pausarla cuando quieras.
          </Text>

          <Card style={{ gap: 12 }}>
            <Text style={{ fontFamily: font.extrabold, fontSize: 17, color: colors.text }}>Crear un círculo nuevo</Text>
            <Field label="Nombre" value={name} onChangeText={setName} placeholder="Familia" />
            <Button title="Crear círculo" onPress={create} loading={busy === 'create'} disabled={!!busy} />
          </Card>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
            <Text style={{ color: colors.muted, fontFamily: font.semibold }}>o</Text>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
          </View>

          <Card style={{ gap: 12 }}>
            <Text style={{ fontFamily: font.extrabold, fontSize: 17, color: colors.text }}>Unirme con un código</Text>
            <Field
              label="Código de invitación"
              value={code}
              onChangeText={(t) => setCode(t.toUpperCase())}
              placeholder="ABC123"
              autoCapitalize="characters"
              maxLength={6}
              style={{ fontSize: 24, letterSpacing: 6, fontFamily: font.extrabold, textAlign: 'center' }}
            />
            <Button title="Unirme" variant="secondary" onPress={join} loading={busy === 'join'} disabled={!!busy} />
          </Card>

          {error ? <Text style={{ color: colors.danger, fontFamily: font.semibold }}>{error}</Text> : null}

          {first ? (
            <Button title="Cerrar sesión" variant="ghost" onPress={signOut} />
          ) : (
            <Button title="Cancelar" variant="ghost" onPress={() => router.back()} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function DemoOnly() {
  const { exitDemo } = useApp();
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Text style={{ fontSize: 44 }}>👨‍👩‍👧‍👦</Text>
        <Text style={styles.h1}>Modo demo</Text>
        <Text style={styles.p}>En la demo solo existe el círculo "Familia". Crea una cuenta para crear tus propios círculos o unirte con un código.</Text>
        <Button
          title="Crear cuenta real"
          onPress={() => {
            exitDemo();
            router.replace('/login');
          }}
        />
        <Button title="Volver a la demo" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </ScrollView>
    </SafeAreaView>
  );
}
