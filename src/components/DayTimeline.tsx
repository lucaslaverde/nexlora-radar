// Recorrido del día, estilo Life360: mapa con la ruta y las paradas numeradas,
// reproducción (▶) con la persona moviéndose por el día, y línea de tiempo
// con cada parada y cada trayecto. Al tocar una fila, el mapa salta a ese momento.
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { RadarMap, type MapPerson, type RadarMapHandle } from '@/components/RadarMap';
import { formatDistance, initials } from '@/lib/geo';
import { placeAt } from '@/lib/status';
import { buildTimeline, clock, duration, positionAtTime, toTPoints, type Segment } from '@/lib/timeline';
import type { Place } from '@/lib/types';
import { useAddresses } from '@/lib/useAddresses';
import { colors, font, shadow } from '@/lib/theme';

type Props = {
  rows: { lat: number; lng: number; recorded_at: string }[];
  person: { id: string; name: string; color: string; photo?: string | null };
  places: Place[];
  isToday: boolean;
  dayKey: string;
};

const FIT = { top: 60, bottom: 50 };
const PLAY_MS = 14_000; // el día entero se reproduce en ~14 s

export function DayTimeline({ rows, person, places, isToday, dayKey }: Props) {
  const map = useRef<RadarMapHandle>(null);
  const pts = useMemo(() => toTPoints(rows), [rows]);
  const segs = useMemo(() => buildTimeline(pts), [pts]);
  const t0 = pts[0]?.t ?? 0;
  const t1 = pts[pts.length - 1]?.t ?? 0;
  const [time, setTime] = useState<number | null>(null); // null = sin reproducir (se ve el día entero)
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<number | null>(null);

  // Al cambiar de día, se para la reproducción.
  useEffect(() => {
    setTime(null);
    setPlaying(false);
    setSel(null);
  }, [dayKey, person.id]);

  useEffect(() => {
    if (!playing) return;
    const step = ((t1 - t0) / PLAY_MS) * 50;
    const iv = setInterval(() => {
      setTime((cur) => {
        const next = (cur ?? t0) + step;
        if (next >= t1) {
          setPlaying(false);
          return t1;
        }
        return next;
      });
    }, 50);
    return () => clearInterval(iv);
  }, [playing, t0, t1]);

  // Nombre de cada parada: lugar guardado («Casa») o la dirección real.
  const stayPlace = useMemo(
    () =>
      segs.map((s) =>
        s.kind === 'stay'
          ? placeAt({ lat: s.lat, lng: s.lng, user_id: person.id, accuracy: null, speed: null, battery: null, is_charging: null, updated_at: '' }, places)
          : null,
      ),
    [segs, places, person.id],
  );
  const addrTargets = useMemo(
    () => segs.flatMap((s, i) => (s.kind === 'stay' && !stayPlace[i] ? [{ id: `s${i}`, lat: s.lat, lng: s.lng }] : [])),
    [segs, stayPlace],
  );
  const addr = useAddresses(addrTargets);

  const stops = useMemo(() => {
    let n = 0;
    return segs.flatMap((s, i) =>
      s.kind === 'stay' ? [{ lat: s.lat, lng: s.lng, n: ++n, home: /casa/i.test(stayPlace[i]?.name ?? ''), saved: !!stayPlace[i] }] : [],
    );
  }, [segs, stayPlace]);

  const now = time != null ? positionAtTime(pts, time) : null;
  const route = useMemo(
    () =>
      pts.length
        ? {
            points: pts.map((p) => [p.lat, p.lng] as [number, number]),
            color: person.color,
            key: `${person.id}-${dayKey}-${pts.length}`,
            stops,
            cut: now ? now.idx : undefined,
          }
        : null,
    [pts, person.color, person.id, dayKey, stops, now?.idx],
  );
  const people = useMemo<MapPerson[]>(
    () =>
      now
        ? [
            {
              id: 'play',
              name: person.name,
              initials: initials(person.name),
              color: person.color,
              photo: person.photo ?? null,
              lat: now.lat,
              lng: now.lng,
              accuracy: null,
              me: false,
              stale: false,
              sos: false,
              driving: segAt(segs, time!)?.kind === 'drive',
              selected: true,
            },
          ]
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now?.lat, now?.lng, person, time != null],
  );

  if (!pts.length) {
    return (
      <View style={{ height: 200, borderRadius: 20, backgroundColor: '#F3F2FA', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <Ionicons name="footsteps-outline" size={30} color={colors.muted} />
        <Text style={{ color: colors.muted, fontFamily: font.semibold, marginTop: 8 }}>Sin recorrido ese día</Text>
      </View>
    );
  }

  const km = segs.reduce((a, s) => a + (s.kind !== 'stay' ? s.km : 0), 0);
  const nStops = segs.filter((s) => s.kind === 'stay').length;
  const nDrives = segs.filter((s) => s.kind === 'drive').length;
  const cur = time != null ? segAt(segs, time) : null;
  const curIdx = cur ? segs.indexOf(cur) : -1;

  function seek(i: number) {
    const s = segs[i];
    setPlaying(false);
    setSel(i);
    setTime(s.start);
    if (s.kind === 'stay') map.current?.focus(s.lat, s.lng, 16);
    else {
      const mid = pts[Math.round((s.i0 + s.i1) / 2)];
      map.current?.focus(mid.lat, mid.lng, 14.5);
    }
  }

  function togglePlay() {
    if (playing) return setPlaying(false);
    if (time == null || time >= t1) setTime(t0);
    map.current?.fitAll();
    setPlaying(true);
  }

  return (
    <View>
      {/* Resumen del día */}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        <Stat icon="navigate" value={formatDistance(km * 1000)} label="recorridos" />
        <Stat icon="location" value={String(nStops)} label={nStops === 1 ? 'parada' : 'paradas'} />
        <Stat icon="car" value={String(nDrives)} label={nDrives === 1 ? 'trayecto' : 'trayectos'} />
      </View>

      {/* Mapa + reproducción */}
      <View style={{ height: 300, borderRadius: 20, overflow: 'hidden', backgroundColor: '#E8ECF2' }}>
        <RadarMap ref={map} people={people} places={[]} route={route} fitPad={FIT} />
        {time != null ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(21,22,43,.82)', borderRadius: 12, paddingVertical: 6, paddingHorizontal: 10 }}>
            <Text style={{ color: '#fff', fontFamily: font.extrabold, fontSize: 15 }}>{clock(time)}</Text>
            {cur ? (
              <Text style={{ color: '#D9D6F5', fontFamily: font.semibold, fontSize: 11 }}>
                {cur.kind === 'drive' ? '🚗 Conduciendo' : cur.kind === 'walk' ? '🚶 Caminando' : `📍 ${stayName(curIdx)}`}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 18, padding: 10, marginTop: -14, marginHorizontal: 10, ...shadow(2) }}>
        <Pressable
          onPress={togglePlay}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pausar recorrido' : 'Reproducir recorrido del día'}
          style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
        >
          <Ionicons name={playing ? 'pause' : 'play'} size={20} color="#fff" style={{ marginLeft: playing ? 0 : 2 }} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Scrubber
            value={time == null ? 0 : (time - t0) / (t1 - t0 || 1)}
            color={person.color}
            marks={segs.map((s) => ({ a: (s.start - t0) / (t1 - t0 || 1), b: (s.end - t0) / (t1 - t0 || 1), move: s.kind !== 'stay' }))}
            onSeek={(f) => {
              setPlaying(false);
              setSel(null);
              setTime(t0 + f * (t1 - t0));
            }}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={{ fontSize: 11, color: colors.muted, fontFamily: font.semibold }}>{clock(t0)}</Text>
            <Text style={{ fontSize: 11, color: colors.muted, fontFamily: font.semibold }}>{isToday ? 'Ahora' : clock(t1)}</Text>
          </View>
        </View>
      </View>

      {/* Línea de tiempo (lo más reciente arriba, como Life360) */}
      <View style={{ marginTop: 14, backgroundColor: '#fff', borderRadius: 20, paddingVertical: 6, paddingHorizontal: 12, ...shadow(1) }}>
        {segs
          .map((s, i) => ({ s, i }))
          .reverse()
          .map(({ s, i }, k, arr) => {
            const active = i === sel || (sel == null && i === curIdx);
            const last = k === arr.length - 1;
            const ongoing = isToday && i === segs.length - 1;
            return (
              <Pressable
                key={i}
                onPress={() => seek(i)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: 12,
                  borderRadius: 14,
                  paddingHorizontal: 6,
                  backgroundColor: active ? colors.primarySoft : pressed ? '#F6F5FB' : 'transparent',
                })}
              >
                {/* Columna del riel */}
                <View style={{ width: 34, alignItems: 'center' }}>
                  <View style={{ width: s.kind === 'stay' ? 3 : 0, flex: 1, backgroundColor: k === 0 ? 'transparent' : '#E3E1F0', minHeight: 8 }} />
                  {s.kind === 'stay' ? (
                    <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: stayPlace[i] ? person.color : '#fff', borderWidth: 3, borderColor: person.color, alignItems: 'center', justifyContent: 'center' }}>
                      {stayPlace[i] ? (
                        <Ionicons name={/casa/i.test(stayPlace[i]!.name) ? 'home' : 'star'} size={15} color="#fff" />
                      ) : (
                        <Text style={{ fontFamily: font.extrabold, color: colors.text, fontSize: 12 }}>{stopNumber(segs, i)}</Text>
                      )}
                    </View>
                  ) : (
                    <View style={{ width: 0, borderLeftWidth: 3, borderStyle: 'dashed', borderColor: person.color, height: 14, opacity: 0.6 }} />
                  )}
                  {s.kind !== 'stay' ? (
                    <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#F3F2FA', alignItems: 'center', justifyContent: 'center', marginVertical: 2 }}>
                      <Ionicons name={s.kind === 'drive' ? 'car' : 'walk'} size={15} color={colors.textSoft} />
                    </View>
                  ) : null}
                  <View
                    style={
                      s.kind === 'stay'
                        ? { width: 3, flex: 1, backgroundColor: last ? 'transparent' : '#E3E1F0', minHeight: 8 }
                        : { width: 0, flex: 1, borderLeftWidth: 3, borderStyle: 'dashed', borderColor: person.color, opacity: 0.6, minHeight: 10 }
                    }
                  />
                </View>
                {/* Texto */}
                <View style={{ flex: 1, paddingVertical: s.kind === 'stay' ? 14 : 10 }}>
                  {s.kind === 'stay' ? (
                    <>
                      <Text style={{ fontFamily: font.extrabold, fontSize: 15, color: colors.text }} numberOfLines={1}>
                        {stayName(i)}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: colors.muted, marginTop: 2 }}>
                        {clock(s.start)} – {ongoing ? 'ahora' : clock(s.end)} · {duration(s.end - s.start)}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={{ fontFamily: font.bold, fontSize: 13.5, color: colors.textSoft }}>
                        {s.kind === 'drive' ? 'Conducción' : 'Caminando'} · {formatDistance(s.km * 1000)} · {duration(s.end - s.start)}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.muted, marginTop: 2 }}>
                        {clock(s.start)} – {clock(s.end)}
                        {s.kind === 'drive' ? ` · máx. ${Math.round(s.maxKmh)} km/h` : ''}
                      </Text>
                    </>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={16} color="#C4C6D4" style={{ alignSelf: 'center' }} />
              </Pressable>
            );
          })}
      </View>
    </View>
  );

  function stayName(i: number): string {
    if (i < 0) return '';
    return stayPlace[i]?.name ?? addr[`s${i}`] ?? `Parada ${stopNumber(segs, i)}`;
  }
}

