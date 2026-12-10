// Pantalla completa del check-in de cámara: entrante (aceptar/rechazar), saliente y en vivo.
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useApp } from '@/lib/store';
import { CAMERA_MAX_SECONDS, useCameraController } from '@/lib/camera';
import { colors, font } from '@/lib/theme';
import { initials } from '@/lib/geo';
import { VideoView } from './VideoView';

function RoundBtn({ icon, label, color, bg, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; bg: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={30} color={color} />
      </View>
      <Text style={{ color: '#fff', fontFamily: font.bold, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function CameraCall() {
  const { session, profiles } = useApp();
  const userId = session?.user.id ?? null;
  const nameOf = useCallback((id: string) => profiles[id]?.name ?? 'Alguien', [profiles]);
  const { state, accept, decline, hangup, toggleMute, switchCamera } = useCameraController(userId, nameOf);

  useEffect(() => {
    if (state.phase === 'incoming') {
      const t = setInterval(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}), 1500);
      return () => clearInterval(t);
    }
  }, [state.phase]);

  if (state.phase === 'idle') return null;
  const mins = Math.floor(state.secondsLeft / 60);
  const secs = String(state.secondsLeft % 60).padStart(2, '0');
  const isTarget = state.role === 'target';

  return (
    <Modal visible animationType="slide" onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: '#11131C' }}>
        {/* Vídeo en vivo */}
        {state.phase === 'active' ? (
          <>
            {isTarget ? (
              state.localUrl ? (
                <VideoView url={state.localUrl} mirror style={{ position: 'absolute', inset: 0 }} />
              ) : null
            ) : state.remoteUrl ? (
              <VideoView url={state.remoteUrl} style={{ position: 'absolute', inset: 0 }} />
            ) : (
              <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#9AA0AE', fontSize: 16 }}>Conectando el vídeo…</Text>
              </View>
            )}
            {/* Aviso permanente para quien comparte */}
            {isTarget ? (
              <View style={{ position: 'absolute', top: 54, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#12B886' }} />
                <Text style={{ color: '#fff', fontFamily: font.bold }}>Compartiendo tu cámara con {state.peerName}</Text>
              </View>
            ) : null}
          </>
        ) : null}

        {/* Contenido centrado (entrante / saliente / resultado) */}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18 }}>
          {state.phase !== 'active' ? (
            <>
              <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontSize: 44, fontFamily: font.extrabold }}>{initials(state.peerName || '?')}</Text>
              </View>
              <Text style={{ color: '#fff', fontSize: 24, fontFamily: font.extrabold, textAlign: 'center' }}>
                {state.phase === 'incoming'
                  ? `${state.peerName} quiere ver que estás bien`
                  : state.phase === 'outgoing'
                    ? `Pidiendo check-in a ${state.peerName}…`
                    : state.resultText}
              </Text>
              {state.phase === 'incoming' ? (
                <Text style={{ color: '#C9CEDD', textAlign: 'center', fontSize: 15, lineHeight: 22 }}>
                  📹 Check-in de cámara. Si aceptas, compartirás tu cámara y tu audio hasta 10 minutos. Puedes colgar cuando quieras.
                </Text>
              ) : null}
              {state.phase === 'outgoing' ? <Text style={{ color: '#9AA0AE' }}>Suena en su móvil. Si no contesta, te avisaremos.</Text> : null}
            </>
          ) : (
            <View style={{ position: 'absolute', top: 96, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 }}>
              <Text style={{ color: '#fff', fontFamily: font.extrabold }}>
                {state.peerName} · quedan {mins}:{secs}
              </Text>
            </View>
          )}
        </View>

        {/* Mi cámara en pequeño (quien comparte, mientras ve que no hay otra cosa) */}

        {/* Botones de abajo */}
        <View style={{ paddingBottom: 48, paddingTop: 10, gap: 16 }}>
          {state.phase === 'incoming' ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}>
              <RoundBtn icon="close" label="Rechazar" color="#fff" bg={colors.danger} onPress={decline} />
              <RoundBtn icon="videocam" label="Aceptar" color="#fff" bg={colors.success} onPress={accept} />
            </View>
          ) : state.phase === 'active' ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' }}>
              <RoundBtn icon={state.muted ? 'mic-off' : 'mic'} label={state.muted ? 'Silenciado' : 'Micro'} color="#fff" bg="rgba(255,255,255,0.18)" onPress={toggleMute} />
              <RoundBtn icon="call" label="Colgar" color="#fff" bg={colors.danger} onPress={hangup} />
              {isTarget ? <RoundBtn icon="camera-reverse" label="Girar" color="#fff" bg="rgba(255,255,255,0.18)" onPress={switchCamera} /> : null}
            </View>
          ) : state.phase === 'outgoing' ? (
            <View style={{ alignItems: 'center' }}>
              <RoundBtn icon="call" label="Cancelar" color="#fff" bg={colors.danger} onPress={hangup} />
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
