// Direcciones legibles para varias personas a la vez (filas del mapa, como Life360).
// Respeta la privacidad: nada con la ubicación en pausa ni con la «burbuja» activa,
// y no geocodifica a quien está en un lugar guardado (ya se muestra «En Casa»).
import { useEffect, useState } from 'react';
import { cachedAddress, reverseGeocode } from './geocode';

export type AddrTarget = { id: string; lat: number; lng: number };

export function useAddresses(targets: AddrTarget[]): Record<string, string> {
  const [addr, setAddr] = useState<Record<string, string>>({});
  const sig = targets.map((t) => `${t.id}:${t.lat.toFixed(3)},${t.lng.toFixed(3)}`).join('|');

  useEffect(() => {
    let on = true;
    for (const t of targets) {
      const hit = cachedAddress(t.lat, t.lng);
      if (hit !== undefined) {
        if (hit) setAddr((a) => (a[t.id] === hit ? a : { ...a, [t.id]: hit }));
        continue;
      }
      // Mientras llega la nueva, se queda la dirección anterior (sin parpadeos).
      reverseGeocode(t.lat, t.lng).then((r) => {
        if (on && r) setAddr((a) => (a[t.id] === r ? a : { ...a, [t.id]: r }));
      });
    }
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return addr;
}
