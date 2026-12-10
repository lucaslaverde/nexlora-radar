import { Stack } from 'expo-router';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { colors, font } from '@/lib/theme';

export const TERMS_VERSION = 1;

function H({ children }: { children: string }) {
  return <Text style={{ fontSize: 17, fontFamily: font.extrabold, color: colors.text, marginTop: 18, marginBottom: 6 }}>{children}</Text>;
}
function P({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontSize: 15, color: colors.text, lineHeight: 22 }}>{children}</Text>;
}

/** Términos y condiciones. Se enlazan desde la bienvenida y desde Ajustes. */
export default function Terms() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: true, title: 'Términos y condiciones', headerTintColor: colors.primary }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
        <Text style={{ fontSize: 22, fontFamily: font.extrabold, color: colors.text }}>Términos de Nexlora Radar</Text>
        <Text style={{ color: colors.muted, marginTop: 4 }}>Versión {TERMS_VERSION}. Léelos con calma: aquí se explica todo, sin letra pequeña.</Text>

        <H>Qué es esta app</H>
        <P>
          Nexlora Radar es una app de seguridad familiar. Comparte tu ubicación con las personas de tu «círculo» de confianza y te avisa de llegadas,
          salidas, posibles accidentes y emergencias.
        </P>

        <H>Tu ubicación</H>
        <P>
          Solo ven tu ubicación las personas que estén en tus círculos. Puedes pausarla, usar una «burbuja» que muestra solo tu zona aproximada, salir
          de un círculo o borrar tu cuenta cuando quieras. El historial de recorridos se guarda 30 días y luego se borra solo.
        </P>

        <H>Check-in de cámara (importante)</H>
        <P>
          Un miembro de tu círculo puede pedirte un «check-in de cámara»: una videollamada en directo para ver que estás bien. Funciona así, y es
          importante que lo entiendas:
        </P>
        <View style={{ gap: 8, marginTop: 8 }}>
          {[
            'La cámara NUNCA se enciende sola. Cada vez que alguien lo pide, tu móvil suena y TÚ decides si aceptas o rechazas, en ese momento.',
            'Si aceptas, compartes tu cámara y tu micrófono en directo. Puedes colgar cuando quieras, y el móvil muestra el indicador de cámara activa todo el tiempo.',
            'Cada persona puede pedirte como máximo 2 check-in al día, de 10 minutos como máximo cada uno.',
            'Debes activar tú este permiso en Ajustes («Permitir check-in de cámara»). Viene desactivado. Si no lo activas, nadie puede pedírtelo.',
            'Si no contestas, no se comparte nada; solo se avisa a quien lo pidió de que no respondiste.',
          ].map((t) => (
            <View key={t} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={{ color: colors.primary, fontFamily: font.extrabold }}>•</Text>
              <Text style={{ flex: 1, fontSize: 15, color: colors.text, lineHeight: 22 }}>{t}</Text>
            </View>
          ))}
        </View>

        <H>Uso responsable</H>
        <P>
          Esta app es para cuidarse entre personas que se dan permiso mutuamente. No está permitido usarla para vigilar a alguien sin su conocimiento
          ni para controlar a una persona en contra de su voluntad. Cada uno controla sus propios permisos y puede retirarlos en cualquier momento.
        </P>

        <H>Emergencias</H>
        <P>
          Nexlora Radar NO es un servicio de emergencias ni sustituye a la policía, bomberos o ambulancias. Ante un peligro real, llama siempre al
          número de emergencias de tu país (en Colombia, el 123).
        </P>

        <H>Tus datos</H>
        <P>
          Tus datos se guardan en Supabase para que la app funcione. No se venden ni se comparten con anunciantes. Al borrar tu cuenta se borran tu
          ubicación, tu historial y tus avisos.
        </P>

        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 24, lineHeight: 19 }}>
          Esta es una app personal hecha para familias y amigos. Si tienes dudas sobre su uso, consúltalo con las personas de tu círculo.
        </Text>
      </ScrollView>
    </View>
  );
}
