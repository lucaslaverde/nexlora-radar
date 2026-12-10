// Piezas visuales compartidas de los informes de conducción.
import React from 'react';
import { Text, View } from 'react-native';
import { colors, font } from '@/lib/theme';

export const scoreColor = (s: number) => (s >= 85 ? colors.success : s >= 70 ? colors.warning : colors.danger);
export const kmh = (ms: number) => Math.round(ms * 3.6);
export const durTxt = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);

export function ScoreBadge({ score, size = 44 }: { score: number; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 3,
        borderColor: scoreColor(score),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#fff',
      }}
    >
      <Text style={{ fontFamily: font.extrabold, color: scoreColor(score), fontSize: size * 0.34 }}>{score}</Text>
    </View>
  );
}
