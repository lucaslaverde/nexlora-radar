import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Card, styles } from '@/components/ui';
import { useApp } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import type { Message } from '@/lib/types';

/** Chat del círculo, en tiempo real y con aviso push a los demás. */
export default function ChatScreen() {
  const { circle, session, profiles, demo, markChatSeen } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const userId = session?.user.id;
  const list = useRef<FlatList<Message>>(null);

  // Mientras el chat está abierto, todo cuenta como leído.
  useFocusEffect(
    useCallback(() => {
      markChatSeen();
      return () => markChatSeen();
    }, [markChatSeen]),
  );

  const load = useCallback(async () => {
    if (!circle || demo) return;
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
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (p) => {
        const old = p.old as { id?: number };
        setMessages((cur) => cur.filter((x) => x.id !== old.id));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [circle, demo, load]);

  async function send() {
    const body = text.trim();
    if (!body || !circle || !userId || sending) return;
    setSending(true);
    const { data, error } = await supabase.from('messages').insert({ circle_id: circle.id, user_id: userId, body }).select().single();
    setSending(false);
    if (!error && data) {
      setText('');
      setMessages((cur) => (cur.some((x) => x.id === (data as Message).id) ? cur : [data as Message, ...cur]));
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={80}>
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8 }}>
          <Text style={styles.h1}>Chat</Text>
          <Text style={[styles.p, { marginTop: 2 }]}>{circle?.name ?? ''} · solo lo ven los del círculo</Text>
        </View>
        {demo ? (
          <Card style={{ margin: 20, backgroundColor: colors.warningSoft }}>
            <Text style={{ color: colors.text, fontFamily: font.semibold }}>Modo demo: el chat necesita una cuenta real.</Text>
          </Card>
        ) : (
          <FlatList
            ref={list}
            inverted
            data={messages}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10, gap: 8 }}
            ListEmptyComponent={
              <Text style={[styles.p, { textAlign: 'center', padding: 30, transform: [{ scaleY: -1 }] }]}>Escribe el primer mensaje al círculo 👋</Text>
            }
            renderItem={({ item: m }) => {
              const mine = m.user_id === userId;
              const p = profiles[m.user_id];
              return (
                <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 8, alignItems: 'flex-end' }}>
                  {!mine ? <Avatar name={p?.name ?? '?'} color={p?.color ?? colors.muted} size={30} /> : null}
                  <View
                    style={{
                      maxWidth: '78%',
                      backgroundColor: mine ? colors.primary : '#fff',
                      borderRadius: 18,
                      borderBottomRightRadius: mine ? 4 : 18,
                      borderBottomLeftRadius: mine ? 18 : 4,
                      paddingHorizontal: 14,
                      paddingVertical: 9,
                    }}
                  >
                    {!mine ? <Text style={{ fontSize: 12, fontFamily: font.extrabold, color: p?.color ?? colors.muted }}>{p?.name ?? 'Alguien'}</Text> : null}
                    <Text style={{ color: mine ? '#fff' : colors.text, fontSize: 15 }}>{m.body}</Text>
                    <Text style={{ color: mine ? '#DCD6FF' : colors.muted, fontSize: 11, marginTop: 2, alignSelf: 'flex-end' }}>
                      {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
              );
            }}
          />
        )}
        {!demo ? (
          <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: '#fff' }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Escribe un mensaje…"
              placeholderTextColor="#9AA0AE"
              multiline
              maxLength={2000}
              style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, maxHeight: 120, color: colors.text }}
              onSubmitEditing={send}
            />
            <Pressable
              onPress={send}
              disabled={!text.trim() || sending}
              accessibilityLabel="Enviar"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="send" size={18} color="#fff" />
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
