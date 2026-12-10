import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Avatar, styles } from '@/components/ui';
import { pickAndUploadPhoto } from '@/lib/chatPhotos';
import { demoMessages } from '@/lib/demo';
import { useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, shadow } from '@/lib/theme';
import type { Message } from '@/lib/types';

const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

/** Chat del círculo: fotos, reacciones, en tiempo real y con aviso push. */
export default function ChatScreen() {
  const { circle, session, profiles, demo, markChatSeen } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reactFor, setReactFor] = useState<Message | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const userId = session?.user.id;
  const list = useRef<FlatList<Message>>(null);

  useFocusEffect(
    useCallback(() => {
      markChatSeen();
      return () => markChatSeen();
    }, [markChatSeen]),
  );

  const load = useCallback(async () => {
    if (demo) {
      setMessages(demoMessages());
      return;
    }
    if (!circle) return;
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('circle_id', circle.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setMessages((data ?? []) as Message[]);
  }, [circle, demo]);

  useEffect(() => {
    load();
    if (!circle || demo) return;
    const ch = supabase
      .channel(`chat-${circle.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `circle_id=eq.${circle.id}` }, (p) => {
        const m = p.new as Message;
        setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [m, ...cur]));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `circle_id=eq.${circle.id}` }, (p) => {
        const m = p.new as Message;
        setMessages((cur) => cur.map((x) => (x.id === m.id ? m : x)));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (p) => {
        const old = p.old as { id?: number };
        setMessages((cur) => cur.filter((x) => x.id !== old.id));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [circle, demo, load]);

  async function send(image_url?: string) {
    const body = text.trim();
    if ((!body && !image_url) || sending) return;
    if (demo) {
      const m: Message = {
        id: Date.now(),
        circle_id: circle?.id ?? 'demo-circle',
        user_id: userId ?? 'demo-me',
        body: body || null,
        image_url: image_url ?? null,
        reactions: {},
        created_at: new Date().toISOString(),
      };
      setMessages((cur) => [m, ...cur]);
      if (!image_url) setText('');
      return;
    }
    if (!circle || !userId) return;
    setSending(true);
    const { data, error } = await supabase
      .from('messages')
      .insert({ circle_id: circle.id, user_id: userId, body: body || null, image_url: image_url ?? null })
      .select()
      .single();
    setSending(false);
    if (!error && data) {
      if (!image_url) setText('');
      setMessages((cur) => (cur.some((x) => x.id === (data as Message).id) ? cur : [data as Message, ...cur]));
    }
  }

  async function addPhoto() {
    if (demo) {
      send(`https://picsum.photos/seed/nex${Date.now()}/500/500`);
      return;
    }
    if (!userId || uploading) return;
    setUploading(true);
    const r = await pickAndUploadPhoto(userId);
    setUploading(false);
    if (r.ok) send(r.url);
    else if (r.reason === 'denied') Alert.alert('Fotos', 'Permite el acceso a tus fotos para compartir imágenes.');
    else if (r.reason === 'error') Alert.alert('Fotos', r.message ?? 'No se pudo subir la foto.');
  }

  async function react(m: Message, emoji: string) {
    setReactFor(null);
    Haptics.selectionAsync().catch(() => {});
    const mine = m.reactions?.[userId ?? ''] === emoji;
    // Actualización optimista
    setMessages((cur) =>
      cur.map((x) => {
        if (x.id !== m.id) return x;
        const next = { ...(x.reactions ?? {}) };
        if (mine) delete next[userId ?? ''];
        else next[userId ?? ''] = emoji;
        return { ...x, reactions: next };
      }),
    );
    if (demo) return;
    await supabase.rpc('set_reaction', { msg: m.id, emoji: mine ? '' : emoji });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={80}>
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8 }}>
          <Text style={styles.h1}>Chat</Text>
          <Text style={[styles.p, { marginTop: 2 }]}>{circle?.name ?? ''} · solo lo ven los del círculo</Text>
        </View>
        <FlatList
            ref={list}
            inverted
            data={messages}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10, gap: 10 }}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={{ alignItems: 'center', padding: 40, gap: 8, transform: [{ scaleY: -1 }] }}>
                <Text style={{ fontSize: 40 }}>💬</Text>
                <Text style={[styles.p, { textAlign: 'center' }]}>Escribe el primer mensaje a tu círculo.{'\n'}Puedes mandar fotos y reaccionar.</Text>
              </View>
            }
            renderItem={({ item: m }) => {
              const mine = m.user_id === userId;
              const p = profiles[m.user_id];
              const reacts = Object.values(m.reactions ?? {});
              return (
                <View style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
                  <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 8, alignItems: 'flex-end', maxWidth: '84%' }}>
                    {!mine ? <Avatar name={p?.name ?? '?'} color={p?.color ?? colors.muted} size={30} photo={p?.avatar_url} /> : null}
                    <Pressable
                      onLongPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                        setReactFor(m);
                      }}
                      delayLongPress={250}
                      style={{
                        backgroundColor: m.image_url ? 'transparent' : mine ? colors.primary : '#fff',
                        borderRadius: 20,
                        borderBottomRightRadius: mine ? 6 : 20,
                        borderBottomLeftRadius: mine ? 20 : 6,
                        paddingHorizontal: m.image_url ? 0 : 14,
                        paddingVertical: m.image_url ? 0 : 10,
                        overflow: 'hidden',
                        ...(m.image_url ? null : shadow(1)),
                      }}
                    >
                      {!mine && !m.image_url ? (
                        <Text style={{ fontSize: 12, fontFamily: font.extrabold, color: p?.color ?? colors.muted, marginBottom: 1 }}>{p?.name ?? 'Alguien'}</Text>
                      ) : null}
                      {m.image_url ? (
                        <Pressable onPress={() => setPreview(m.image_url)}>
                          <Image source={{ uri: m.image_url }} style={{ width: 220, height: 220, borderRadius: 18, backgroundColor: colors.border }} resizeMode="cover" />
                        </Pressable>
                      ) : null}
                      {m.body ? (
                        <Text style={{ color: mine ? '#fff' : colors.text, fontSize: 15, fontFamily: font.regular, marginTop: m.image_url ? 6 : 0 }}>{m.body}</Text>
                      ) : null}
                      {!m.image_url ? (
                        <Text style={{ color: mine ? '#DCD6FF' : colors.faint, fontSize: 10.5, marginTop: 3, alignSelf: 'flex-end', fontFamily: font.medium }}>
                          {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      ) : null}
                    </Pressable>
                  </View>
                  {reacts.length ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        gap: 2,
                        backgroundColor: '#fff',
                        borderRadius: 999,
                        paddingHorizontal: 7,
                        paddingVertical: 3,
                        marginTop: -6,
                        marginHorizontal: mine ? 2 : 38,
                        ...shadow(1),
                      }}
                    >
                      <Text style={{ fontSize: 13 }}>{reacts.join('')}</Text>
                      {reacts.length > 1 ? <Text style={{ fontSize: 11, color: colors.muted, fontFamily: font.bold, marginLeft: 2 }}>{reacts.length}</Text> : null}
                    </View>
                  ) : null}
                </View>
              );
            }}
          />
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.hairline, backgroundColor: '#fff', alignItems: 'flex-end' }}>
            <Pressable
              onPress={addPhoto}
              disabled={uploading}
              accessibilityLabel="Enviar foto"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}
            >
              {uploading ? <ActivityIndicator color={colors.primary} size="small" /> : <Ionicons name="image" size={20} color={colors.primary} />}
            </Pressable>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Escribe un mensaje…"
              placeholderTextColor={colors.faint}
              multiline
              maxLength={2000}
              style={{ flex: 1, backgroundColor: colors.bg, borderRadius: radius.lg, paddingHorizontal: 16, paddingVertical: 11, fontSize: 15, fontFamily: font.regular, maxHeight: 120, color: colors.text }}
            />
            <Pressable
              onPress={() => send()}
              disabled={!text.trim() || sending}
              accessibilityLabel="Enviar"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="send" size={18} color="#fff" />
            </Pressable>
          </View>
      </KeyboardAvoidingView>

      {/* Barra de reacciones */}
      <Modal visible={!!reactFor} transparent animationType="fade" onRequestClose={() => setReactFor(null)}>
        <Pressable onPress={() => setReactFor(null)} style={{ flex: 1, backgroundColor: 'rgba(15,20,40,0.35)', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderRadius: 999, padding: 8, gap: 4, ...shadow(3) }}>
            {REACTIONS.map((e) => (
              <Pressable key={e} onPress={() => reactFor && react(reactFor, e)} style={({ pressed }) => ({ padding: 8, transform: [{ scale: pressed ? 1.3 : 1 }] })}>
                <Text style={{ fontSize: 30 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* Foto a pantalla completa */}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable onPress={() => setPreview(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' }}>
          {preview ? <Image source={{ uri: preview }} style={{ width: '94%', height: '80%' }} resizeMode="contain" /> : null}
          <Text style={{ color: '#fff', fontFamily: font.semibold, marginTop: 16, opacity: 0.7 }}>Toca para cerrar</Text>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
