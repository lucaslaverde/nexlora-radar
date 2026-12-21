import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { cameraReady } from '@/lib/camera';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, Field, SectionTitle, styles } from '@/components/ui';
import { deleteMyPhotos, pickAndUploadPhoto } from '@/lib/chatPhotos';
import { clearPushToken, registerForPush, type PushStatus } from '@/lib/notifications';
import { demoNotice } from '@/lib/demo';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { AVATAR_COLORS, colors, font } from '@/lib/theme';
import { backgroundAvailable, enableBackground, getBatterySaver, getPermissionStatus, isExpoGo, isWeb, setBatterySaver, setSharing, type PermissionStatus } from '@/lib/tracking';

export default function Settings() {
  const { me, session, reloadMe, signOut, demo, exitDemo } = useApp();
  const [name, setName] = useState(me?.name ?? '');
  const [perm, setPerm] = useState<PermissionStatus | null>(null);
  const [push, setPush] = useState<PushStatus | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [busyPhoto, setBusyPhoto] = useState(false);
  const userId = session?.user.id;

  useFocusEffect(
    useCallback(() => {
      if (!demo) getPermissionStatus().then(setPerm).catch(() => {});
      setName(me?.name ?? '');
    }, [me?.name, demo]),
  );

  if (!me || !userId) return null;

  async function saveName() {
    const n = name.trim();
    if (n.length < 2 || n === me!.name) return;
    if (demo) {
      setName(me!.name);
      return demoNotice('Cambiar el nombre');
    }
    setSavingName(true);
    await supabase.from('profiles').update({ name: n }).eq('id', userId!);
    await reloadMe();
    setSavingName(false);
  }

  async function changePhoto() {
    if (demo) return demoNotice('Poner foto de perfil');
    const opts: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      {
        text: 'Elegir foto',
        onPress: async () => {
          setBusyPhoto(true);
          const r = await pickAndUploadPhoto(userId!, 'avatars');
          if (r.ok) {
            const { error } = await supabase.from('profiles').update({ avatar_url: r.url }).eq('id', userId!);
            if (error) Alert.alert('No se pudo guardar', errorMessage(error));
            await reloadMe();
          } else if (r.reason === 'denied') Alert.alert('Sin permiso', 'Permite el acceso a tus fotos en los ajustes del móvil.');
          else if (r.reason === 'error') Alert.alert('No se pudo subir', r.message ?? '');
          setBusyPhoto(false);
        },
      },
    ];
    if (me?.avatar_url)
      opts.push({
        text: 'Quitar foto',
        style: 'destructive',
        onPress: async () => {
          await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId!);
          reloadMe();
        },
      });
    opts.push({ text: 'Cancelar', style: 'cancel' });
    Alert.alert('Foto de perfil', 'Tu círculo la verá en el mapa y en la lista.', opts);
  }

  async function pickColor(c: string) {
    if (demo) return demoNotice('Cambiar el color');
    await supabase.from('profiles').update({ color: c }).eq('id', userId!);
    reloadMe();
  }

  async function toggleSharing(on: boolean) {
    if (demo) return demoNotice('Pausar la ubicación');
    if (!on) {
      Alert.alert(
        'Pausar ubicación',
        'Tu círculo dejará de ver dónde estás y no se enviarán avisos de llegada/salida. El SOS seguirá funcionando.',
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Pausar',
            onPress: async () => {
              await setSharing(userId!, false);
              reloadMe();
            },
          },
        ],
      );
    } else {
      await setSharing(userId!, true);
      reloadMe();
    }
  }

  function deleteAccount() {
    if (demo) return demoNotice('Borrar la cuenta');
    Alert.alert(
      'Borrar cuenta',
      'Se borrarán tu cuenta, tu ubicación, tu historial y tus avisos. No se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Borrar todo',
          style: 'destructive',
          onPress: async () => {
            // Primero las fotos (chat y perfil): la base de datos no puede borrar archivos.
            await deleteMyPhotos(userId!).catch(() => {});
            await clearPushToken(userId!).catch(() => {});
            const { error } = await supabase.rpc('delete_my_account');
            if (error) return Alert.alert('Error', errorMessage(error));
            await signOut().catch(() => {});
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={[]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
        <Text style={styles.h1}>Ajustes</Text>

        <SectionTitle>Tu perfil</SectionTitle>
        <Card style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Pressable onPress={changePhoto} accessibilityRole="button" accessibilityLabel="Cambiar foto de perfil">
              <Avatar name={me.name} color={me.color} size={56} photo={me.avatar_url} />
              <View style={{ position: 'absolute', right: -2, bottom: -2, backgroundColor: colors.primary, borderRadius: 11, width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' }}>
                <Text style={{ color: '#fff', fontSize: 11 }}>{busyPhoto ? '…' : '📷'}</Text>
              </View>
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontFamily: font.extrabold, color: colors.text }}>{me.name}</Text>
              <Text style={{ color: colors.muted }}>{session?.user.email}</Text>
            </View>
          </View>
          <Field label="Nombre visible" value={name} onChangeText={setName} onEndEditing={saveName} returnKeyType="done" />
          {name.trim() !== me.name && name.trim().length >= 2 ? (
            <Button title="Guardar nombre" small onPress={saveName} loading={savingName} />
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            {AVATAR_COLORS.map((c) => (
              <Pressable
                key={c}
                onPress={() => pickColor(c)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  backgroundColor: c,
                  borderWidth: me.color === c ? 3 : 0,
                  borderColor: colors.text,
                }}
              />
            ))}
          </View>
        </Card>

        <SectionTitle>Privacidad y ubicación</SectionTitle>
        {demo ? (
          <Card style={{ gap: 8 }}>
            <Text style={{ fontSize: 16, fontFamily: font.bold, color: colors.text }}>🧪 Estás en modo demo</Text>
            <Text style={styles.p}>
              Las personas, lugares y avisos son ficticios. La demo no usa tu ubicación, no envía notificaciones y no guarda nada.
            </Text>
          </Card>
        ) : (
        <Card style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: font.bold, color: colors.text }}>Compartir mi ubicación</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>
                {me.sharing ? 'Tu círculo te ve en el mapa' : 'En pausa: nadie te ve'}
              </Text>
            </View>
            <Switch value={me.sharing} onValueChange={toggleSharing} trackColor={{ true: colors.primary }} />
          </View>
          <BatterySaverRow />
          <StatusRow
            label="Ubicación"
            ok={!!perm?.foreground}
            okText="Permitida"
            badText="Desactivada"
            onFix={() => Linking.openSettings()}
          />
          <StatusRow
            label="Con la app cerrada"
            ok={!!perm?.background}
            okText="Activo (permitir siempre)"
            badText={isWeb ? 'No disponible en la web' : isExpoGo ? 'No disponible en Expo Go' : 'Solo con la app abierta'}
            onFix={
              !backgroundAvailable
                ? undefined
                : async () => {
                    const ok = await enableBackground();
                    if (!ok) Linking.openSettings();
                    setPerm(await getPermissionStatus());
                  }
            }
          />
          <StatusRow
            label="Notificaciones"
            ok={push === 'enabled'}
            okText="Activadas"
            badText={push === null ? 'Toca para comprobar' : push === 'denied' ? 'Bloqueadas' : 'Solo dentro de la app'}
            onFix={async () => {
              const s = await registerForPush(userId!);
              setPush(s);
              if (s === 'denied') Linking.openSettings();
            }}
          />
        </Card>
        )}
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 10, marginHorizontal: 4, lineHeight: 17 }}>
          Tu ubicación solo la ven las personas de tus círculos. El historial se borra automáticamente a los 30 días. Puedes
          pausar, salir de un círculo o borrar tu cuenta en cualquier momento.
        </Text>

        <CameraConsent />

        <NotifPrefs />

        <SectionTitle>Cuenta</SectionTitle>
        {demo ? (
          <View style={{ gap: 10 }}>
            <Button
              title="Salir de la demo y crear cuenta"
              onPress={() => {
                exitDemo();
                router.replace('/login');
              }}
            />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Button title="Cerrar sesión" variant="secondary" onPress={signOut} />
            <Button title="Borrar mi cuenta y mis datos" variant="ghost" color={colors.danger} onPress={deleteAccount} />
          </View>
        )}

        <Text style={{ color: '#B0B5C1', fontSize: 12, textAlign: 'center', marginTop: 24 }}>
          Nexlora Radar {Constants.expoConfig?.version ?? ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatusRow({
  label,
  ok,
  okText,
  badText,
  onFix,
}: {
  label: string;
  ok: boolean;
  okText: string;
  badText: string;
  onFix?: () => void;
}) {
  return (
    <Pressable
      onPress={ok ? undefined : onFix}
      disabled={ok || !onFix}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}
    >
      <Text style={{ flex: 1, fontSize: 15, fontFamily: font.semibold, color: colors.text }}>{label}</Text>
      <Text style={{ color: ok ? colors.success : colors.warning, fontFamily: font.bold, fontSize: 13 }}>
        {ok ? '● ' : '○ '}
        {ok ? okText : badText}
      </Text>
    </Pressable>
  );
}

function BatterySaverRow() {
  const { demo } = useApp();
  const [on, setOn] = useState(false);
  useEffect(() => {
    getBatterySaver().then(setOn);
  }, []);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontFamily: font.bold, color: colors.text }}>Ahorro de batería</Text>
        <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>
          Usa el GPS con menos frecuencia cuando estás quieto. Gastas menos batería; tu ubicación se actualiza algo más despacio.
        </Text>
      </View>
      <Switch
        value={on}
        onValueChange={(v) => {
          if (demo) return;
          setOn(v);
          setBatterySaver(v);
        }}
        trackColor={{ true: colors.primary }}
      />
    </View>
  );
}

