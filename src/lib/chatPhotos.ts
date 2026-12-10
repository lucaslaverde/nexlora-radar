// Subir una foto al chat: elegir del carrete, comprimir y subir a Supabase Storage.
import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';

function base64ToBytes(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const len = clean.length;
  const bytesLen = Math.floor((len * 3) / 4);
  const bytes = new Uint8Array(bytesLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const e1 = lookup[clean.charCodeAt(i)];
    const e2 = lookup[clean.charCodeAt(i + 1)];
    const e3 = lookup[clean.charCodeAt(i + 2)];
    const e4 = lookup[clean.charCodeAt(i + 3)];
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (p < bytesLen) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (p < bytesLen) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes;
}

function uuid() {
  return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export type PickResult = { ok: true; url: string } | { ok: false; reason: 'cancelled' | 'denied' | 'error'; message?: string };

export async function pickAndUploadPhoto(userId: string): Promise<PickResult> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: 'denied' };
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.6,
    base64: true,
    allowsEditing: false,
  });
  if (res.canceled || !res.assets?.length) return { ok: false, reason: 'cancelled' };
  const asset = res.assets[0];
  try {
    const b64 = asset.base64 ?? '';
    if (!b64) return { ok: false, reason: 'error', message: 'No se pudo leer la imagen.' };
    const bytes = base64ToBytes(b64);
    const path = `${userId}/${uuid()}.jpg`;
    const { error } = await supabase.storage.from('chat').upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
    if (error) return { ok: false, reason: 'error', message: error.message };
    const { data } = supabase.storage.from('chat').getPublicUrl(path);
    return { ok: true, url: data.publicUrl };
  } catch (e) {
    return { ok: false, reason: 'error', message: (e as Error).message };
  }
}
