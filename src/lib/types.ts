export type Profile = {
  id: string;
  name: string;
  color: string;
  push_token: string | null;
  sharing: boolean;
  updated_at: string;
};

export type Circle = {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
  created_at: string;
};

export type Member = {
  circle_id: string;
  user_id: string;
  role: 'admin' | 'member';
  joined_at: string;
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

export type EventType = 'arrive' | 'leave' | 'sos' | 'checkin' | 'low_battery' | 'joined';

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
