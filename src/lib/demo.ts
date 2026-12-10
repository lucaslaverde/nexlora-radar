// Modo demo: un círculo "Familia" con personas simuladas que se mueven por Madrid.
// Todo vive en memoria: no lee ni escribe en Supabase ni pide permisos de ubicación.
import { Alert } from 'react-native';
import { distanceMeters } from './geo';
import type { Circle, Loc, Member, Message, Place, Profile, RadarEvent, Trip } from './types';

export const DEMO_USER_ID = 'demo-me';
export const DEMO_CIRCLE_ID = 'demo-circle';
export const DEMO_EMAIL = 'demo@nexlora.app';

type LatLng = [number, number];

type DemoPerson = {
  id: string;
  name: string;
  color: string;
  role: Member['role'];
  battery: number;
  charging: boolean;
  /** Recorrido en bucle (ida y vuelta). Con un solo punto, la persona está quieta. */
  route: LatLng[];
  /** Velocidad simulada en m/s (acelerada para que se note en la demo). */
  speed: number;
  /** Desfase en segundos para que no empiecen todos en el mismo punto. */
  offset: number;
  /** Foto de perfil (cara real de prueba), como en Life360. */
  photo: string;
};

const CASA: LatLng = [40.4112, -3.6752];
const COLEGIO: LatLng = [40.4206, -3.6702];
const TRABAJO: LatLng = [40.4346, -3.6905];

const PEOPLE: DemoPerson[] = [
  { id: DEMO_USER_ID, name: 'Alex', color: '#6C5CE7', role: 'admin', battery: 0.82, charging: false, route: [CASA], speed: 0, offset: 0, photo: 'https://randomuser.me/api/portraits/men/32.jpg' },
  {
    id: 'demo-marta',
    name: 'Marta',
    color: '#E84393',
    role: 'admin',
    battery: 0.64,
    charging: false,
    route: [CASA, [40.4135, -3.6788], [40.4181, -3.6822], [40.4236, -3.6868], [40.4291, -3.6889], TRABAJO],
    speed: 11,
    offset: 40,
    photo: 'https://randomuser.me/api/portraits/women/65.jpg',
  },
  { id: 'demo-pablo', name: 'Pablo', color: '#0984E3', role: 'member', battery: 0.14, charging: false, route: [COLEGIO], speed: 0, offset: 0, photo: 'https://randomuser.me/api/portraits/men/44.jpg' },
  {
    id: 'demo-lucia',
    name: 'Lucía',
    color: '#00B894',
    role: 'member',
    battery: 0.47,
    charging: true,
    route: [[40.4153, -3.6845], [40.4176, -3.6869], [40.4187, -3.6832], [40.4165, -3.6801], [40.4138, -3.6812], [40.4153, -3.6845]],
    speed: 4,
    offset: 0,
    photo: 'https://randomuser.me/api/portraits/women/90.jpg',
  },
];

const T0 = Date.now() - 3 * 24 * 3600 * 1000;

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

export const demoCircle: Circle = {
  id: DEMO_CIRCLE_ID,
  name: 'Familia',
  invite_code: 'DEMO26',
  created_by: DEMO_USER_ID,
  created_at: new Date(T0).toISOString(),
};

export const demoPlaces: Place[] = [
  { id: 'demo-casa', circle_id: DEMO_CIRCLE_ID, name: 'Casa', lat: CASA[0], lng: CASA[1], radius_m: 150, created_by: DEMO_USER_ID, created_at: new Date(T0).toISOString() },
  { id: 'demo-colegio', circle_id: DEMO_CIRCLE_ID, name: 'Colegio', lat: COLEGIO[0], lng: COLEGIO[1], radius_m: 150, created_by: DEMO_USER_ID, created_at: new Date(T0).toISOString() },
  { id: 'demo-trabajo', circle_id: DEMO_CIRCLE_ID, name: 'Trabajo de Marta', lat: TRABAJO[0], lng: TRABAJO[1], radius_m: 200, created_by: 'demo-marta', created_at: new Date(T0).toISOString() },
];

export const demoProfiles: Record<string, Profile> = Object.fromEntries(
  PEOPLE.map((p) => [p.id, { id: p.id, name: p.name, color: p.color, avatar_url: p.photo, push_token: null, sharing: true, updated_at: new Date(T0).toISOString() }]),
);

