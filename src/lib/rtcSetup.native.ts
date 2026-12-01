// WebRTC necesita registrar sus objetos globales una vez al arrancar la app.
import { registerGlobals } from 'react-native-webrtc';

try {
  registerGlobals();
} catch {}
