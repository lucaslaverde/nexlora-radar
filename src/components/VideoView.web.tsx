import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/lib/theme';

// En el navegador no se reproduce el vídeo WebRTC (la función es de la app instalada).
export function VideoView({ style }: { url: string; mirror?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: colors.text }, style]} />;
}
