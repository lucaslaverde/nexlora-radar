import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, Field, SectionTitle, styles } from '@/components/ui';
import { distanceMeters } from '@/lib/geo';
import { demoNotice } from '@/lib/demo';
import { addReminder, getReminders, removeReminder, type Reminder } from '@/lib/reminders';
import { useApp } from '@/lib/store';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import { currentPosition, invalidatePlacesCache } from '@/lib/tracking';

const RADII = [100, 200, 500, 1000];
const SUGGESTIONS = ['🏠 Casa', '🏫 Colegio', '💼 Trabajo', '🏋️ Gimnasio', '👵 Casa de los abuelos'];

export default function Places() {
  const { places, members, locations, circle, reloadCircle, demo } = useApp();
  const [adding, setAdding] = useState(false);

  async function remove(id: string, name: string) {
    if (demo) return demoNotice('Borrar lugares');
    Alert.alert('Borrar lugar', `¿Borrar "${name}"? Ya no habrá avisos de llegada y salida.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('places').delete().eq('id', id);
          if (error) Alert.alert('Error', errorMessage(error));
          await invalidatePlacesCache();
          reloadCircle();
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.screen} edges={[]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <Text style={styles.h1}>Lugares</Text>
        <Text style={[styles.p, { marginTop: 6 }]}>
          Recibe un aviso cuando alguien de "{circle?.name}" llega o sale de estos lugares.
        </Text>

        <Button title="➕ Añadir lugar" onPress={() => (demo ? demoNotice('Añadir lugares') : setAdding(true))} style={{ marginTop: 18 }} />

        {places.length === 0 ? (
          <Card style={{ marginTop: 18, alignItems: 'center', gap: 8, paddingVertical: 30 }}>
            <Text style={{ fontSize: 40 }}>🏠</Text>
            <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>Aún no hay lugares</Text>
            <Text style={[styles.p, { textAlign: 'center' }]}>Empieza por "Casa": estando allí, pulsa Añadir lugar.</Text>
          </Card>
        ) : (
          <View style={{ gap: 12, marginTop: 18 }}>
            {places.map((p) => {
              const inside = members.filter((m) => {
                const l = locations[m.user_id];
                return l && m.profile.sharing && distanceMeters(l.lat, l.lng, p.lat, p.lng) <= p.radius_m;
              });
              return (
                <Card key={p.id}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="location" size={22} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 17, fontFamily: font.bold, color: colors.text }}>{p.name}</Text>
                      <Text style={{ color: colors.muted, fontSize: 13 }}>Radio de {p.radius_m} m</Text>
                    </View>
                    <Pressable onPress={() => remove(p.id, p.name)} hitSlop={10}>
                      <Ionicons name="trash-outline" size={20} color={colors.danger} />
                    </Pressable>
                  </View>
                  {inside.length ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
                      {inside.map((m) => (
                        <Avatar key={m.user_id} name={m.profile.name} color={m.profile.color} size={28} photo={m.profile.avatar_url} />
                      ))}
                      <Text style={{ color: colors.success, fontFamily: font.semibold, marginLeft: 4 }}>
                        {inside.length === 1 ? 'está aquí' : 'están aquí'}
                      </Text>
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        )}

        {!demo && places.length > 0 ? <Reminders places={places} /> : null}
      </ScrollView>
      <AddPlace open={adding} onClose={() => setAdding(false)} />
    </SafeAreaView>
  );
}

function AddPlace({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { circle, session, reloadCircle } = useApp();
  const [name, setName] = useState('');
  const [radius, setRadius] = useState(200);
  const [address, setAddress] = useState('');
  const [mode, setMode] = useState<'here' | 'address'>('here');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setName('');
    setAddress('');
    setRadius(200);
    setMode('here');
    setError(null);
  }

  async function save() {
    if (!circle || !session) return;
    const n = name.trim();
    if (n.length < 2) return setError('Ponle un nombre al lugar.');
    setBusy(true);
    setError(null);
    try {
      let lat: number;
      let lng: number;
      if (mode === 'here') {
        const pos = await currentPosition();
        if (!pos) throw new Error('No se pudo obtener tu ubicación. Activa el GPS e inténtalo de nuevo.');
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } else {
        const results = await Location.geocodeAsync(address.trim());
        if (!results.length) throw new Error('No encontramos esa dirección. Prueba con calle, número y ciudad.');
        lat = results[0].latitude;
        lng = results[0].longitude;
      }
      const { error } = await supabase
        .from('places')
        .insert({ circle_id: circle.id, name: n, lat, lng, radius_m: radius, created_by: session.user.id });
      if (error) throw error;
      await invalidatePlacesCache();
      await reloadCircle();
      reset();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView contentContainerStyle={{ padding: 22, gap: 16, paddingTop: 28 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.h1}>Nuevo lugar</Text>
          <Field label="Nombre" value={name} onChangeText={setName} placeholder="Casa" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} onPress={() => setName(s.split(' ').slice(1).join(' '))} style={chip(false)}>
                <Text style={{ color: colors.text, fontFamily: font.semibold }}>{s}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>¿Dónde está?</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => setMode('here')} style={[chip(mode === 'here'), { flex: 1, alignItems: 'center' }]}>
              <Text style={{ color: mode === 'here' ? '#fff' : colors.text, fontFamily: font.bold }}>📍 Donde estoy ahora</Text>
            </Pressable>
            <Pressable onPress={() => setMode('address')} style={[chip(mode === 'address'), { flex: 1, alignItems: 'center' }]}>
              <Text style={{ color: mode === 'address' ? '#fff' : colors.text, fontFamily: font.bold }}>🔎 Una dirección</Text>
            </Pressable>
          </View>
          {mode === 'address' ? (
            <Field value={address} onChangeText={setAddress} placeholder="Calle Mayor 1, Madrid" />
          ) : null}

          <Text style={styles.label}>Tamaño de la zona</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {RADII.map((r) => (
              <Pressable key={r} onPress={() => setRadius(r)} style={[chip(radius === r), { flex: 1, alignItems: 'center' }]}>
                <Text style={{ color: radius === r ? '#fff' : colors.text, fontFamily: font.bold }}>{r >= 1000 ? `${r / 1000} km` : `${r} m`}</Text>
              </Pressable>
            ))}
          </View>

          {error ? <Text style={{ color: colors.danger, fontFamily: font.semibold }}>{error}</Text> : null}
          <Button title="Guardar lugar" onPress={save} loading={busy} />
          <Button
            title="Cancelar"
            variant="ghost"
            onPress={() => {
              reset();
              onClose();
            }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function chip(active: boolean) {
  return {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: active ? colors.primary : '#fff',
    borderWidth: 1,
    borderColor: active ? colors.primary : colors.border,
  } as const;
}

// ---------------------------------------------------------------------------
// Recordatorios de lugar ("cuando llegue/salga de X, recuérdame…").
// ---------------------------------------------------------------------------
function Reminders({ places }: { places: import('@/lib/types').Place[] }) {
  const [list, setList] = useState<Reminder[]>([]);
  const [placeId, setPlaceId] = useState<string | null>(places[0]?.id ?? null);
  const [trigger, setTrigger] = useState<'arrive' | 'leave'>('arrive');
  const [text, setText] = useState('');

  useEffect(() => {
    getReminders().then(setList);
  }, []);

  async function add() {
    const p = places.find((x) => x.id === placeId);
    if (!p || text.trim().length < 2) return Alert.alert('Falta algo', 'Elige un lugar y escribe el recordatorio.');
    setList(await addReminder({ placeId: p.id, placeName: p.name, trigger, text: text.trim(), once: false }));
    setText('');
  }

  return (
    <View style={{ marginTop: 10 }}>
      <SectionTitle>Recordatorios de lugar</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Text style={styles.p}>
          Que el móvil te avise cuando llegues o salgas de un sitio. Por ejemplo: «cuando salga del trabajo, comprar pan». Solo en este
          teléfono.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {places.map((p) => (
            <Pressable key={p.id} onPress={() => setPlaceId(p.id)} style={chip(placeId === p.id)}>
              <Text style={{ color: placeId === p.id ? '#fff' : colors.text, fontFamily: font.bold, fontSize: 13 }}>{p.name}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable onPress={() => setTrigger('arrive')} style={[chip(trigger === 'arrive'), { flex: 1, alignItems: 'center' }]}>
            <Text style={{ color: trigger === 'arrive' ? '#fff' : colors.text, fontFamily: font.bold }}>Al llegar</Text>
          </Pressable>
          <Pressable onPress={() => setTrigger('leave')} style={[chip(trigger === 'leave'), { flex: 1, alignItems: 'center' }]}>
            <Text style={{ color: trigger === 'leave' ? '#fff' : colors.text, fontFamily: font.bold }}>Al salir</Text>
          </Pressable>
        </View>
        <Field value={text} onChangeText={setText} placeholder="Ej. Comprar pan" />
        <Button title="➕ Crear recordatorio" small onPress={add} />
        {list.map((r) => (
          <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
            <Ionicons name={r.trigger === 'arrive' ? 'enter-outline' : 'exit-outline'} size={18} color={colors.primary} />
            <Text style={{ flex: 1, color: colors.text, fontFamily: font.medium }} numberOfLines={2}>
              {r.trigger === 'arrive' ? 'Al llegar a' : 'Al salir de'} {r.placeName}: {r.text}
            </Text>
            <Pressable onPress={async () => setList(await removeReminder(r.id))} hitSlop={8}>
              <Ionicons name="close-circle" size={20} color={colors.faint} />
            </Pressable>
          </View>
        ))}
      </Card>
    </View>
  );
}
