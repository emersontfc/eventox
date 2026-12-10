'use client';

import { useEffect, useRef, useState } from 'react';
import { cameraEndpoint, cameraRequest, CameraRequestError, cameraRtcConfig, prepareCameraDescription, type CameraCaption } from '@/lib/live-camera';
import styles from './live-camera.module.css';

export default function CameraLiveViewer({ slug, token }: { slug: string; token?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [caption, setCaption] = useState<CameraCaption | null>(null);
  const [playing, setPlaying] = useState(false);
  const [directLan, setDirectLan] = useState(false);
  const [relayed, setRelayed] = useState(false);
  const [message, setMessage] = useState('A ligar à câmara…');

  useEffect(() => {
    const controller = new AbortController();
    const options = { token, signal: controller.signal };
    const viewer = crypto.randomUUID();
    let peer: RTCPeerConnection | null = null;
    let session: string | null = null;
    let started = 0;
    let relay = false;
    let lan = false;
    let retryAt = 0;
    let sequence = 0;
    let shownCaption: string | null = null;
    let expires: number;
    let timer: number;
    let frameTimer: number;
    let lastFrameAt = 0;

    function closePeer() {
      peer?.close();
      peer = null;
      if (video.current) video.current.srcObject = null;
      setPlaying(false);
    }

    async function receiveFrame(cameraSession: string) {
      if (controller.signal.aborted || session !== cameraSession || !relay) return;
      try {
        const response = await fetch(`${cameraEndpoint(slug)}?after=${sequence}`, {
          cache: 'no-store', signal: controller.signal, headers: {
            'X-Camera-Session': cameraSession, ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (response.status === 200) {
          const frame = await createImageBitmap(await response.blob());
          if (!controller.signal.aborted && session === cameraSession && canvas.current) {
            const target = canvas.current;
            if (target.width !== frame.width || target.height !== frame.height) {
              target.width = frame.width;
              target.height = frame.height;
            }
            target.getContext('2d')?.drawImage(frame, 0, 0);
            sequence = Number(response.headers.get('X-Camera-Frame')) || sequence;
            lastFrameAt = Date.now();
            setPlaying(true);
          }
          frame.close();
        }
      } catch {}
      if (controller.signal.aborted || session !== cameraSession || !relay) return;
      if (Date.now() - lastFrameAt > 3000) setPlaying(false);
      frameTimer = window.setTimeout(() => void receiveFrame(cameraSession), 90);
    }

    function useRelay() {
      if (!session || relay) return;
      closePeer();
      if (lan) {
        retryAt = Date.now() + 2500;
        setMessage('Sem ligação direta. Confirma que os dois dispositivos estão na mesma rede e que o Wi-Fi permite comunicação entre eles.');
        return;
      }
      relay = true;
      setRelayed(true);
      setMessage('A receber imagem pelo servidor…');
      void receiveFrame(session);
    }

    async function receive() {
      try {
        const state = await cameraRequest(slug, { action: 'viewer', viewer, session, relay }, options);
        if (controller.signal.aborted) return;
        if (state.caption?.id !== shownCaption || (!state.caption && shownCaption)) {
          shownCaption = state.caption?.id ?? null;
          window.clearTimeout(expires);
          setCaption(state.caption);
          if (state.caption) expires = window.setTimeout(() => setCaption(null), Math.max(0, state.caption.expiresAt - state.now));
        }

        if (state.session !== session) {
          session = state.session;
          lan = state.lan === true;
          setDirectLan(lan);
          retryAt = 0;
          setMessage('A ligar à câmara…');
          closePeer();
          relay = false;
          sequence = 0;
          setRelayed(false);
          window.clearTimeout(frameTimer);
          started = Date.now();
        }

        if (session && !relay && !peer && Date.now() >= retryAt) {
          if (typeof RTCPeerConnection === 'undefined') {
            useRelay();
          } else {
            started = Date.now();
            const connection = new RTCPeerConnection(cameraRtcConfig(lan));
            peer = connection;
            connection.addTransceiver('video', { direction: 'recvonly' });
            connection.ontrack = event => {
              if (video.current && !controller.signal.aborted) {
                video.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
                void video.current.play().catch(() => {});
              }
            };
            const offer = await prepareCameraDescription(connection, 'offer');
            if (controller.signal.aborted) return;
            if (/a=candidate:/m.test(offer.sdp)) {
              const joined = await cameraRequest(slug, { action: 'offer', viewer, session, offer }, options);
              if (joined.session !== session) closePeer();
            } else {
              useRelay();
            }
          }
        } else if (peer && state.answer && !peer.remoteDescription) {
          await peer.setRemoteDescription(state.answer);
        }
        if (peer && (peer.connectionState === 'failed' ||
          (Date.now() - started > 6500 && (!video.current || video.current.readyState < 2)))) useRelay();
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (!relay) closePeer();
        setCaption(null);
        shownCaption = null;
        setMessage(failure instanceof Error ? failure.message : 'Sem ligação à câmara.');
        if (failure instanceof CameraRequestError && failure.status === 403) return;
        if (!relay && session) useRelay();
      }
      if (!controller.signal.aborted) timer = window.setTimeout(receive, 450);
    }

    void receive();
    return () => {
      controller.abort();
      peer?.close();
      window.clearTimeout(timer);
      window.clearTimeout(expires);
      window.clearTimeout(frameTimer);
    };
  }, [slug, token]);

  return (
    <div className={styles.feed}>
      <video ref={video} autoPlay muted playsInline aria-label="Vídeo da câmara em direto"
        data-playing={playing && !relayed} onPlaying={() => { if (!relayed) setPlaying(true); }} />
      <canvas ref={canvas} aria-label="Vídeo retransmitido em direto" data-playing={playing && relayed} />
      {!playing && <p className={styles.connecting} role="status">{message}</p>}
      {playing && <span className={styles.liveBadge}>{directLan ? 'Em direto · LAN' : relayed ? 'Em direto · servidor' : 'Em direto'}</span>}
      {caption && (
        <div className={styles.lowerThird} key={caption.id}>
          <strong>{caption.name}</strong>
          {caption.description && <span>{caption.description}</span>}
        </div>
      )}
    </div>
  );
}
