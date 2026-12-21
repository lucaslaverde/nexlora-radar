import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, Field, SectionTitle, styles } from '@/components/ui';
import { clearBubble, getBubble, startBubble, type Bubble } from '@/lib/bubble';
import { suspectCrash } from '@/lib/crash';
import {
  callEmergency,
  emergencyNumber,
  emergencyText,
  getContacts,
  saveContacts,
  sendEmergency,
  smsContacts,
  type EmergencyContact,
} from '@/lib/emergency';
import { distanceMeters, formatDistance } from '@/lib/geo';
import { useApp } from '@/lib/store';
import { activeShareLinks, createShareLink, revokeShareLink, SHARE_HOURS, shareUrl, type ShareLink } from '@/lib/shareLinks';
import { errorMessage, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import { currentPosition, reportLocation } from '@/lib/tracking';
import type { ArrivalCheck } from '@/lib/types';

const BUBBLE_RADII = [1000, 5000, 10000, 25000];
const BUBBLE_HOURS = [1, 3, 6, 24];

function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 12,
        backgroundColor: active ? colors.primary : '#fff',
        borderWidth: 1,
        borderColor: active ? colors.primary : colors.border,
      }}
    >
      <Text style={{ color: active ? '#fff' : colors.text, fontFamily: font.bold }}>{label}</Text>
    </Pressable>
  );
}

export default function SafetyScreen() {
  const { session, me, demo } = useApp();
  const userId = session?.user.id;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.h1}>Seguridad</Text>
        <Text style={[styles.p, { marginTop: 6 }]}>Todas las funciones de seguridad premium, gratis para tu familia.</Text>
        {demo ? (
          <Card style={{ marginTop: 14, backgroundColor: colors.warningSoft }}>
            <Text style={{ color: colors.text, fontFamily: font.semibold }}>
              Modo demo: puedes probar el simulacro de accidente. El resto necesita una cuenta real.
            </Text>
          </Card>
        ) : null}
        <EmergencySection userId={userId} name={me?.name ?? 'Yo'} demo={demo} />
        <CrashSection />
        {!demo && userId ? (
          <>
            <BubbleSection userId={userId} />
            <ShareLinkSection />
            <EtaSection userId={userId} />
            <NoShowSection userId={userId} />
          </>
        ) : null}
        <ContactsSection />
      </ScrollView>
    </SafeAreaView>
  );
}

function EmergencySection({ userId, name, demo }: { userId?: string; name: string; demo: boolean }) {
  const [busy, setBusy] = useState(false);
  async function silentSos() {
    if (!userId || demo) return Alert.alert('Modo demo', 'En la app real se avisaría a tu círculo sin hacer ruido.');
    Alert.alert('SOS silencioso', 'Se avisará a todos tus círculos con tu ubicación exacta, sin sonido ni pantalla roja.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Enviar',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const r = await sendEmergency(userId, 'sos', { message: 'SOS silencioso: no le llames si puede ser peligroso; escríbele.' });
          setBusy(false);
          if (!r.ok)
            return Alert.alert(r.queued ? 'Sin conexión' : 'No se pudo enviar', r.error ?? '', [
              { text: 'OK' },
              { text: 'SMS a contactos', onPress: () => smsContacts(emergencyText('sos', name, r.lat, r.lng)) },
            ]);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          Alert.alert('Enviado', 'Tu círculo ya lo sabe.', [
            { text: 'OK' },
            { text: 'SMS a contactos', onPress: () => smsContacts(emergencyText('sos', name, r.lat, r.lng)) },
          ]);
        },
      },
    ]);
  }
  return (
    <>
      <SectionTitle>Emergencias</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={styles.p}>
          El botón rojo SOS del mapa avisa con 5 s de cuenta atrás. El silencioso avisa al momento y sin llamar la atención.
        </Text>
        <Button title="🤫 SOS silencioso" variant="danger" onPress={silentSos} loading={busy} />
        <Button title={`📞 Llamar a emergencias (${emergencyNumber()})`} variant="secondary" onPress={callEmergency} />
      </Card>
    </>
  );
}

