import { Redirect } from 'expo-router';
import React from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, styles } from '@/components/ui';
import { isConfigured } from '@/lib/supabase';

/** Solo aparece si falta conectar la app con Supabase (src/config.ts). */
export default function Setup() {
  if (isConfigured) return <Redirect href="/" />;
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Text style={{ fontSize: 48 }}>🛰️</Text>
        <Text style={styles.h1}>Falta conectar el servidor</Text>
        <Card>
          <Text style={styles.p}>
            Abre src/config.ts y rellena SUPABASE_URL y SUPABASE_ANON_KEY con los datos de tu proyecto de Supabase
            (Settings → API). Después ejecuta supabase/schema.sql en el SQL Editor y reinicia la app.
          </Text>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
