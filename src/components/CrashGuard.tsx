// Pantalla "¿Estás bien?" tras un posible accidente + acelerómetro mientras conduces.
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { CRASH_WAIT_S, escalateCrash, getPending, listenCrashResponses, onCrashChange, resolveCrash, suspectCrash, type CrashPending } from '@/lib/crash';
import { isDriving } from '@/lib/driving';
import { callEmergency, emergencyNumber } from '@/lib/emergency';
import { colors, font } from '@/lib/theme';

const IMPACT_G = 4; // golpe de más de 4 g mientras conduces

export function CrashGuard() {
  const [pending, setPending] = useState<CrashPending | null>(null);
  const [left, setLeft] = useState(CRASH_WAIT_S);
  const [result, setResult] = useState<'sent' | 'test' | null>(null);

  // Estado compartido con la detección en segundo plano.
  useEffect(() => {
    getPending().then(setPending);
    const off = onCrashChange(setPending);
    const offResp = listenCrashResponses();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') getPending().then(setPending);
    });
    return () => {
      off();
      offResp();
      sub.remove();
    };
  }, []);

  // Acelerómetro solo mientras se conduce (ahorra batería).
  const accelSub = useRef<{ remove: () => void } | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const t = setInterval(async () => {
      const driving = await isDriving();
      if (driving && !accelSub.current) {
        Accelerometer.setUpdateInterval(100);
        accelSub.current = Accelerometer.addListener(({ x, y, z }) => {
          if (Math.sqrt(x * x + y * y + z * z) >= IMPACT_G) suspectCrash('golpe fuerte detectado').catch(() => {});
        });
      } else if (!driving && accelSub.current) {
        accelSub.current.remove();
        accelSub.current = null;
      }
    }, 5000);
    return () => {
      clearInterval(t);
      accelSub.current?.remove();
      accelSub.current = null;
    };
  }, []);

  // Cuenta atrás.
  useEffect(() => {
    if (!pending) return;
    setResult(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    const tick = () => {
      const s = Math.max(0, CRASH_WAIT_S - Math.floor((Date.now() - pending.at) / 1000));
      setLeft(s);
      if (s % 5 === 0) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      if (s === 0) {
        const test = !!pending.test;
        escalateCrash().then(() => setResult(test ? 'test' : 'sent'));
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [pending]);

  const open = !!pending || !!result;
  return (
    <Modal visible={open} animationType="fade" onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: result ? '#1B1F2E' : colors.danger, padding: 28, justifyContent: 'center', gap: 20 }}>
        {pending && !result ? (
          <>
            <Text style={{ fontSize: 56, textAlign: 'center' }}>💥</Text>
            <Text style={{ color: '#fff', fontSize: 28, fontFamily: font.extrabold, textAlign: 'center' }}>
              {pending.test ? 'Simulacro: ¿estás bien?' : '¿Estás bien?'}
            </Text>
            <Text style={{ color: '#FFE3E3', fontSize: 16, textAlign: 'center', lineHeight: 23 }}>
              Parece que tuviste un accidente ({pending.reason}).{'\n'}
              {pending.test ? 'En un caso real avisaríamos' : 'Avisaremos'} a tu círculo con tu ubicación en
            </Text>
            <Text style={{ color: '#fff', fontSize: 96, fontFamily: font.extrabold, textAlign: 'center' }}>{left}</Text>
            <Button title="✅ Estoy bien" variant="secondary" onPress={() => resolveCrash()} />
            <Button
              title="🚨 Necesito ayuda ya"
              variant="ghost"
              color="#fff"
              style={{ borderWidth: 2, borderColor: '#fff' }}
              onPress={() => {
                const test = !!pending.test;
                escalateCrash().then(() => setResult(test ? 'test' : 'sent'));
              }}
            />
          </>
        ) : null}
        {result ? (
          <>
            <Text style={{ fontSize: 56, textAlign: 'center' }}>{result === 'sent' ? '🚨' : '🧪'}</Text>
            <Text style={{ color: '#fff', fontSize: 24, fontFamily: font.extrabold, textAlign: 'center' }}>
              {result === 'sent' ? 'Tu círculo ya está avisado' : 'Simulacro terminado'}
            </Text>
            <Text style={{ color: '#C9CEDD', fontSize: 16, textAlign: 'center', lineHeight: 23 }}>
              {result === 'sent'
                ? 'Recibieron tu ubicación exacta. Si puedes, llama a emergencias.'
                : 'En un accidente real, tu círculo habría recibido un aviso con tu ubicación. No se envió nada.'}
            </Text>
            {result === 'sent' ? <Button title={`📞 Llamar al ${emergencyNumber()}`} variant="danger" onPress={callEmergency} /> : null}
            <Button title="Cerrar" variant="secondary" onPress={() => setResult(null)} />
          </>
        ) : null}
      </View>
    </Modal>
  );
}