function CrashSection() {
  return (
    <>
      <SectionTitle>Detección de accidentes</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={styles.p}>
          Siempre activa al conducir. Si el móvil detecta un frenazo hasta pararse a más de 50 km/h o un golpe fuerte, te pregunta «¿Estás
          bien?». Si no respondes en 60 s, avisa a tu círculo con tu ubicación.
        </Text>
        <Button title="🧪 Hacer un simulacro (no avisa a nadie)" variant="secondary" onPress={() => suspectCrash('simulacro', true)} />
      </Card>
    </>
  );
}

function BubbleSection({ userId }: { userId: string }) {
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [radius, setRadius] = useState(5000);
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => getBubble().then(setBubble), []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const km = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

  return (
    <>
      <SectionTitle>Burbuja</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Text style={styles.p}>
          Comparte solo tu zona aproximada durante un tiempo (por ejemplo, si sales con amigos). Tu círculo ve un círculo, no tu punto
          exacto. Si envías un SOS o hay un accidente, la burbuja se rompe sola.
        </Text>
        {bubble ? (
          <>
            <Text style={{ fontFamily: font.extrabold, color: colors.text, fontSize: 16 }}>
              🫧 Activa: zona de {km(bubble.radius)} hasta las{' '}
              {new Date(bubble.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
            <Button
              title="Terminar burbuja"
              variant="secondary"
              loading={busy}
              onPress={async () => {
                setBusy(true);
                await clearBubble(userId);
                await refresh();
                setBusy(false);
              }}
            />
          </>
        ) : (
          <>
            <Text style={styles.label}>Tamaño de la zona</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {BUBBLE_RADII.map((r) => (
                <Chip key={r} label={km(r)} active={radius === r} onPress={() => setRadius(r)} />
              ))}
            </View>
            <Text style={styles.label}>Durante</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {BUBBLE_HOURS.map((h) => (
                <Chip key={h} label={h === 1 ? '1 hora' : `${h} horas`} active={hours === h} onPress={() => setHours(h)} />
              ))}
            </View>
            <Button
              title="🫧 Activar burbuja"
              loading={busy}
              onPress={async () => {
                setBusy(true);
                try {
                  await startBubble(userId, radius, hours);
                  const pos = await currentPosition();
                  if (pos) await reportLocation(pos, { force: true });
                } catch (e) {
                  Alert.alert('Error', errorMessage(e));
                }
                await refresh();
                setBusy(false);
              }}
            />
          </>
        )}
      </Card>
    </>
  );
}

function ShareLinkSection() {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [hours, setHours] = useState<(typeof SHARE_HOURS)[number]>(1);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    activeShareLinks().then(setLinks).catch(() => setLinks([]));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const until = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  async function create() {
    setBusy(true);
    try {
      const l = await createShareLink(hours);
      refresh();
      await Share.share({
        message: `Puedes ver dónde estoy hasta las ${until(l.expires_at)} con este enlace (no hace falta instalar nada): ${shareUrl(l.token)}`,
      });
    } catch (e) {
      Alert.alert('No se pudo crear el enlace', errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function cut(l: ShareLink) {
    Alert.alert('Cortar enlace', 'Quien lo tenga dejará de ver tu ubicación al momento.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cortar',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeShareLink(l.token);
          } catch (e) {
            Alert.alert('Error', errorMessage(e));
          }
          refresh();
        },
      },
    ]);
  }

  return (
    <>
      <SectionTitle>Compartir con un enlace</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Text style={styles.p}>
          Para alguien que no tiene la app (un taxi, una cita, quien te recoge). Verá solo tu nombre y tu punto en el mapa, hasta que caduque o
          lo cortes. Si pausas tu ubicación, el enlace deja de mostrarla.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {SHARE_HOURS.map((h) => (
            <Chip key={h} label={h === 1 ? '1 hora' : `${h} horas`} active={hours === h} onPress={() => setHours(h)} />
          ))}
        </View>
        <Button title="🔗 Crear y compartir enlace" loading={busy} onPress={create} />
        {links.map((l) => (
          <View key={l.token} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.text, fontFamily: font.semibold }}>
              🔗 Activo hasta las {until(l.expires_at)}
              {l.label ? <Text style={{ color: colors.muted, fontFamily: font.regular }}> · {l.label}</Text> : null}
            </Text>
            <Pressable onPress={() => Share.share({ message: shareUrl(l.token) })} hitSlop={8}>
              <Text style={{ color: colors.primary, fontFamily: font.bold }}>Enviar</Text>
            </Pressable>
            <Pressable onPress={() => cut(l)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cortar enlace">
              <Text style={{ color: colors.danger, fontFamily: font.bold }}>Cortar</Text>
            </Pressable>
          </View>
        ))}
      </Card>
    </>
  );
}

