import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { describeEvent, isCritical, useApp } from '@/lib/store';
import { colors, font } from '@/lib/theme';

/** Aviso que aparece arriba cuando alguien del círculo llega, sale o pide ayuda. */
export function AlertBanner() {
  const { alert, dismissAlert, circle, setCircleId } = useApp();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!alert || isCritical(alert.event.type)) return; // SOS, accidente y "no llegó" se quedan hasta cerrarlos
    const t = setTimeout(dismissAlert, 6000);
    return () => clearTimeout(t);
  }, [alert, dismissAlert]);

  if (!alert) return null;
  const sos = isCritical(alert.event.type);
  const d = describeEvent(alert.event, alert.who);

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, zIndex: 100 }}>
      <Pressable
        onPress={() => {
          dismissAlert();
          // Aviso de otro círculo: cambiar a ese círculo para poder ver a la persona en el mapa.
          if (alert.event.circle_id && alert.event.circle_id !== circle?.id) setCircleId(alert.event.circle_id);
          router.navigate({ pathname: '/', params: { focus: alert.event.user_id, t: String(Date.now()) } });
        }}
        style={{
          backgroundColor: sos ? colors.danger : '#fff',
          borderRadius: 18,
          padding: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 8,
        }}
      >
        <Text style={{ fontSize: 26 }}>{d.icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: font.extrabold, fontSize: 15, color: sos ? '#fff' : colors.text }}>{d.title}</Text>
          <Text style={{ fontSize: 13, color: sos ? '#FFE3E3' : colors.muted, marginTop: 2 }}>
            {alert.event.message ?? (sos ? 'Toca para ver dónde está' : 'Toca para verlo en el mapa')}
          </Text>
        </View>
        <Pressable onPress={dismissAlert} hitSlop={12}>
          <Text style={{ fontSize: 18, color: sos ? '#fff' : colors.muted }}>✕</Text>
        </Pressable>
      </Pressable>
    </View>
  );
}
