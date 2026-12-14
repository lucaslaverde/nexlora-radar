// Mapa con Leaflet + OpenStreetMap dentro de un WebView.
// No necesita claves de Google ni de Apple y se ve igual en iPhone y Android.
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

// Los tipos de react-native-webview 14 chocan con RN 0.88 (las props se resuelven a never).
// En ejecución funciona igual; usamos un tipado mínimo propio.
type WebViewRef = { injectJavaScript: (js: string) => void };
type WebViewMessage = { nativeEvent: { data: string } };
const WebView = RNWebView as unknown as React.ComponentType<Record<string, unknown> & { ref?: React.Ref<WebViewRef> }>;

import { MAP_HTML as HTML, type MapPerson, type MapPlace, type MapRoute, type RadarMapHandle } from './mapShared';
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
  const web = useRef<WebViewRef>(null);
  const [loaded, setLoaded] = useState(false);

  useImperativeHandle(ref, () => ({
    focus: (lat, lng, zoom) => web.current?.injectJavaScript(`window.focusOn(${+lat},${+lng},${+(zoom ?? 16)});true;`),
    fitAll: () => web.current?.injectJavaScript('window.fitAll();true;'),
  }));

  useEffect(() => {
    if (!loaded) return;
    const payload = JSON.stringify({ people, places, route, fitPad }).replace(/</g, '\\u003c');
    web.current?.injectJavaScript(`window.update(${payload});true;`);
  }, [loaded, people, places, route, fitPad]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={{ html: HTML, baseUrl: 'https://nexlora-radar.local/' }}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: '#E8ECF2' }}
        onMessage={(e: WebViewMessage) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg.type === 'ready') setLoaded(true);
            else if (msg.type === 'person') onSelectPerson?.(msg.id);
            else if (msg.type === 'place') onSelectPlace?.(msg.id);
          } catch {}
        }}
      />
    </View>
  );
});
