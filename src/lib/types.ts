export type Profile = {
  id: string;
  name: string;
  color: string;
  /** Foto de perfil (URL). Si no hay, se muestran las iniciales. */
  avatar_url?: string | null;
  push_token: string | null;
  sharing: boolean;
  updated_at: string;
  bubble_radius_m?: number | null;
  bubble_until?: string | null;
  prefs?: { mute?: string[] } | null;
  camera_consent?: boolean | null;
  terms_accepted_at?: string | null;
};

export type Circle = {
  id: string;
  name: string;
  invite_code: string;
  /** Hasta cuándo sirve el código (null = sin caducidad, círculos antiguos). */
  invite_expires_at?: string | null;
  created_by: string | null;
  created_at: string;
};

export type Member = {
  circle_id: string;
  user_id: string;
  role: 'admin' | 'member';
  joined_at: string;
  /** false = esta persona pausó su ubicación SOLO para este círculo. */
  sharing?: boolean;
};

export type Loc = {
  user_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  battery: number | null;
  is_charging: boolean | null;
  updated_at: string;
  /** Si no es null, la posición es aproximada (burbuja de este radio). */
  bubble_radius_m?: number | null;
  activity?: 'driving' | null;
};

export type Place = {
  id: string;
  circle_id: string;
  name: string;
  lat: number;
  lng: number;
  radius_m: number;
  created_by: string | null;
  created_at: string;
};

export type EventType =
  | 'arrive'
  | 'leave'
  | 'sos'
  | 'checkin'
  | 'low_battery'
  | 'joined'
  | 'crash'
  | 'no_show'
  | 'on_time'
  | 'speeding'
  | 'eta'
  | 'bubble'
  | 'trip'
  | 'nudge';

export type RadarEvent = {
  id: number;
  circle_id: string;
  user_id: string;
  type: EventType;
  place_id: string | null;
  place_name: string | null;
  lat: number | null;
  lng: number | null;
  message: string | null;
  created_at: string;
};

export type Trip = {
  id: string;
  user_id: string;
  started_at: string;
  ended_at: string;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  start_place: string | null;
  end_place: string | null;
  distance_m: number;
  duration_s: number;
  top_speed: number;
  avg_speed: number;
  hard_brakes: number;
  rapid_accels: number;
  speeding_s: number;
  phone_use_s: number;
  score: number;
  path: [number, number][];
};

export type Message = {
  id: number;
  circle_id: string;
  user_id: string;
  body: string | null;
  image_url: string | null;
  reactions: Record<string, string>;
  created_at: string;
};

export type ArrivalCheck = {
  id: string;
  circle_id: string;
  target_user: string;
  place_id: string;
  place_name: string;
  due_at: string;
  due_label: string | null;
  created_by: string;
  status: 'pending' | 'arrived' | 'missed' | 'cancelled';
  created_at: string;
};