export const demoMembers: (Member & { profile: Profile })[] = PEOPLE.map((p) => ({
  circle_id: DEMO_CIRCLE_ID,
  user_id: p.id,
  role: p.role,
  joined_at: new Date(T0).toISOString(),
  profile: demoProfiles[p.id],
}));

// ---------------------------------------------------------------------------
// Movimiento
// ---------------------------------------------------------------------------
function routeLength(route: LatLng[]) {
  let d = 0;
  for (let i = 1; i < route.length; i++) d += distanceMeters(route[i - 1][0], route[i - 1][1], route[i][0], route[i][1]);
  return d;
}

/** Posición de una persona en el instante `ms` (ida y vuelta por su recorrido). */
function positionAt(p: DemoPerson, ms: number): { lat: number; lng: number; speed: number } {
  // Pequeño temblor para que las personas quietas parezcan GPS real.
  const jitter = (k: number) => Math.sin(ms / 7000 + k) * 0.00004;
  if (p.route.length < 2 || p.speed <= 0) {
    return { lat: p.route[0][0] + jitter(1), lng: p.route[0][1] + jitter(2), speed: 0 };
  }
  const total = routeLength(p.route);
  // Pausa de 60 s en cada extremo del recorrido (llegar, quedarse un rato y volver).
  const pause = 60;
  const leg = total / p.speed;
  const cycle = 2 * (leg + pause);
  const t = ((ms / 1000 + p.offset) % cycle + cycle) % cycle;
  let dist: number;
  let moving = true;
  if (t < leg) dist = t * p.speed;
  else if (t < leg + pause) {
    dist = total;
    moving = false;
  } else if (t < 2 * leg + pause) dist = total - (t - leg - pause) * p.speed;
  else {
    dist = 0;
    moving = false;
  }
  const closed = p.route[0][0] === p.route[p.route.length - 1][0] && p.route[0][1] === p.route[p.route.length - 1][1];
  if (closed) {
    // Recorridos circulares: siempre hacia delante, sin pausas.
    dist = ((ms / 1000 + p.offset) * p.speed) % total;
    moving = true;
  }
  for (let i = 1; i < p.route.length; i++) {
    const [aLat, aLng] = p.route[i - 1];
    const [bLat, bLng] = p.route[i];
    const seg = distanceMeters(aLat, aLng, bLat, bLng);
    if (dist <= seg || i === p.route.length - 1) {
      const f = seg ? Math.min(1, dist / seg) : 0;
      return { lat: aLat + (bLat - aLat) * f, lng: aLng + (bLng - aLng) * f, speed: moving ? p.speed : 0 };
    }
    dist -= seg;
  }
  const last = p.route[p.route.length - 1];
  return { lat: last[0], lng: last[1], speed: 0 };
}

export function demoLocations(ms = Date.now()): Record<string, Loc> {
  const out: Record<string, Loc> = {};
  for (const p of PEOPLE) {
    const pos = positionAt(p, ms);
    // La batería baja poco a poco (y sube si está cargando).
    const drift = ((ms - T0) / 3_600_000) % 1;
    const battery = Math.max(0.05, Math.min(1, p.battery + (p.charging ? drift * 0.05 : -drift * 0.02)));
    out[p.id] = {
      user_id: p.id,
      lat: pos.lat,
      lng: pos.lng,
      accuracy: p.speed > 0 ? 18 : 12,
      speed: pos.speed,
      battery,
      is_charging: p.charging,
      updated_at: new Date(ms - 4000).toISOString(),
    };
  }
  return out;
}

/** Lugar en el que está cada persona (para generar avisos de llegada/salida). */
export function demoInside(locs: Record<string, Loc>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [id, l] of Object.entries(locs)) {
    const pl = demoPlaces.find((p) => distanceMeters(l.lat, l.lng, p.lat, p.lng) <= p.radius_m);
    out[id] = pl?.id ?? null;
  }
  return out;
}

