// En el navegador no está el check-in de cámara (necesita la app instalada).
export const RTC_AVAILABLE = false;

export type Role = 'target' | 'requester';
export type RtcCallbacks = {
  send: (event: 'sdp' | 'ice', payload: unknown) => void;
  onLocalStream: (url: string | null) => void;
  onRemoteStream: (url: string | null) => void;
  onState: (state: 'connecting' | 'connected' | 'failed') => void;
};
export type RtcCall = {
  handleSignal: (event: 'sdp' | 'ice', payload: unknown) => Promise<void>;
  toggleMute: (muted: boolean) => void;
  switchCamera: () => void;
  close: () => void;
};

export async function startCall(): Promise<RtcCall> {
  throw new Error('El check-in de cámara solo está disponible en la app instalada.');
}
