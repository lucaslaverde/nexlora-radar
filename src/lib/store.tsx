import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import * as Haptics from 'expo-haptics';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
  DEMO_EMAIL,
  DEMO_USER_ID,
  demoCircle,
  demoEvent,
  demoInitialEvents,
  demoInside,
  demoLocations,
  demoMembers,
  demoPlaces,
  demoProfiles,
} from './demo';
import { clearPushToken, localNotify, registerForPush } from './notifications';
import { flushOutbox } from './outbox';
import { isConfigured, supabase } from './supabase';
import { invalidatePlacesCache, resetLocalState, setSharingLocal, startTracking } from './tracking';
import type { Circle, Loc, Member, Place, Profile, RadarEvent } from './types';

export type MemberView = Member & { profile: Profile };

export type Alert = { id: number; event: RadarEvent; who: string };

type Ctx = {
  ready: boolean;
  circlesLoaded: boolean;
  session: Session | null;
  me: Profile | null;
  circles: Circle[];
  circle: Circle | null;
  setCircleId: (id: string) => void;
  members: MemberView[];
  profiles: Record<string, Profile>;
  locations: Record<string, Loc>;
  places: Place[];
  events: RadarEvent[];
  alert: Alert | null;
  dismissAlert: () => void;
  reloadCircles: () => Promise<void>;
  reloadCircle: () => Promise<void>;
  reloadMe: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Modo demo: datos ficticios en memoria, sin Supabase ni permisos. */
  demo: boolean;
  startDemo: () => void;
  exitDemo: () => void;
  /** Añade un aviso simulado (solo en modo demo). */
  addDemoEvent: (e: Parameters<typeof demoEvent>[0]) => void;
  /** Mensajes del chat sin leer en el círculo activo. */
  unreadChat: number;
  /** Avisos nuevos de otros desde la última vez que se abrió Actividad. */
  newActivity: number;
  markChatSeen: () => void;
  markActivitySeen: () => void;
};

const AppCtx = createContext<Ctx | null>(null);
const ACTIVE_KEY = 'radar.activeCircle';

export function describeEvent(e: RadarEvent, who: string): { icon: string; title: string } {
  switch (e.type) {
    case 'sos':
      return { icon: '🚨', title: `${who} ha enviado un SOS` };
    case 'arrive':
      return { icon: '📍', title: `${who} llegó a ${e.place_name ?? 'un lugar'}` };
    case 'leave':
      return { icon: '🚶', title: `${who} salió de ${e.place_name ?? 'un lugar'}` };
    case 'checkin':
      return { icon: '✅', title: `${who} ${who === 'Tú' ? 'estás' : 'está'} bien` };
    case 'low_battery':
      return { icon: '🔋', title: `${who} tiene poca batería` };
    case 'joined':
      return { icon: '👋', title: `${who} se unió al círculo` };
    case 'crash':
      return { icon: '💥', title: `Posible accidente de ${who}` };
    case 'no_show':
      return { icon: '⏰', title: `${who} no llegó a ${e.place_name ?? 'su destino'} a tiempo` };
    case 'on_time':
      return { icon: '✅', title: `${who} llegó a tiempo a ${e.place_name ?? 'su destino'}` };
    case 'speeding':
      return { icon: '🚗', title: `${who} fue a mucha velocidad` };
    case 'eta':
      return { icon: '🧭', title: `${who} va hacia ${e.place_name ?? 'un lugar'}` };
    case 'bubble':
      return { icon: '🫧', title: `${who} activó una burbuja` };
    case 'trip':
      return { icon: '🚙', title: `${who} terminó un trayecto` };
    case 'nudge':
      return { icon: '👋', title: e.message ?? `${who} preguntó si alguien está bien` };
  }
  return { icon: '🔔', title: `Aviso de ${who}` };
}