function segAt(segs: Segment[], t: number): Segment | null {
  for (const s of segs) if (t >= s.start && t <= s.end) return s;
  return null;
}

function stopNumber(segs: Segment[], i: number): number {
  let n = 0;
  for (let k = 0; k <= i; k++) if (segs[k].kind === 'stay') n++;
  return n;
}

function Stat({ icon, value, label }: { icon: React.ComponentProps<typeof Ionicons>['name']; value: string; label: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#fff', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 10, ...shadow(1) }}>
      <Ionicons name={icon} size={15} color={colors.primary} />
      <Text style={{ fontFamily: font.extrabold, fontSize: 17, color: colors.text, marginTop: 4 }} numberOfLines={1}>
        {value}
      </Text>
      <Text style={{ fontSize: 11.5, color: colors.muted, fontFamily: font.semibold }}>{label}</Text>
    </View>
  );
}

/** Barra de tiempo arrastrable; los trayectos se marcan con el color de la persona. */
function Scrubber({ value, color, marks, onSeek }: { value: number; color: string; marks: { a: number; b: number; move: boolean }[]; onSeek: (f: number) => void }) {
  const w = useRef(1);
  const at = (e: GestureResponderEvent) => onSeek(Math.min(1, Math.max(0, e.nativeEvent.locationX / w.current)));
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => (w.current = e.nativeEvent.layout.width || 1)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={at}
      onResponderMove={at}
      style={{ height: 28, justifyContent: 'center' }}
    >
      <View pointerEvents="none" style={{ height: 8, borderRadius: 4, backgroundColor: '#ECEBF5', overflow: 'hidden' }}>
        {marks
          .filter((m) => m.move)
          .map((m, i) => (
            <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${m.a * 100}%`, width: `${Math.max(0.8, (m.b - m.a) * 100)}%`, backgroundColor: color, opacity: 0.55 }} />
          ))}
      </View>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: `${value * 100}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', borderWidth: 4, borderColor: colors.primary, ...shadow(2) }}
      />
    </View>
  );
}
