import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import * as Haptics from 'expo-haptics';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { localNotify, registerForPush } from './notifications';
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
      return { icon: '✅', title: `${who} está bien` };
    case 'low_battery':
      return { icon: '🔋', title: `${who} tiene poca batería` };
    case 'joined':
      return { icon: '👋', title: `${who} se unió al círculo` };
  }
}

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

  const userId = session?.user.id ?? null;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const memberIdsRef = useRef<Set<string>>(new Set());

  // ---------- Sesión ----------
  useEffect(() => {
    if (!isConfigured) {
      setReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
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
      if (s === 'active') startTracking().catch(() => {});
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
    const [{ data: prof }, { data: locs }] = ids.length
      ? await Promise.all([
          supabase.from('profiles').select('*').in('id', ids),
          supabase.from('locations').select('*').in('user_id', ids),
        ])
      : [{ data: [] }, { data: [] }];
    const pmap: Record<string, Profile> = {};
    for (const p of (prof ?? []) as Profile[]) pmap[p.id] = p;
    const lmap: Record<string, Loc> = {};
    for (const l of (locs ?? []) as Loc[]) lmap[l.user_id] = l;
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

  // ---------- Tiempo real ----------
  useEffect(() => {
    if (!circleId || !userId) return;
    const ch = supabase
      .channel(`circle-${circleId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'locations' }, (payload) => {
        const row = (payload.new ?? payload.old) as Loc;
        if (!row?.user_id || !memberIdsRef.current.has(row.user_id)) return;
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
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `circle_id=eq.${circleId}` }, (payload) => {
        const e = payload.new as RadarEvent;
        setEvents((cur) => [e, ...cur.filter((x) => x.id !== e.id)].slice(0, 100));
        if (e.user_id === userId) return;
        const who = profilesRef.current[e.user_id]?.name ?? 'Alguien';
        setAlert({ id: e.id, event: e, who });
        if (e.type === 'sos') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        // Si la app está en segundo plano, el push del servidor ya avisa.
        if (AppState.currentState !== 'active') {
          const d = describeEvent(e, who);
          localNotify(`${d.icon} ${d.title}`, e.message ?? 'Abre Nexlora Radar', e.type === 'sos');
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [circleId, userId, reloadCircle]);

  const signOut = useCallback(async () => {
    if (userId) await supabase.from('profiles').update({ push_token: null }).eq('id', userId);
    await resetLocalState();
    await AsyncStorage.removeItem(ACTIVE_KEY);
    await supabase.auth.signOut();
  }, [userId]);

  const value = useMemo<Ctx>(
    () => ({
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
    }),
    [ready, circlesLoaded, session, me, circles, circleId, setCircleId, members, profiles, locations, places, events, alert, reloadCircles, reloadCircle, reloadMe, signOut],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp fuera de AppProvider');
  return ctx;
}
