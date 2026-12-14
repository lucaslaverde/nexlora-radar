// Versión web del mapa: el mismo Leaflet, dentro de un iframe en lugar de un WebView.
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MAP_HTML, type MapPerson, type MapPlace, type MapRoute, type RadarMapHandle } from './mapShared';
export type { MapPerson, MapPlace, MapRoute, RadarMapHandle };

type Props = {
  people: MapPerson[];
  places: MapPlace[];
  route?: MapRoute;
  /** Espacio libre para la cabecera y el panel (px, o fracción de altura si <=1). */
  fitPad?: { top: number; bottom: number };
  onSelectPerson?: (id: string) => void;
  onSelectPlace?: (id: string) => void;
};

export const RadarMap = forwardRef<RadarMapHandle, Props>(function RadarMap(
  { people, places, route = null, fitPad, onSelectPerson, onSelectPlace },
  ref,
) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const handlers = useRef({ onSelectPerson, onSelectPlace });
  handlers.current = { onSelectPerson, onSelectPlace };

  const post = (radarCmd: string, arg?: unknown) => frame.current?.contentWindow?.postMessage({ radarCmd, arg }, '*');

  useImperativeHandle(ref, () => ({
    focus: (lat, lng, zoom) => post('focus', [lat, lng, zoom ?? 16]),
    fitAll: () => post('fit'),
  }));

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow || !e.data?.radar) return;
      try {
        const msg = JSON.parse(e.data.radar);
        if (msg.type === 'ready') setLoaded(true);
        else if (msg.type === 'person') handlers.current.onSelectPerson?.(msg.id);
        else if (msg.type === 'place') handlers.current.onSelectPlace?.(msg.id);
      } catch {}
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (loaded) post('update', { people, places, route, fitPad });
  }, [loaded, people, places, route, fitPad]);

  return (
    <iframe
      ref={frame}
      title="Mapa"
      srcDoc={MAP_HTML}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: '#E8ECF2' }}
    />
  );
});
