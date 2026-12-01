// Check-in de cámara: peticiones, aceptar/rechazar, colgar y la conexión en vivo.
// La cámara SOLO se enciende cuando la persona pulsa "Aceptar".
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { RTC_AVAILABLE, startCall, type RtcCall } from './rtc';

export const CAMERA_MAX_SECONDS = 10 * 60;
export const RING_SECONDS = 60;
export { RTC_AVAILABLE };

export type CamRequest = {
  id: string;
  circle_id: string;
  requester: string;
  target: string;
  status: 'ringing' | 'accepted' | 'declined' | 'missed' | 'ended' | 'cancelled';
};

type Phase = 'idle' | 'incoming' | 'outgoing' | 'active' | 'result';
export type CallState = {
  phase: Phase;
  req?: CamRequest;
  role?: 'requester' | 'target';
  peerName: string;
  localUrl: string | null;
  remoteUrl: string | null;
  secondsLeft: number;
  muted: boolean;
  resultText?: string;
};

const IDLE: CallState = { phase: 'idle', peerName: '', localUrl: null, remoteUrl: null, secondsLeft: 0, muted: false };

// Puente para que una ficha de persona lance una petición desde cualquier pantalla.
type StartFn = (circleId: string, target: string, name: string) => void;
let starter: StartFn | null = null;
export function requestCheckin(circleId: string, target: string, name: string) {
  starter?.(circleId, target, name);
}
export const cameraReady = () => RTC_AVAILABLE;

export function useCameraController(userId: string | null, nameOf: (id: string) => string) {
  const [state, setState] = useState<CallState>(IDLE);
  const sig = useRef<RealtimeChannel | null>(null);
  const call = useRef<RtcCall | null>(null);
  const reqId = useRef<string | null>(null);

  const cleanup = useCallback(() => {
    call.current?.close();
    call.current = null;
    if (sig.current) supabase.removeChannel(sig.current);
    sig.current = null;
    reqId.current = null;
  }, []);

  const finish = useCallback(
    (text: string) => {
      cleanup();
      setState({ ...IDLE, phase: 'result', resultText: text });
      setTimeout(() => setState((s) => (s.phase === 'result' ? IDLE : s)), 4000);
    },
    [cleanup],
  );

  // Abre el canal de señalización y la conexión WebRTC para un rol.
  const connect = useCallback(
    async (req: CamRequest, role: 'requester' | 'target') => {
      const ch = supabase.channel(`cam-${req.id}`, { config: { broadcast: { self: false } } });
      sig.current = ch;
      const send = (event: 'sdp' | 'ice', data: unknown) => ch.send({ type: 'broadcast', event, payload: { data } });
      ch.on('broadcast', { event: 'sdp' }, ({ payload }) => call.current?.handleSignal('sdp', payload.data));
      ch.on('broadcast', { event: 'ice' }, ({ payload }) => call.current?.handleSignal('ice', payload.data));
      await new Promise<void>((res) => ch.subscribe((st) => st === 'SUBSCRIBED' && res()));
      try {
        call.current = await startCall(role, {
          send,
          onLocalStream: (url) => setState((s) => ({ ...s, localUrl: url })),
          onRemoteStream: (url) => setState((s) => ({ ...s, remoteUrl: url })),
          onState: (st) => {
            if (st === 'failed') finish('Se perdió la conexión.');
          },
        });
      } catch (e) {
        finish((e as Error).message);
      }
    },
    [finish],
  );

  // Seguir el estado de la petición en curso (aceptada / colgada / etc.).
  const watch = useCallback(
    (id: string) => {
      const ch = supabase
        .channel(`camwatch-${id}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'camera_requests', filter: `id=eq.${id}` }, (p) => {
          const r = p.new as CamRequest;
          setState((s) => {
            if (!s.req || s.req.id !== id) return s;
            if (r.status === 'accepted' && s.phase === 'outgoing') {
              setState((cur) => ({ ...cur, phase: 'active', secondsLeft: CAMERA_MAX_SECONDS }));
              connect(r, 'requester');
              return { ...s, req: r };
            }
            if (['declined', 'missed', 'cancelled', 'ended'].includes(r.status)) {
              const msg =
                r.status === 'declined'
                  ? `${s.peerName} rechazó el check-in.`
                  : r.status === 'missed'
                    ? `${s.peerName} no contestó. Mira dónde está o llámale.`
                    : 'Check-in terminado.';
              finish(msg);
            }
            return { ...s, req: r };
          });
        })
        .subscribe();
      return ch;
    },
    [connect, finish],
  );
  const watchers = useRef<RealtimeChannel[]>([]);

  // Alguien me pide un check-in (yo soy el target).
  useEffect(() => {
    if (!userId) return;
    const ch = supabase
      .channel(`cam-incoming-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'camera_requests', filter: `target=eq.${userId}` }, (p) => {
        const r = p.new as CamRequest;
        if (r.status !== 'ringing') return;
        setState((s) => (s.phase === 'idle' ? { ...IDLE, phase: 'incoming', req: r, role: 'target', peerName: nameOf(r.requester) } : s));
        const w = watch(r.id);
        watchers.current.push(w);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
      watchers.current.forEach((w) => supabase.removeChannel(w));
      watchers.current = [];
    };
  }, [userId, nameOf, watch]);

  // Yo pido un check-in (soy el requester).
  useEffect(() => {
    starter = async (circleId, target, name) => {
      if (!userId) return;
      setState({ ...IDLE, phase: 'outgoing', role: 'requester', peerName: name });
      const { data, error } = await supabase.rpc('request_camera', { c: circleId, who: target });
      if (error || !data) {
        finish(error?.message ?? 'No se pudo pedir el check-in.');
        return;
      }
      const r = data as CamRequest;
      reqId.current = r.id;
      setState((s) => ({ ...s, req: r }));
      const w = watch(r.id);
      watchers.current.push(w);
    };
    return () => {
      starter = null;
    };
  }, [userId, watch, finish]);

  // Cuenta atrás de 10 minutos.
  useEffect(() => {
    if (state.phase !== 'active') return;
    const t = setInterval(() => {
      setState((s) => {
        if (s.phase !== 'active') return s;
        if (s.secondsLeft <= 1) {
          if (s.req) supabase.rpc('end_camera', { req: s.req.id });
          return s;
        }
        return { ...s, secondsLeft: s.secondsLeft - 1 };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [state.phase]);

  const accept = useCallback(async () => {
    if (!state.req) return;
    await supabase.rpc('answer_camera', { req: state.req.id, accept: true });
    setState((s) => ({ ...s, phase: 'active', secondsLeft: CAMERA_MAX_SECONDS }));
    connect(state.req, 'target');
  }, [state.req, connect]);

  const decline = useCallback(async () => {
    if (!state.req) return;
    await supabase.rpc('answer_camera', { req: state.req.id, accept: false });
    finish('Has rechazado el check-in.');
  }, [state.req, finish]);

  const hangup = useCallback(async () => {
    const id = state.req?.id;
    cleanup();
    setState(IDLE);
    if (id) await supabase.rpc('end_camera', { req: id });
  }, [state.req, cleanup]);

  const toggleMute = useCallback(() => {
    setState((s) => {
      call.current?.toggleMute(!s.muted);
      return { ...s, muted: !s.muted };
    });
  }, []);
  const switchCamera = useCallback(() => call.current?.switchCamera(), []);

  useEffect(() => () => cleanup(), [cleanup]);

  return { state, accept, decline, hangup, toggleMute, switchCamera };
}