/** Avisos críticos: se quedan en pantalla y suenan como emergencia. */
export const isCritical = (t: RadarEvent['type']) => t === 'sos' || t === 'crash' || t === 'no_show';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [circlesLoaded, setCirclesLoaded] = useState(false);
  const [circleId, setCircleIdState] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberView[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [locations, setLocations] = useState<Record<string, Loc>>({});
  const [places, setPlaces] = useState<Place[]>([]);
  const [events, setEvents] = useState<RadarEvent[]>([]);
  const [alert, setAlert] = useState<Alert | null>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activitySeenAt, setActivitySeenAt] = useState(Date.now());

  // ---------- Modo demo ----------
  const [demo, setDemo] = useState(
    () => Platform.OS === 'web' && typeof window !== 'undefined' && /[?&]demo(=|&|$)/.test(window.location.search),
  );
  const [demoLocs, setDemoLocs] = useState<Record<string, Loc>>({});
  const [demoEvents, setDemoEvents] = useState<RadarEvent[]>([]);
  const demoInsideRef = useRef<Record<string, string | null>>({});

  useEffect(() => {
    if (!demo) return;
    const first = demoLocations();
    demoInsideRef.current = demoInside(first);
    setDemoLocs(first);
    setDemoEvents(demoInitialEvents());
    const t = setInterval(() => {
      const locs = demoLocations();
      setDemoLocs(locs);
      // Avisos de llegada y salida generados por el propio movimiento simulado.
      const inside = demoInside(locs);
      const before = demoInsideRef.current;
      demoInsideRef.current = inside;
      for (const id of Object.keys(inside)) {
        if (inside[id] === before[id]) continue;
        const left = before[id] ? demoPlaces.find((p) => p.id === before[id]) : null;
        const arrived = inside[id] ? demoPlaces.find((p) => p.id === inside[id]) : null;
        const l = locs[id];
        const evs = [
          left ? demoEvent({ user_id: id, type: 'leave', place_id: left.id, place_name: left.name, lat: l.lat, lng: l.lng }) : null,
          arrived ? demoEvent({ user_id: id, type: 'arrive', place_id: arrived.id, place_name: arrived.name, lat: l.lat, lng: l.lng }) : null,
        ].filter((e): e is RadarEvent => !!e);
        if (!evs.length) continue;
        setDemoEvents((cur) => [...evs.reverse(), ...cur].slice(0, 100));
        if (id !== DEMO_USER_ID) {
          const e = evs[0];
          setAlert({ id: e.id, event: e, who: demoProfiles[id]?.name ?? 'Alguien' });
        }
      }
    }, 2000);
    return () => clearInterval(t);
  }, [demo]);

  const startDemo = useCallback(() => {
    setAlert(null);
    setDemo(true);
  }, []);
  const exitDemo = useCallback(() => {
    setAlert(null);
    setDemo(false);
    setDemoLocs({});
    setDemoEvents([]);
  }, []);
  const addDemoEvent = useCallback((input: Parameters<typeof demoEvent>[0]) => {
    const e = demoEvent(input);
    setDemoEvents((cur) => [e, ...cur].slice(0, 100));
  }, []);

  const userId = session?.user.id ?? null;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const memberIdsRef = useRef<Set<string>>(new Set());
  const pausedHereRef = useRef<Set<string>>(new Set());

  // ---------- Sesión ----------
  useEffect(() => {
    if (!isConfigured) {
      setReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      // Con una sesión real (?demo en la URL incluido) se muestran los datos reales.
      if (data.session) setDemo(false);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const reloadMe = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (data) {
      setMe(data as Profile);
      await setSharingLocal((data as Profile).sharing);
    }
  }, [userId]);

  const reloadCircles = useCallback(async () => {
    if (!userId) return;
    const { data: mem } = await supabase.from('circle_members').select('circle_id').eq('user_id', userId);
    const ids = (mem ?? []).map((m: { circle_id: string }) => m.circle_id);
    let list: Circle[] = [];
    if (ids.length) {
      const { data } = await supabase.from('circles').select('*').in('id', ids).order('created_at');
      list = (data ?? []) as Circle[];
    }
    setCircles(list);
    setCirclesLoaded(true);
    await invalidatePlacesCache();
    const saved = await AsyncStorage.getItem(ACTIVE_KEY);
    setCircleIdState((cur) => {
      const want = cur ?? saved;
      if (want && list.some((c) => c.id === want)) return want;
      return list[0]?.id ?? null;
    });
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setMe(null);
      setCircles([]);
      setCirclesLoaded(false);
      setCircleIdState(null);
      return;
    }
    reloadMe();
    reloadCircles();
    startTracking().catch(() => {});
    registerForPush(userId).catch(() => {});
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        startTracking().catch(() => {});
        flushOutbox().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [userId, reloadMe, reloadCircles]);

  const setCircleId = useCallback((id: string) => {
    setCircleIdState(id);
    AsyncStorage.setItem(ACTIVE_KEY, id).catch(() => {});
  }, []);

  // ---------- Datos del círculo activo ----------
  const reloadCircle = useCallback(async () => {
    if (!circleId) {
      setMembers([]);
      setPlaces([]);
      setEvents([]);
      setLocations({});
      return;
    }
    const [{ data: mem }, { data: pl }, { data: ev }] = await Promise.all([
      supabase.from('circle_members').select('*').eq('circle_id', circleId),
      supabase.from('places').select('*').eq('circle_id', circleId).order('created_at'),
      supabase.from('events').select('*').eq('circle_id', circleId).order('created_at', { ascending: false }).limit(80),
    ]);
    const memList = (mem ?? []) as Member[];
    const ids = memList.map((m) => m.user_id);
    memberIdsRef.current = new Set(ids);
    // Quien pausó su ubicación solo para ESTE círculo no sale en este mapa
    // (aunque la base de datos me la deje ver por otro círculo en común).
    pausedHereRef.current = new Set(memList.filter((m) => m.sharing === false && m.user_id !== userId).map((m) => m.user_id));
    const [{ data: prof }, { data: locs }] = ids.length
      ? await Promise.all([
          supabase.from('profiles').select('*').in('id', ids),
          supabase.from('locations').select('*').in('user_id', ids),
        ])
      : [{ data: [] }, { data: [] }];
    const pmap: Record<string, Profile> = {};
    for (const p of (prof ?? []) as Profile[]) pmap[p.id] = p;
    const lmap: Record<string, Loc> = {};
    for (const l of (locs ?? []) as Loc[]) if (!pausedHereRef.current.has(l.user_id)) lmap[l.user_id] = l;
    setProfiles(pmap);
    setMembers(
      memList
        .filter((m) => pmap[m.user_id])
        .map((m) => ({ ...m, profile: pmap[m.user_id] }))
        .sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : a.profile.name.localeCompare(b.profile.name))),
    );
    setLocations(lmap);
    setPlaces((pl ?? []) as Place[]);
    setEvents((ev ?? []) as RadarEvent[]);
  }, [circleId, userId]);

  useEffect(() => {
    reloadCircle();
  }, [reloadCircle]);

  // Al volver a la app, el tiempo real pudo perderse cosas (móvil dormido, sin red): recargar.
  useEffect(() => {
    if (!circleId) return;
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && last !== 'active') reloadCircle().catch(() => {});
      last = s;
    });
    return () => sub.remove();
  }, [circleId, reloadCircle]);

  // Avisos críticos (SOS, accidente, no llegó) de TODOS mis círculos, no solo del que estoy viendo.
  useEffect(() => {
    if (!userId || circles.length < 2) return;
    const others = circles.filter((c) => c.id !== circleId);
    const ch = supabase.channel(`critical-${userId}`);
    for (const c of others) {
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `circle_id=eq.${c.id}` }, (payload) => {
        const e = payload.new as RadarEvent;
        if (e.user_id === userId || !isCritical(e.type)) return;
        supabase
          .from('profiles')
          .select('name')
          .eq('id', e.user_id)
          .maybeSingle()
          .then(({ data }) => {
            const who = `${(data as { name?: string } | null)?.name ?? 'Alguien'} (${c.name})`;
            setAlert({ id: e.id, event: e, who });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            if (AppState.currentState !== 'active') {
              const d = describeEvent(e, who);
              localNotify(`${d.icon} ${d.title}`, e.message ?? 'Abre Nexlora Radar', true);
            }
          });
      });
    }
    ch.subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [userId, circles, circleId]);

  // ---------- Novedades (chat sin leer y actividad nueva) ----------
  const chatKey = `radar.chatSeen.${circleId}`;
  const actKey = `radar.activitySeen.${circleId}`;
  useEffect(() => {
    if (!circleId || !userId) {
      setUnreadChat(0);
      return;
    }
    (async () => {
      const seenChat = Number(await AsyncStorage.getItem(chatKey)) || Date.now() - 24 * 3600 * 1000;
      const seenAct = Number(await AsyncStorage.getItem(actKey)) || Date.now();
      setActivitySeenAt(seenAct);
      const { count } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('circle_id', circleId)
        .neq('user_id', userId)
        .gt('created_at', new Date(seenChat).toISOString());
      setUnreadChat(count ?? 0);
    })().catch(() => {});
  }, [circleId, userId, chatKey, actKey]);

  const markChatSeen = useCallback(() => {
    setUnreadChat(0);
    AsyncStorage.setItem(chatKey, String(Date.now())).catch(() => {});
  }, [chatKey]);
  const markActivitySeen = useCallback(() => {
    const t = Date.now();
    setActivitySeenAt(t);
    AsyncStorage.setItem(actKey, String(t)).catch(() => {});
  }, [actKey]);
  const newActivity = useMemo(
    () => events.filter((e) => e.user_id !== userId && new Date(e.created_at).getTime() > activitySeenAt).length,
    [events, userId, activitySeenAt],
  );

  // ---------- Tiempo real ----------
  useEffect(() => {
    if (!circleId || !userId) return;
    const ch = supabase
      .channel(`circle-${circleId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'locations' }, (payload) => {
        const row = (payload.new ?? payload.old) as Loc;
        if (!row?.user_id || !memberIdsRef.current.has(row.user_id) || pausedHereRef.current.has(row.user_id)) return;
        setLocations((cur) => {
          if (payload.eventType === 'DELETE') {
            const { [row.user_id]: _gone, ...rest } = cur;
            return rest;
          }
          return { ...cur, [row.user_id]: payload.new as Loc };
        });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (payload) => {
        const p = payload.new as Profile;
        if (!memberIdsRef.current.has(p.id)) return;
        setProfiles((cur) => ({ ...cur, [p.id]: p }));
        setMembers((cur) => cur.map((m) => (m.user_id === p.id ? { ...m, profile: p } : m)));
        if (p.id === userId) setMe(p);
        if (!p.sharing && p.id !== userId) {
          setLocations((cur) => {
            const { [p.id]: _gone, ...rest } = cur;
            return rest;
          });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'places', filter: `circle_id=eq.${circleId}` }, () => {
        invalidatePlacesCache();
        supabase
          .from('places')
          .select('*')
          .eq('circle_id', circleId)
          .order('created_at')
          .then(({ data }) => setPlaces((data ?? []) as Place[]));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'circle_members', filter: `circle_id=eq.${circleId}` }, () => {
        reloadCircle();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `circle_id=eq.${circleId}` }, (payload) => {
        if ((payload.new as { user_id?: string }).user_id !== userId) setUnreadChat((n) => n + 1);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `circle_id=eq.${circleId}` }, (payload) => {
        const e = payload.new as RadarEvent;
        setEvents((cur) => [e, ...cur.filter((x) => x.id !== e.id)].slice(0, 100));
        if (e.user_id === userId) return;
        const who = profilesRef.current[e.user_id]?.name ?? 'Alguien';
        setAlert({ id: e.id, event: e, who });
        if (isCritical(e.type)) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        // Si la app está en segundo plano, el push del servidor ya avisa.
        if (AppState.currentState !== 'active') {
          const d = describeEvent(e, who);
          localNotify(`${d.icon} ${d.title}`, e.message ?? 'Abre Nexlora Radar', isCritical(e.type));
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [circleId, userId, reloadCircle]);

  const signOut = useCallback(async () => {
    if (userId) await clearPushToken(userId);
    await resetLocalState();
    await AsyncStorage.removeItem(ACTIVE_KEY);
    await supabase.auth.signOut();
  }, [userId]);

  const demoSession = useMemo(
    () => ({ user: { id: DEMO_USER_ID, email: DEMO_EMAIL } }) as unknown as Session,
    [],
  );
  const noop = useCallback(async () => {}, []);

  const value = useMemo<Ctx>(() => {
    if (demo) {
      return {
        ready: true,
        circlesLoaded: true,
        session: demoSession,
        me: demoProfiles[DEMO_USER_ID],
        circles: [demoCircle],
        circle: demoCircle,
        setCircleId: () => {},
        members: demoMembers,
        profiles: demoProfiles,
        locations: demoLocs,
        places: demoPlaces,
        events: demoEvents,
        alert,
        dismissAlert: () => setAlert(null),
        reloadCircles: noop,
        reloadCircle: noop,
        reloadMe: noop,
        signOut: async () => exitDemo(),
        demo,
        startDemo,
        exitDemo,
        addDemoEvent,
        unreadChat: 0,
        newActivity: 0,
        markChatSeen: () => {},
        markActivitySeen: () => {},
      };
    }
    return {
      ready,
      circlesLoaded,
      session,
      me,
      circles,
      circle: circles.find((c) => c.id === circleId) ?? null,
      setCircleId,
      members,
      profiles,
      locations,
      places,
      events,
      alert,
      dismissAlert: () => setAlert(null),
      reloadCircles,
      reloadCircle,
      reloadMe,
      signOut,
      demo,
      startDemo,
      exitDemo,
      addDemoEvent,
      unreadChat,
      newActivity,
      markChatSeen,
      markActivitySeen,
    };
  }, [
    ready, circlesLoaded, session, me, circles, circleId, setCircleId, members, profiles, locations, places, events, alert,
    reloadCircles, reloadCircle, reloadMe, signOut, demo, demoSession, demoLocs, demoEvents, noop, startDemo, exitDemo, addDemoEvent,
    unreadChat, newActivity, markChatSeen, markActivitySeen,
  ]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp fuera de AppProvider');
  return ctx;
}
