// Página web para poner una contraseña nueva (llega desde el correo de "¿Olvidaste tu contraseña?").
import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, styles } from '@/components/ui';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

type Phase = 'checking' | 'ready' | 'invalid' | 'done';

export default function NewPassword() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return setPhase('invalid');
    (async () => {
      try {
        const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const query = new URLSearchParams(window.location.search);
        const access = hash.get('access_token');
        const refresh = hash.get('refresh_token');
        const code = query.get('code');
        if (access && refresh && hash.get('type') === 'recovery') {
          const { error } = await supabase.auth.setSession({ access_token: access, refresh_token: refresh });
          if (error) throw error;
        } else if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else {
          return setPhase('invalid');
        }
        // Quitar los datos de acceso de la barra de direcciones.
        window.history.replaceState(null, '', window.location.pathname);
        setPhase('ready');
      } catch {
        setPhase('invalid');
      }
    })();
  }, []);

  async function save() {
    setError(null);
    if (pass.length < 8) return setError('La contraseña debe tener al menos 8 caracteres.');
    if (pass !== pass2) return setError('Las dos contraseñas no coinciden.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pass });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    await supabase.auth.signOut().catch(() => {});
    setPhase('done');
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }}>
        <Text style={styles.h1}>Contraseña nueva</Text>
        <Card style={{ gap: 14 }}>
          {phase === 'checking' ? <Text style={styles.p}>Comprobando el enlace…</Text> : null}
          {phase === 'invalid' ? (
            <Text style={styles.p}>Este enlace no es válido o ya caducó. Vuelve a pedirlo desde la app con «¿Olvidaste tu contraseña?».</Text>
          ) : null}
          {phase === 'done' ? (
            <Text style={{ color: colors.success, fontFamily: font.bold, fontSize: 16 }}>
              Listo. Ya puedes entrar en Nexlora Radar con tu contraseña nueva.
            </Text>
          ) : null}
          {phase === 'ready' ? (
            <>
              <Field label="Contraseña nueva" value={pass} onChangeText={setPass} secureTextEntry autoComplete="new-password" placeholder="Mínimo 8 caracteres" />
              <Field label="Repítela" value={pass2} onChangeText={setPass2} secureTextEntry autoComplete="new-password" onSubmitEditing={save} />
              {error ? <Text style={{ color: colors.danger, fontFamily: font.semibold }}>{error}</Text> : null}
              <Button title="Guardar contraseña" onPress={save} loading={busy} />
            </>
          ) : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
