// Bienvenida guiada (solo la primera vez): qué hace la app y permisos explicados con calma.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, styles } from '@/components/ui';
import { registerForPush } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { TERMS_VERSION } from './terminos';
import { useApp } from '@/lib/store';
import { colors, font } from '@/lib/theme';
import { markTourDone } from '@/lib/tour';
import { backgroundAvailable, enableBackground, getPermissionStatus, requestForeground, startTracking } from '@/lib/tracking';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const SLIDES: { icon: IconName; color: string; title: string; text: string; points: string[] }[] = [
  {
    icon: 'map',
    color: colors.primary,
    title: 'Tu familia en un mapa',
    text: 'Ve dónde está cada persona de tu círculo, en tiempo real.',
    points: ['Batería de cada móvil', 'Quién va en coche y a qué velocidad', 'Historial de los últimos 30 días'],
  },
  {
    icon: 'notifications',
    color: colors.success,
    title: 'Avisos que tranquilizan',
    text: 'No tienes que estar mirando el mapa: la app te avisa.',
    points: ['Cuando alguien llega a casa o sale del colegio', 'Si alguien no llega a tiempo', 'Posibles accidentes y botón SOS'],
  },
  {
    icon: 'lock-closed',
    color: '#0984E3',
    title: 'Tú decides',
    text: 'Tu ubicación solo la ve tu círculo de confianza.',
    points: ['Pausa tu ubicación cuando quieras', 'Burbuja: comparte solo tu zona aproximada', 'Borra tu cuenta y tus datos en un toque'],
  },
];

export default function Welcome() {
  const { session } = useApp();
  const [step, setStep] = useState(0);
  const last = step === SLIDES.length;

  async function finish() {
    if (session) { const { error } = await supabase.rpc('accept_terms', { version: TERMS_VERSION }); void error; }
    await markTourDone();
    router.replace('/');
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: '#fff' }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`Paso ${step + 1} de ${SLIDES.length + 1}`}>
          {[...SLIDES, null].map((_, i) => (
            <View key={i} style={{ width: i === step ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === step ? colors.primary : colors.border }} />
          ))}
        </View>
        {!last ? (
          <Pressable onPress={() => setStep(SLIDES.length)} hitSlop={12} accessibilityRole="button">
            <Text style={{ color: colors.muted, fontFamily: font.bold, fontSize: 15 }}>Saltar</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'center', gap: 22 }}>
        {!last ? <Slide {...SLIDES[step]} /> : <Permissions userId={session?.user.id} />}
      </ScrollView>

      <View style={{ padding: 20, gap: 10 }}>
        {!last ? (
          <Button title="Siguiente" onPress={() => setStep(step + 1)} />
        ) : (
          <>
            <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 13, lineHeight: 18 }}>
              Al continuar aceptas los{' '}
              <Text style={{ color: colors.primary, fontFamily: font.bold }} onPress={() => router.push('/terminos')}>
                Términos y condiciones
              </Text>
              , que explican la ubicación y el check-in de cámara.
            </Text>
            <Button title="Acepto y quiero empezar" onPress={finish} />
          </>
        )}
        {step > 0 ? <Button title="Atrás" variant="ghost" onPress={() => setStep(step - 1)} /> : null}
      </View>
    </SafeAreaView>
  );
}

function Slide({ icon, color, title, text, points }: (typeof SLIDES)[number]) {
  return (
    <>
      <View style={{ alignSelf: 'center', width: 140, height: 140, borderRadius: 48, backgroundColor: color + '1A', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={68} color={color} />
      </View>
      <Text style={[styles.h1, { textAlign: 'center', fontSize: 30 }]}>{title}</Text>
      <Text style={[styles.p, { textAlign: 'center', fontSize: 17, lineHeight: 24 }]}>{text}</Text>
      <View style={{ gap: 12, marginTop: 4 }}>
        {points.map((p) => (
          <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="checkmark-circle" size={24} color={color} />
            <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{p}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

type Perm = 'loc' | 'always' | 'notif';

function Permissions({ userId }: { userId?: string }) {
  const [ok, setOk] = useState<Record<Perm, boolean>>({ loc: false, always: false, notif: false });
  useEffect(() => {
    getPermissionStatus()
      .then((s) => setOk((o) => ({ ...o, loc: s.foreground, always: s.background })))
      .catch(() => {});
  }, []);

  async function ask(p: Perm) {
    if (p === 'loc') {
      const g = await requestForeground();
      if (g) startTracking().catch(() => {});
      setOk((o) => ({ ...o, loc: g }));
    } else if (p === 'always') {
      const g = await enableBackground();
      setOk((o) => ({ ...o, always: g }));
    } else if (userId) {
      const s = await registerForPush(userId);
      setOk((o) => ({ ...o, notif: s !== 'denied' }));
    }
  }

  const rows: { id: Perm; icon: IconName; title: string; why: string; show: boolean }[] = [
    { id: 'loc', icon: 'location', title: 'Ubicación', why: 'Para que tu círculo te vea en el mapa.', show: true },
    {
      id: 'always',
      icon: 'infinite',
      title: 'Ubicación «siempre»',
      why: 'Para avisar de llegadas, salidas y accidentes aunque la app esté cerrada. Elige «Permitir siempre».',
      show: backgroundAvailable,
    },
    { id: 'notif', icon: 'notifications', title: 'Notificaciones', why: 'Para recibir SOS, llegadas y mensajes.', show: true },
  ];

  return (
    <>
      <Text style={[styles.h1, { textAlign: 'center', fontSize: 28 }]}>Un último paso</Text>
      <Text style={[styles.p, { textAlign: 'center', fontSize: 16 }]}>
        Activa estos permisos para que la app pueda cuidar de tu familia. Puedes cambiarlos cuando quieras en Ajustes.
      </Text>
      <View style={{ gap: 12 }}>
        {rows
          .filter((r) => r.show)
          .map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.bg, borderRadius: 20, padding: 16 }}>
              <View style={{ width: 46, height: 46, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={r.icon} size={24} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: font.extrabold, fontSize: 16, color: colors.text }}>{r.title}</Text>
                <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 }}>{r.why}</Text>
              </View>
              {ok[r.id] ? (
                <Ionicons name="checkmark-circle" size={30} color={colors.success} accessibilityLabel="Activado" />
              ) : (
                <Button title="Permitir" small onPress={() => ask(r.id)} />
              )}
            </View>
          ))}
      </View>
    </>
  );
}