function CameraConsent() {
  const { me, session, reloadMe, demo } = useApp();
  const userId = session?.user.id;
  async function toggle(on: boolean) {
    if (demo || !userId) return;
    await supabase.from('profiles').update({ camera_consent: on }).eq('id', userId);
    reloadMe();
  }
  return (
    <>
      <SectionTitle>Check-in de cámara</SectionTitle>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontFamily: font.bold, color: colors.text }}>Permitir que me pidan check-in</Text>
            <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2, lineHeight: 18 }}>
              Tu círculo podrá pedirte una videollamada en directo (máx. 2 al día, 10 min). Cada vez tú decides si aceptas; la cámara nunca se enciende sola.
            </Text>
          </View>
          <Switch value={!!me?.camera_consent} onValueChange={toggle} trackColor={{ true: colors.primary }} />
        </View>
        {!cameraReady() ? (
          <Text style={{ color: colors.warning, fontSize: 13, fontFamily: font.semibold }}>Solo funciona en la app instalada, no en el navegador.</Text>
        ) : null}
        <Button title="Ver términos y condiciones" variant="ghost" onPress={() => router.push('/terminos')} />
      </Card>
    </>
  );
}

const NOTIF_TYPES: [string, string][] = [
  ['arrive', 'Llegadas a lugares'],
  ['leave', 'Salidas de lugares'],
  ['checkin', '«Estoy bien»'],
  ['eta', 'Trayectos compartidos'],
  ['on_time', 'Llegó a tiempo'],
  ['low_battery', 'Batería baja'],
  ['speeding', 'Exceso de velocidad'],
  ['bubble', 'Burbujas'],
  ['chat', 'Mensajes del chat'],
  ['joined', 'Nuevos miembros'],
];

/** Qué avisos push recibo. SOS, accidentes y «no llegó» llegan siempre. */
function NotifPrefs() {
  const { me, session, reloadMe, demo } = useApp();
  const mute = new Set(me?.prefs?.mute ?? []);
  async function toggle(type: string, on: boolean) {
    if (demo || !session) return demoNotice('Preferencias de avisos');
    const next = new Set(mute);
    if (on) next.delete(type);
    else next.add(type);
    await supabase
      .from('profiles')
      .update({ prefs: { ...(me?.prefs ?? {}), mute: [...next] } })
      .eq('id', session.user.id);
    reloadMe();
  }
  return (
    <>
      <SectionTitle>Avisos que quiero recibir</SectionTitle>
      <Card style={{ gap: 2 }}>
        {NOTIF_TYPES.map(([type, label], i) => (
          <View key={type} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
            <Text style={{ flex: 1, fontSize: 15, color: colors.text }}>{label}</Text>
            <Switch value={!mute.has(type)} onValueChange={(v) => toggle(type, v)} trackColor={{ true: colors.primary }} />
          </View>
        ))}
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8 }}>
          SOS, posibles accidentes y «no llegó a tiempo» llegan siempre: no se pueden apagar.
        </Text>
      </Card>
    </>
  );
}
