// Conexión de vídeo/audio en tiempo real (WebRTC) para la app instalada.
// El "target" comparte su cámara + micro; el "requester" recibe vídeo y puede hablar.
import {
  mediaDevices,
  MediaStream,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from 'react-native-webrtc';

export const RTC_AVAILABLE = true;

const ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    // TURN público de reserva (cuando el STUN no basta por el tipo de red).
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  ],
};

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

export async function startCall(role: Role, cb: RtcCallbacks): Promise<RtcCall> {
  const pc = new RTCPeerConnection(ICE);
  let local: MediaStream | null = null;
  let closed = false;

  // El target comparte cámara + micro; el requester solo micro (para hablar).
  local =
    role === 'target'
      ? await mediaDevices.getUserMedia({ audio: true, video: { facingMode: 'user' } })
      : await mediaDevices.getUserMedia({ audio: true, video: false });
  local.getTracks().forEach((t) => pc.addTrack(t, local as MediaStream));
  if (role === 'target') cb.onLocalStream(local.toURL());

  const pcAny = pc as unknown as { addEventListener: (t: string, cb: (e: any) => void) => void }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const on = pcAny.addEventListener.bind(pcAny);
  on('track', (e: { streams: MediaStream[] }) => {
    const [stream] = e.streams;
    if (stream && role === 'requester') cb.onRemoteStream(stream.toURL());
  });
  on('icecandidate', (e: { candidate: unknown }) => {
    if (e.candidate) cb.send('ice', e.candidate);
  });
  on('connectionstatechange', () => {
    const st = (pc as unknown as { connectionState: string }).connectionState;
    if (st === 'connected') cb.onState('connected');
    else if (st === 'failed' || st === 'closed') cb.onState('failed');
  });

  cb.onState('connecting');

  // El target abre la oferta en cuanto arranca.
  if (role === 'target') {
    const offer = await pc.createOffer({});
    await pc.setLocalDescription(offer);
    cb.send('sdp', pc.localDescription);
  }

  const pending: RTCIceCandidate[] = [];
  let remoteSet = false;

  return {
    async handleSignal(event, payload) {
      if (closed) return;
      if (event === 'sdp') {
        const desc = payload as { type: 'offer' | 'answer'; sdp: string };
        await pc.setRemoteDescription(new RTCSessionDescription(desc));
        remoteSet = true;
        for (const c of pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (desc.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          cb.send('sdp', pc.localDescription);
        }
      } else if (event === 'ice') {
        const cand = new RTCIceCandidate(payload as never);
        if (remoteSet) await pc.addIceCandidate(cand).catch(() => {});
        else pending.push(cand);
      }
    },
    toggleMute(muted) {
      local?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    },
    switchCamera() {
      const track = local?.getVideoTracks()[0] as unknown as { _switchCamera?: () => void } | undefined;
      track?._switchCamera?.();
    },
    close() {
      if (closed) return;
      closed = true;
      local?.getTracks().forEach((t) => t.stop());
      pc.close();
      cb.onLocalStream(null);
      cb.onRemoteStream(null);
    },
  };
}
