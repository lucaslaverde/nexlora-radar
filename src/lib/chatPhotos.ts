// Subir una foto al chat: elegir del carrete, comprimir y subir a Supabase Storage.
import * as Crypto from 'expo-crypto';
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


export type PickResult = { ok: true; url: string } | { ok: false; reason: 'cancelled' | 'denied' | 'error'; message?: string };

/** Elige una foto y la sube a la carpeta del usuario. bucket 'avatars' = foto de perfil (cuadrada, recortable). */
export async function pickAndUploadPhoto(userId: string, bucket: 'chat' | 'avatars' = 'chat'): Promise<PickResult> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: 'denied' };
  const avatar = bucket === 'avatars';
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: avatar ? 0.5 : 0.6,
    base64: true,
    allowsEditing: avatar,
    aspect: avatar ? [1, 1] : undefined,
  });
  if (res.canceled || !res.assets?.length) return { ok: false, reason: 'cancelled' };
  const asset = res.assets[0];
  try {
    const b64 = asset.base64 ?? '';
    if (!b64) return { ok: false, reason: 'error', message: 'No se pudo leer la imagen.' };
    const bytes = base64ToBytes(b64);
    const path = `${userId}/${Crypto.randomUUID()}.jpg`;
    if (bytes.length > (avatar ? 2 : 8) * 1024 * 1024) return { ok: false, reason: 'error', message: 'La foto es demasiado grande.' };
    const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
    if (error) return { ok: false, reason: 'error', message: error.message };
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return { ok: true, url: data.publicUrl };
  } catch (e) {
    return { ok: false, reason: 'error', message: (e as Error).message };
  }
}

/** Borra todas mis fotos (chat y perfil). Se usa al borrar la cuenta. */
export async function deleteMyPhotos(userId: string) {
  for (const bucket of ['chat', 'avatars'] as const) {
    for (let page = 0; page < 20; page++) {
      const { data, error } = await supabase.storage.from(bucket).list(userId, { limit: 100 });
      if (error || !data?.length) break;
      await supabase.storage.from(bucket).remove(data.map((f) => `${userId}/${f.name}`));
      if (data.length < 100) break;
    }
  }
}