function EtaSection({ userId }: { userId: string }) {
  const { places, circle, locations } = useApp();
  const [busy, setBusy] = useState<string | null>(null);

  async function share(placeId: string) {
    const p = places.find((x) => x.id === placeId);
    if (!p || !circle) return;
    setBusy(placeId);
    try {
      const pos = await currentPosition();
      const me = locations[userId];
      const lat = pos?.coords.latitude ?? me?.lat;
      const lng = pos?.coords.longitude ?? me?.lng;
      if (lat == null || lng == null) throw new Error('No sé dónde estás: activa la ubicación.');
      const d = distanceMeters(lat, lng, p.lat, p.lng);
      const speed = pos?.coords.speed && pos.coords.speed > 3 ? pos.coords.speed : d > 3000 ? 30 / 3.6 : 5 / 3.6; // coche o andando
      const min = Math.max(1, Math.round(d / speed / 60));
      const { error } = await supabase.from('events').insert({
        circle_id: circle.id,
        user_id: userId,
        type: 'eta',
        place_id: p.id,
        place_name: p.name,
        lat,
        lng,
        message: `Llegará en unos ${min} min (está a ${formatDistance(d)}). Te avisaremos cuando llegue.`,
      });
      if (error) throw error;
      Alert.alert('Compartido 🧭', `Tu círculo sabe que vas hacia ${p.name} (unos ${min} min). Al llegar se les avisa solo.`);
    } catch (e) {
      Alert.alert('No se pudo compartir', errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <SectionTitle>Compartir trayecto</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={styles.p}>Avisa a tu círculo de que vas hacia un lugar y cuánto tardarás. Al llegar, se les avisa solo.</Text>
        {places.length === 0 ? (
          <Text style={styles.p}>Primero añade lugares (Círculo → Lugares).</Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {places.map((p) => (
              <Chip key={p.id} label={busy === p.id ? 'Enviando…' : `🧭 ${p.name}`} onPress={() => share(p.id)} />
            ))}
          </View>
        )}
      </Card>
    </>
  );
}

function NoShowSection({ userId }: { userId: string }) {
  const { members, places, circle, profiles } = useApp();
  const [target, setTarget] = useState<string | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [checks, setChecks] = useState<ArrivalCheck[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!circle) return;
    const { data } = await supabase
      .from('arrival_checks')
      .select('*')
      .eq('circle_id', circle.id)
      .order('due_at', { ascending: false })
      .limit(20);
    setChecks((data ?? []) as ArrivalCheck[]);
  }, [circle]);
  useEffect(() => {
    load();
  }, [load]);

  function parseDue(): Date | null {
    const m = time.trim().match(/^(\d{1,2})[:.h]?(\d{2})$/);
    if (!m) return null;
    const d = new Date();
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); // si ya pasó, es mañana
    return d;
  }
  function quick(mins: number) {
    const d = new Date(Date.now() + mins * 60000);
    setTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }

  async function create() {
    const due = parseDue();
    const p = places.find((x) => x.id === placeId);
    if (!target || !p || !due || !circle) return Alert.alert('Falta algo', 'Elige persona, lugar y hora (por ejemplo 08:00).');
    setBusy(true);
    const label = `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
    const { error } = await supabase.from('arrival_checks').insert({
      circle_id: circle.id,
      target_user: target,
      place_id: p.id,
      place_name: p.name,
      due_at: due.toISOString(),
      due_label: label,
      created_by: userId,
    });
    setBusy(false);
    if (error) return Alert.alert('Error', errorMessage(error));
    Alert.alert('Listo ⏰', `Si ${profiles[target]?.name ?? 'esa persona'} no llega a ${p.name} antes de las ${label}, avisaremos a todo el círculo.`);
    setTime('');
    load();
  }

  async function cancel(id: string) {
    await supabase.from('arrival_checks').update({ status: 'cancelled' }).eq('id', id);
    load();
  }

  const statusTxt = { pending: '⏳ Pendiente', arrived: '✅ Llegó', missed: '⚠️ No llegó', cancelled: 'Cancelado' } as const;

  return (
    <>
      <SectionTitle>Avísame si no llega</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Text style={styles.p}>Por ejemplo: «si Pablo no llega al Colegio antes de las 8:00, avísame». Lo vigila el servidor.</Text>
        <Text style={styles.label}>Persona</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {members.map((m) => (
            <Pressable key={m.user_id} onPress={() => setTarget(m.user_id)} style={{ opacity: target && target !== m.user_id ? 0.45 : 1 }}>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Avatar name={m.profile.name} color={m.profile.color} size={42} photo={m.profile.avatar_url} ring={target === m.user_id ? colors.primary : undefined} />
                <Text style={{ fontSize: 12, color: colors.text }}>{m.user_id === userId ? 'Yo' : m.profile.name}</Text>
              </View>
            </Pressable>
          ))}
        </View>
        <Text style={styles.label}>Lugar</Text>
        {places.length === 0 ? (
          <Text style={styles.p}>Primero añade lugares (Círculo → Lugares).</Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {places.map((p) => (
              <Chip key={p.id} label={p.name} active={placeId === p.id} onPress={() => setPlaceId(p.id)} />
            ))}
          </View>
        )}
        <Text style={styles.label}>Antes de las</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Field value={time} onChangeText={setTime} placeholder="08:00" keyboardType="numbers-and-punctuation" style={{ width: 110, textAlign: 'center' }} />
          <Chip label="+30 min" onPress={() => quick(30)} />
          <Chip label="+1 h" onPress={() => quick(60)} />
          <Chip label="+2 h" onPress={() => quick(120)} />
        </View>
        <Button title="⏰ Crear aviso" onPress={create} loading={busy} />
        {checks.length ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            {checks.map((c) => (
              <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, color: colors.text }}>
                  {profiles[c.target_user]?.name ?? '?'} → {c.place_name} antes de las {c.due_label ?? '—'}
                  {'  '}
                  <Text style={{ color: colors.muted }}>{statusTxt[c.status]}</Text>
                </Text>
                {c.status === 'pending' && c.created_by === userId ? (
                  <Pressable onPress={() => cancel(c.id)} hitSlop={8}>
                    <Text style={{ color: colors.danger, fontFamily: font.bold }}>Cancelar</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </Card>
    </>
  );
}

function ContactsSection() {
  const [list, setList] = useState<EmergencyContact[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  useEffect(() => {
    getContacts().then(setList);
  }, []);
  async function add() {
    const n = name.trim();
    const p = phone.replace(/[^\d+]/g, '');
    if (n.length < 2 || p.length < 7) return Alert.alert('Revisa los datos', 'Escribe nombre y teléfono (con prefijo si es de otro país).');
    const next = [...list, { name: n, phone: p }].slice(0, 5);
    await saveContacts(next);
    setList(next);
    setName('');
    setPhone('');
  }
  async function remove(i: number) {
    const next = list.filter((_, j) => j !== i);
    await saveContacts(next);
    setList(next);
  }
  return (
    <>
      <SectionTitle>Contactos de emergencia</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Text style={styles.p}>
          Personas sin la app (abuelos, vecinos…). Tras un SOS o accidente podrás mandarles un SMS con tu ubicación con un toque. Se guardan
          solo en este móvil.
        </Text>
        {list.map((c, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.text, fontFamily: font.semibold }}>
              {c.name} <Text style={{ color: colors.muted, fontFamily: font.regular }}>{c.phone}</Text>
            </Text>
            <Pressable onPress={() => remove(i)} hitSlop={8}>
              <Text style={{ color: colors.danger, fontFamily: font.bold }}>Quitar</Text>
            </Pressable>
          </View>
        ))}
        {list.length < 5 ? (
          <>
            <Field value={name} onChangeText={setName} placeholder="Nombre (ej. Abuela)" />
            <Field value={phone} onChangeText={setPhone} placeholder="Teléfono (ej. +57 300 123 4567)" keyboardType="phone-pad" />
            <Button title="Añadir contacto" variant="secondary" onPress={add} />
          </>
        ) : null}
      </Card>
    </>
  );
}