/** Recorrido simulado para la ficha de persona (cualquier día de los últimos 30). */
export function demoHistory(id: string, day = 0): { lat: number; lng: number; recorded_at: string }[] {
  const p = PEOPLE.find((x) => x.id === id);
  if (!p) return [];
  // Hoy: la última hora y media hasta ahora. Días anteriores: una franja de mañana.
  let base: number;
  if (day === 0) base = Date.now();
  else {
    const d = new Date();
    d.setHours(10, 30, 0, 0);
    d.setDate(d.getDate() - day);
    base = d.getTime();
  }
  const pts: { lat: number; lng: number; recorded_at: string }[] = [];
  for (let m = 0; m <= 90; m += 1) {
    const ms = base - m * 60_000;
    const pos = positionAt(p, ms);
    pts.push({ lat: pos.lat, lng: pos.lng, recorded_at: new Date(ms).toISOString() });
  }
  return pts; // del más reciente al más antiguo, como la consulta real
}

/** Conversación de ejemplo para que el chat no salga vacío en la demo (con fotos y reacciones). */
export function demoMessages(): Message[] {
  const mk = (
    id: number,
    user: string,
    minAgo: number,
    body: string | null,
    image_url: string | null = null,
    reactions: Record<string, string> = {},
  ): Message => ({ id, circle_id: DEMO_CIRCLE_ID, user_id: user, body, image_url, reactions, created_at: iso(minAgo * 60_000) });
  // De más reciente a más antiguo (la lista del chat va invertida).
  return [
    mk(120, DEMO_USER_ID, 3, 'Voy para allá 👍', null, { 'demo-lucia': '❤️' }),
    mk(119, 'demo-pablo', 18, '¿Alguien me recoge del cole a las 5? 🙏'),
    mk(118, DEMO_USER_ID, 24, 'Yo voy, no te preocupes', null, { 'demo-pablo': '❤️' }),
    mk(117, 'demo-lucia', 40, 'Mirad qué bonito está el parque hoy 🌳', 'https://picsum.photos/seed/nexpark/500/500', { [DEMO_USER_ID]: '😮', 'demo-marta': '❤️' }),
    mk(116, 'demo-marta', 62, 'Llegué al trabajo, día largo 😮‍💨'),
    mk(115, DEMO_USER_ID, 65, '¡Ánimo! 💪', null, { 'demo-marta': '❤️' }),
    mk(114, 'demo-marta', 70, 'Tráfico fatal esta mañana 🚗', 'https://picsum.photos/seed/nexroad/500/500', { [DEMO_USER_ID]: '😢' }),
    mk(113, 'demo-lucia', 120, 'Yo ya desayuné 🥐'),
    mk(112, 'demo-pablo', 130, 'Me quedé casi sin batería otra vez 😅', null, { 'demo-marta': '😂', 'demo-lucia': '😂' }),
    mk(111, 'demo-marta', 180, 'Buenos días, familia ☀️', null, { [DEMO_USER_ID]: '❤️', 'demo-lucia': '❤️', 'demo-pablo': '👍' }),
  ];
}

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------
let nextId = 1;
export function demoEvent(e: Omit<RadarEvent, 'id' | 'circle_id' | 'created_at' | 'place_id' | 'place_name' | 'lat' | 'lng' | 'message'> & Partial<RadarEvent>): RadarEvent {
  return {
    id: nextId++,
    circle_id: DEMO_CIRCLE_ID,
    place_id: null,
    place_name: null,
    lat: null,
    lng: null,
    message: null,
    created_at: new Date().toISOString(),
    ...e,
  };
}

