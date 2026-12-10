import { Redirect, router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, styles } from '@/components/ui';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

export default function Login() {
  const { session, startDemo } = useApp();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (session) return <Redirect href="/" />;

  async function submit() {
    setError(null);
    setInfo(null);
    const mail = email.trim().toLowerCase();
    if (!mail.includes('@')) return setError('Escribe un correo válido.');
    if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres.');
    if (mode === 'up' && name.trim().length < 2) return setError('Escribe tu nombre (así te verá tu círculo).');
    setLoading(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { data: { name: name.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          setInfo('Cuenta creada. Te hemos enviado un correo: confírmalo y luego inicia sesión.');
          setMode('in');
        }
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 18, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <View
              style={{
                width: 84,
                height: 84,
                borderRadius: 28,
                backgroundColor: colors.primary,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 42 }}>📡</Text>
            </View>
            <Text style={styles.h1}>Nexlora Radar</Text>
            <Text style={[styles.p, { textAlign: 'center' }]}>
              Sabe que los tuyos están bien.{'\n'}Ubicación en tiempo real, avisos y SOS.
            </Text>
          </View>

          <Card style={{ gap: 14 }}>
            {mode === 'up' && <Field label="Tu nombre" value={name} onChangeText={setName} placeholder="Ej. Lucas" autoComplete="name" />}
            <Field
              label="Correo"
              value={email}
              onChangeText={setEmail}
              placeholder="tu@correo.com"
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
            />
            <Field
              label="Contraseña"
              value={password}
              onChangeText={setPassword}
              placeholder="Mínimo 6 caracteres"
              secureTextEntry
              autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
              onSubmitEditing={submit}
            />
            {error ? <Text style={{ color: colors.danger, fontFamily: font.semibold }}>{error}</Text> : null}
            {info ? <Text style={{ color: colors.success, fontFamily: font.semibold }}>{info}</Text> : null}
            <Button title={mode === 'in' ? 'Entrar' : 'Crear cuenta'} onPress={submit} loading={loading} />
          </Card>

          <Pressable onPress={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(null); }} style={{ alignItems: 'center', padding: 8 }}>
            <Text style={{ color: colors.primary, fontFamily: font.bold, fontSize: 15 }}>
              {mode === 'in' ? '¿No tienes cuenta? Crea una' : '¿Ya tienes cuenta? Inicia sesión'}
            </Text>
          </Pressable>

          <Card style={{ gap: 10, backgroundColor: colors.primarySoft }}>
            <Text style={{ fontFamily: font.extrabold, fontSize: 16, color: colors.text }}>¿Solo quieres echar un vistazo?</Text>
            <Text style={styles.p}>
              Prueba la app con una familia de ejemplo moviéndose por el mapa. Sin cuenta y sin compartir tu ubicación.
            </Text>
            <Button
              title="👀 Probar demo"
              variant="secondary"
              onPress={() => {
                startDemo();
                router.replace('/');
              }}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
