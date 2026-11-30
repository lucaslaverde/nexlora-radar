// "¿Ya vio la bienvenida?" en un solo sitio, para que todas las pantallas lo sepan al instante.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'radar.tourDone';
let done: boolean | null = null;
const listeners = new Set<(v: boolean) => void>();

async function load() {
  if (done !== null) return done;
  try {
    done = (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    done = true;
  }
  listeners.forEach((fn) => fn(done as boolean));
  return done;
}

export async function markTourDone() {
  done = true;
  listeners.forEach((fn) => fn(true));
  await AsyncStorage.setItem(KEY, '1').catch(() => {});
}

/** null mientras se lee del móvil. */
export function useTourDone(): boolean | null {
  const [v, setV] = useState<boolean | null>(done);
  useEffect(() => {
    listeners.add(setV);
    load().then(setV);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