export function demoInitialEvents(): RadarEvent[] {
  const H = 3600_000;
  return [
    // --- Hoy ---
    demoEvent({ user_id: DEMO_USER_ID, type: 'checkin', created_at: iso(4 * 60_000) }),
    demoEvent({ user_id: 'demo-pablo', type: 'low_battery', message: 'Le queda un 14 % de batería', created_at: iso(12 * 60_000) }),
    demoEvent({ user_id: 'demo-marta', type: 'speeding', message: 'Iba a 103 km/h en la M-30', created_at: iso(22 * 60_000) }),
    demoEvent({ user_id: 'demo-pablo', type: 'arrive', place_id: 'demo-colegio', place_name: 'Colegio', created_at: iso(38 * 60_000) }),
    demoEvent({ user_id: 'demo-pablo', type: 'leave', place_id: 'demo-casa', place_name: 'Casa', created_at: iso(52 * 60_000) }),
    demoEvent({ user_id: 'demo-lucia', type: 'checkin', created_at: iso(80 * 60_000) }),
    demoEvent({ user_id: 'demo-marta', type: 'trip', message: 'Casa → Trabajo · 9,1 km · 26 min', created_at: iso(95 * 60_000) }),
    demoEvent({ user_id: 'demo-marta', type: 'on_time', place_name: 'Trabajo', message: 'Llegó a tiempo', created_at: iso(96 * 60_000) }),
    demoEvent({ user_id: 'demo-lucia', type: 'bubble', message: 'Compartió una zona aproximada', created_at: iso(140 * 60_000) }),
    demoEvent({ user_id: DEMO_USER_ID, type: 'nudge', message: 'Preguntaste a Pablo si está bien', created_at: iso(150 * 60_000) }),
    demoEvent({ user_id: 'demo-pablo', type: 'checkin', created_at: iso(152 * 60_000) }),
    demoEvent({ user_id: 'demo-marta', type: 'arrive', place_id: 'demo-casa', place_name: 'Casa', created_at: iso(5 * H) }),
    demoEvent({ user_id: 'demo-lucia', type: 'arrive', place_id: 'demo-colegio', place_name: 'Colegio', created_at: iso(6 * H) }),
    // --- Ayer ---
    demoEvent({ user_id: 'demo-marta', type: 'no_show', place_name: 'Casa', message: 'No llegó a Casa antes de las 20:00', created_at: iso(20 * H) }),
    demoEvent({ user_id: 'demo-marta', type: 'arrive', place_id: 'demo-casa', place_name: 'Casa', created_at: iso(19 * H) }),
    demoEvent({ user_id: DEMO_USER_ID, type: 'trip', message: 'Casa → Centro · 12,8 km · 31 min', created_at: iso(22 * H) }),
    demoEvent({ user_id: 'demo-pablo', type: 'arrive', place_id: 'demo-casa', place_name: 'Casa', created_at: iso(23 * H) }),
    demoEvent({ user_id: 'demo-pablo', type: 'leave', place_id: 'demo-colegio', place_name: 'Colegio', created_at: iso(24 * H) }),
    demoEvent({ user_id: 'demo-lucia', type: 'checkin', created_at: iso(26 * H) }),
    // --- Hace 2 días ---
    demoEvent({ user_id: 'demo-lucia', type: 'joined', created_at: iso(2 * 24 * H) }),
  ];
}

/** Aviso estándar cuando algo no está disponible en la demo. */
export function demoNotice(what = 'Esta acción') {
  Alert.alert('Modo demo', `${what} no está disponible en la demo. Crea una cuenta gratis para usar Nexlora Radar con tu familia.`);
}

// Trayectos de ejemplo para que la pestaña Conducción no salga vacía en la demo.
export function demoTrips(): Trip[] {
  const h = (n: number) => new Date(Date.now() - n * 3600 * 1000).toISOString();
  const mk = (
    id: string,
    user: string,
    startH: number,
    durMin: number,
    km: number,
    top: number,
    brakes: number,
    accels: number,
    speeding: number,
    score: number,
    from: string,
    to: string,
  ): Trip => ({
    id,
    user_id: user,
    started_at: h(startH),
    ended_at: h(startH - durMin / 60),
    start_lat: CASA[0],
    start_lng: CASA[1],
    end_lat: TRABAJO[0],
    end_lng: TRABAJO[1],
    start_place: from,
    end_place: to,
    distance_m: Math.round(km * 1000),
    duration_s: durMin * 60,
    top_speed: top / 3.6,
    avg_speed: (km * 1000) / (durMin * 60),
    hard_brakes: brakes,
    rapid_accels: accels,
    speeding_s: speeding,
    phone_use_s: 0,
    score,
    path: [CASA, [40.418, -3.682], [40.425, -3.688], TRABAJO],
  });
  return [
    mk('t1', 'demo-marta', 3, 22, 8.4, 68, 1, 0, 0, 94, 'Casa', 'Trabajo de Marta'),
    mk('t2', 'demo-marta', 9, 26, 9.1, 103, 3, 2, 140, 71, 'Trabajo de Marta', 'Casa'),
    mk('t3', 'demo-marta', 27, 18, 6.2, 74, 0, 1, 0, 97, 'Casa', 'Colegio'),
    mk('t4', 'demo-me', 30, 31, 12.8, 88, 2, 1, 35, 85, 'Casa', 'Centro'),
  ];
}
