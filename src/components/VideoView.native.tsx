import React from 'react';
import { RTCView } from 'react-native-webrtc';
import type { StyleProp, ViewStyle } from 'react-native';

export function VideoView({ url, mirror, style }: { url: string; mirror?: boolean; style?: StyleProp<ViewStyle> }) {
  return <RTCView streamURL={url} mirror={mirror} objectFit="cover" style={style} zOrder={1} />;
}
