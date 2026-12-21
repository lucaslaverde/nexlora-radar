// Enlaces temporales: compartir tu ubicación unas horas con alguien que no tiene la app.
// El enlace caduca solo y se puede cortar cuando quieras. Quien lo abre solo ve tu
// nombre y tu punto (nada de batería, historial, lugares ni círculos).
import { SHARE_BASE_URL } from '@/config';
import { supabase } from './supabase';

export type ShareLink = { token: string; label: string | null; expires_at: string; revoked: boolean; created_at: string };
export type SharedView =
  | { status: 'ok'; name: string; color: string; lat: number; lng: number; accuracy: number | null; approximate: boolean; updated_at: string; expires_at: string }
  | { status: 'paused' | 'nodata'; name: string; expires_at: string }
  | { status: 'expired' | 'invalid' };

export const SHARE_HOURS = [1, 4, 8] as const;

export function shareUrl(token: string) {
  return `${SHARE_BASE_URL}?t=${token}`;
}

export async function createShareLink(hours: (typeof SHARE_HOURS)[number], label?: string): Promise<ShareLink> {
  const { data, error } = await supabase.rpc('create_share_link', { hours, link_label: label ?? null });
  if (error) throw error;
  return data as ShareLink;
}

export async function activeShareLinks(): Promise<ShareLink[]> {
  const { data, error } = await supabase
    .from('share_links')
    .select('token,label,expires_at,revoked,created_at')
    .eq('revoked', false)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ShareLink[];
}

export async function revokeShareLink(token: string) {
  const { error } = await supabase.rpc('revoke_share_link', { t: token });
  if (error) throw error;
}

export async function getSharedLocation(token: string): Promise<SharedView> {
  const { data, error } = await supabase.rpc('get_shared_location', { t: token });
  if (error) throw error;
  return data as SharedView;
}
