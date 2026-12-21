import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import React from 'react';
import { Alert, Pressable, ScrollView, Share, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, SectionTitle, styles } from '@/components/ui';
import { demoNotice } from '@/lib/demo';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import { invalidatePlacesCache } from '@/lib/tracking';

export default function CircleScreen() {
  const { circle, members, session, reloadCircles, reloadCircle, demo } = useApp();
  const userId = session?.user.id;
  const amAdmin = members.some((m) => m.user_id === userId && m.role === 'admin');
  const myMembership = members.find((m) => m.user_id === userId);
  const sharingHere = myMembership?.sharing !== false;
  if (!circle) return null;
  const expiresAt = circle.invite_expires_at ? new Date(circle.invite_expires_at) : null;
  const expired = !!expiresAt && expiresAt.getTime() < Date.now();
  const expiryText = !expiresAt
    ? null
    : expired
      ? 'Este código ya caducó. Crea uno nuevo para invitar.'
      : `Sirve hasta el ${expiresAt.toLocaleDateString('es', { day: 'numeric', month: 'long' })}.`;

  const inviteText = `Únete a mi círculo "${circle.name}" en Nexlora Radar para que podamos vernos en el mapa y avisarnos si pasa algo.\n\nCódigo: ${circle.invite_code}`;

  async function rotate() {
    if (demo) return demoNotice('Cambiar el código');
    Alert.alert('Nuevo código', 'El código actual dejará de funcionar y el nuevo servirá 7 días. Quienes ya están dentro siguen en el círculo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cambiar',
        onPress: async () => {
          const { error } = await supabase.rpc('rotate_invite_code', { c: circle!.id });
          if (error) Alert.alert('Error', errorMessage(error));
          reloadCircles();
        },
      },
    ]);
  }

  function memberOptions(id: string, name: string, isAdmin: boolean) {
    if (demo) return demoNotice('Gestionar miembros');
    Alert.alert(name, isAdmin ? 'Es administrador del círculo.' : 'Es miembro del círculo.', [
      {
        text: isAdmin ? 'Quitar de administrador' : 'Hacer administrador',
        onPress: async () => {
          const { error } = await supabase.rpc('set_member_role', { c: circle!.id, member: id, new_role: isAdmin ? 'member' : 'admin' });
          if (error) Alert.alert('Error', errorMessage(error));
          reloadCircle();
        },
      },
      { text: 'Expulsar del círculo', style: 'destructive', onPress: () => removeMember(id, name) },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }

  function removeMember(id: string, name: string) {
    Alert.alert('Expulsar', `¿Sacar a ${name} del círculo? Dejará de ver y de compartir ubicación con este círculo.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Expulsar',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('remove_member', { c: circle!.id, member: id });
          if (error) Alert.alert('Error', errorMessage(error));
          reloadCircle();
        },
      },
    ]);
  }

  async function toggleSharingHere(on: boolean) {
    if (demo) return demoNotice('Pausar solo en este círculo');
    const { error } = await supabase.rpc('set_circle_sharing', { c: circle!.id, on_off: on });
    if (error) return Alert.alert('Error', errorMessage(error));
    await invalidatePlacesCache();
    reloadCircle();
  }

  function leave() {
    if (demo) return demoNotice('Salir del círculo');
    Alert.alert('Salir del círculo', `¿Salir de "${circle!.name}"? Dejarás de ver a sus miembros y ellos a ti.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('circle_members').delete().eq('circle_id', circle!.id).eq('user_id', userId!);
          if (error) return Alert.alert('Error', errorMessage(error));
          await invalidatePlacesCache();
          reloadCircles();
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <Text style={styles.h1}>{circle.name}</Text>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          {(
            [
              ['home', 'Lugares', '/lugares'],
              ['notifications', 'Actividad', '/actividad'],
              ['settings', 'Ajustes', '/ajustes'],
            ] as const
          ).map(([ic, label, href]) => (
            <Pressable
              key={href}
              onPress={() => router.navigate(href)}
              style={({ pressed }) => ({
                flex: 1,
                backgroundColor: '#fff',
                borderRadius: 18,
                paddingVertical: 14,
                alignItems: 'center',
                gap: 6,
                opacity: pressed ? 0.7 : 1,
                shadowColor: '#1B2559',
                shadowOpacity: 0.06,
                shadowRadius: 10,
                elevation: 2,
              })}
            >
              <Ionicons name={ic} size={24} color={colors.primary} />
              <Text style={{ fontFamily: font.bold, color: colors.text }}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <Card style={{ marginTop: 18, alignItems: 'center', gap: 10, backgroundColor: colors.primary }}>
          <Text style={{ color: '#E4E0FF', fontFamily: font.semibold }}>Código de invitación</Text>
          <Pressable
            onPress={async () => {
              await Clipboard.setStringAsync(circle.invite_code);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              Alert.alert('Copiado', 'Código copiado al portapapeles.');
            }}
          >
            <Text style={{ color: '#fff', fontSize: 40, fontFamily: font.extrabold, letterSpacing: 8, opacity: expired ? 0.45 : 1, textDecorationLine: expired ? 'line-through' : 'none' }}>{circle.invite_code}</Text>
          </Pressable>
          <Text style={{ color: '#E4E0FF', fontSize: 13, textAlign: 'center' }}>
            Compártelo solo con personas de confianza. Al unirse, verán tu ubicación.
            {expiryText ? `\n${expiryText}` : ''}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
            <Button title="Compartir" variant="secondary" style={{ flex: 1 }} onPress={() => (demo ? demoNotice('Invitar') : Share.share({ message: inviteText }))} />
            {amAdmin ? (
              <Button title="Nuevo código" variant="ghost" style={{ flex: 1, borderWidth: 1, borderColor: '#fff' }} color="#fff" onPress={rotate} />
            ) : null}
          </View>
        </Card>

        <SectionTitle>Miembros ({members.length})</SectionTitle>
        <Card style={{ paddingVertical: 6 }}>
          {members.map((m, i) => (
            <View
              key={m.user_id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 10,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: colors.border,
              }}
            >
              <Avatar name={m.profile.name} color={m.profile.color} photo={m.profile.avatar_url} />
              <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/person/[id]', params: { id: m.user_id } })}>
                <Text style={{ fontSize: 16, fontFamily: font.bold, color: colors.text }}>
                  {m.profile.name}
                  {m.user_id === userId ? ' (tú)' : ''}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>
                  {m.role === 'admin' ? 'Administrador' : 'Miembro'}
                  {!m.profile.sharing ? ' · ubicación en pausa' : m.sharing === false ? ' · en pausa en este círculo' : ''}
                </Text>
              </Pressable>
              {amAdmin && m.user_id !== userId ? (
                <Pressable
                  onPress={() => memberOptions(m.user_id, m.profile.name, m.role === 'admin')}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={`Opciones de ${m.profile.name}`}
                  style={{ padding: 6, borderRadius: 12, backgroundColor: colors.bg }}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
          ))}
        </Card>

        <SectionTitle>Mi ubicación en este círculo</SectionTitle>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: font.bold, color: colors.text, fontSize: 16 }}>Compartir con «{circle.name}»</Text>
            <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>
              {sharingHere
                ? 'Este círculo ve dónde estás. Puedes pausarlo solo aquí y seguir compartiendo con tus otros círculos.'
                : 'En pausa solo aquí: este círculo no ve tu ubicación ni tus llegadas. El SOS les sigue llegando.'}
            </Text>
          </View>
          <Switch value={sharingHere} onValueChange={toggleSharingHere} accessibilityLabel={`Compartir mi ubicación con ${circle.name}`} />
        </Card>

        <SectionTitle>Más</SectionTitle>
        <View style={{ gap: 10 }}>
          <Button
            title="➕ Crear o unirme a otro círculo"
            variant="secondary"
            onPress={() => (demo ? demoNotice('Crear o unirse a otros círculos') : router.push('/onboarding'))}
          />
          <Button title="Salir de este círculo" variant="ghost" color={colors.danger} onPress={leave} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
