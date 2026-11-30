// Panel inferior que se arrastra con el dedo (o se toca el asa) entre tres alturas,
// como el de Life360: pequeño (se ve el mapa), medio y completo.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { colors } from '@/lib/theme';

export type SheetLevel = 0 | 1 | 2;

type Props = {
  children: React.ReactNode;
  /** Alturas: pequeño, medio y completo (en píxeles). */
  snaps?: [number, number, number];
  level: SheetLevel;
  onLevelChange: (l: SheetLevel) => void;
  /** Se pinta pegado encima del panel (p. ej. botones del mapa), siguiéndolo al moverse. */
  above?: React.ReactNode;
  /** Cabecera fija (también sirve para arrastrar). */
  header?: React.ReactNode;
  style?: ViewStyle;
};

export function BottomSheet({ children, snaps, level, onLevelChange, above, header, style }: Props) {
  const { height: screenH } = useWindowDimensions();
  const pts = useMemo<[number, number, number]>(
    () => snaps ?? [168, Math.round(screenH * 0.46), Math.round(screenH * 0.82)],
    [snaps, screenH],
  );
  const height = useRef(new Animated.Value(pts[level])).current;
  const start = useRef(pts[level]);
  const [dragging, setDragging] = useState(false);
  const lastDrag = useRef(0);

  useEffect(() => {
    Animated.spring(height, { toValue: pts[level], useNativeDriver: false, bounciness: 4, speed: 16 }).start();
  }, [level, pts, height]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        // "Capture": el panel se queda el gesto aunque empiece sobre el asa u otro botón.
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          setDragging(true);
          height.stopAnimation();
          start.current = pts[level]; // el panel siempre descansa en una de las tres alturas
        },
        onPanResponderMove: (_e, g) => {
          height.setValue(Math.max(pts[0] - 40, Math.min(pts[2] + 20, start.current - g.dy)));
        },
        onPanResponderRelease: (_e, g) => {
          setDragging(false);
          lastDrag.current = Date.now();
          const fling = Math.max(-1.5, Math.min(1.5, g.vy)) * 120; // un "lanzamiento" rápido llega más lejos
          const target = start.current - g.dy - fling;
          let best: SheetLevel = 0;
          pts.forEach((p, i) => {
            if (Math.abs(p - target) < Math.abs(pts[best] - target)) best = i as SheetLevel;
          });
          if (best === level) Animated.spring(height, { toValue: pts[best], useNativeDriver: false, bounciness: 4 }).start();
          onLevelChange(best);
        },
        onPanResponderTerminate: () => {
          setDragging(false);
          lastDrag.current = Date.now();
          Animated.spring(height, { toValue: pts[level], useNativeDriver: false, bounciness: 4 }).start();
        },
      }),
    [pts, level, onLevelChange, height],
  );

  return (
    <>
      {above ? (
        <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: Animated.add(height, 12) }}>
          {above}
        </Animated.View>
      ) : null}
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height,
            backgroundColor: '#fff',
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            shadowColor: '#000',
            shadowOpacity: 0.14,
            shadowRadius: 18,
            elevation: 14,
            overflow: 'hidden',
          },
          style,
        ]}
      >
        <View {...pan.panHandlers}>
          <Pressable
            onPress={() => {
              if (Date.now() - lastDrag.current < 400) return; // soltar tras arrastrar no cuenta como toque
              onLevelChange(level === 2 ? 0 : ((level + 1) as SheetLevel));
            }}
            accessibilityRole="adjustable"
            accessibilityLabel={level === 2 ? 'Bajar el panel' : 'Subir el panel'}
            hitSlop={10}
            style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 6 }}
          >
            <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: dragging ? colors.primary : colors.border }} />
          </Pressable>
          {header}
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </Animated.View>
    </>
  );
}
