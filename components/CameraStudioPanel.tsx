'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Send, Square, Video } from 'lucide-react';
import { cameraEndpoint, cameraRequest, cameraRtcConfig, prepareCameraDescription, type CameraSignal } from '@/lib/live-camera';
import styles from './live-camera.module.css';

type PeerSlot = { version: string; peer: RTCPeerConnection };

export default function CameraStudioPanel({ slug, captionTable }: { slug: string; captionTable?: { name: string } | null }) {
  const video = useRef<HTMLVideoElement>(null);
  const media = useRef<MediaStream | null>(null);
  const current = useRef<string | null>(null);
  const alive = useRef(true);
  const [preview, setPreview] = useState<MediaStream | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [lan, setLan] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (captionTable) {
      setName('');
      setDescription(captionTable.name.slice(0, 100));
    }
  }, [captionTable]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      media.current?.getTracks().forEach(track => track.stop());
      media.current = null;
      if (current.current) void cameraRequest(slug, { action: 'stop', session: current.current }, { keepalive: true }).catch(() => {});
      current.current = null;
    };
  }, [slug]);

  useEffect(() => {
    if (video.current) video.current.srcObject = preview;
  }, [preview]);

  useEffect(() => {
    if (!session || !preview) return;

    const controller = new AbortController();
    const peers = new Map<string, PeerSlot>();
    let timer: number;
    let failures = 0;

    let relayTimer: number;
    let relaying = false;
    let relayVideo: HTMLVideoElement | undefined;
    let relayCanvas: HTMLCanvasElement | undefined;

    async function relay() {
      if (!relaying || controller.signal.aborted || !session) return;
      const source = relayVideo;
      if (source && source.readyState >= 2 && source.videoWidth && source.videoHeight) {
        relayCanvas ??= document.createElement('canvas');
        const scale = Math.min(1, 640 / source.videoWidth, 480 / source.videoHeight);
        const width = Math.round(source.videoWidth * scale);
        const height = Math.round(source.videoHeight * scale);
        if (relayCanvas.width !== width || relayCanvas.height !== height) {
          relayCanvas.width = width;
          relayCanvas.height = height;
        }
        relayCanvas.getContext('2d')?.drawImage(source, 0, 0, width, height);
        const frame = await new Promise<Blob | null>(resolve => relayCanvas?.toBlob(resolve, 'image/jpeg', .68));
        if (frame && !controller.signal.aborted && relaying) {
          await fetch(cameraEndpoint(slug), {
            method: 'PUT', signal: controller.signal, body: frame,
            headers: { 'Content-Type': 'image/jpeg', 'X-Camera-Session': session },
          }).catch(() => {});
        }
      }
      if (relaying && !controller.signal.aborted) relayTimer = window.setTimeout(relay, 90);
    }

    function setRelay(enabled: boolean) {
      if (relaying === enabled) return;
      relaying = enabled;
      window.clearTimeout(relayTimer);
      if (!enabled) {
        if (relayVideo) relayVideo.srcObject = null;
        relayVideo = undefined;
        return;
      }
      relayVideo = document.createElement('video');
      relayVideo.muted = true;
      relayVideo.playsInline = true;
      relayVideo.srcObject = preview;
      void relayVideo.play().catch(() => {});
      void relay();
    }

    async function answer(signal: CameraSignal) {
      const peer = new RTCPeerConnection(cameraRtcConfig(lan));
      peers.get(signal.viewer)?.peer.close();
      peers.set(signal.viewer, { version: signal.version, peer });

      try {
        if (!session || !preview) return;
        for (const track of preview.getVideoTracks()) peer.addTrack(track, preview);
        await peer.setRemoteDescription(signal.offer);
        const result = await prepareCameraDescription(peer, 'answer');
        if (controller.signal.aborted) return;
        await cameraRequest(slug, {
          action: 'answer', session, viewer: signal.viewer, version: signal.version, answer: result,
        }, { signal: controller.signal });
      } catch {
        peer.close();
        if (peers.get(signal.viewer)?.peer === peer) peers.delete(signal.viewer);
      }
    }

    async function poll() {
      if (!preview?.getVideoTracks().some(track => track.readyState === 'live')) {
        if (current.current) await cameraRequest(slug, { action: 'stop', session: current.current }).catch(() => {});
        if (controller.signal.aborted) return;
        current.current = null;
        setSession(null);
        setPreview(null);
        setError('A câmara foi desligada.');
        return;
      }

      try {
        const state = await cameraRequest(slug, { action: 'poll', session }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        failures = 0;
        setRelay(!lan && state.relay === true);
        const viewers = state.viewers ?? [];
        for (const [id, entry] of peers) {
          if (!viewers.some(viewer => viewer.viewer === id)) {
            entry.peer.close();
            peers.delete(id);
          }
        }
        for (const viewer of viewers) {
          if (peers.get(viewer.viewer)?.version !== viewer.version) void answer(viewer);
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (++failures >= 3) {
          current.current = null;
          setSession(null);
          setError(failure instanceof Error ? failure.message : 'A transmissão terminou.');
          return;
        }
      }

      if (!controller.signal.aborted) timer = window.setTimeout(poll, 650);
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      setRelay(false);
      for (const { peer } of peers.values()) peer.close();
    };
  }, [session, preview, slug, lan]);

  async function openCamera() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('A câmara precisa de um navegador compatível e de uma ligação HTTPS.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      if (!alive.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      media.current = stream;
      setPreview(stream);
    } catch (failure) {
      if (alive.current) setError(failure instanceof DOMException
        ? 'Autoriza o acesso à câmara no navegador e confirma que está ligada.'
        : failure instanceof Error ? failure.message : 'Não foi possível abrir a câmara.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function start() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const state = await cameraRequest(slug, { action: 'start', lan });
      if (!alive.current) {
        if (state.session) void cameraRequest(slug, { action: 'stop', session: state.session }, { keepalive: true }).catch(() => {});
        return;
      }
      current.current = state.session;
      setSession(state.session);
      setNotice('Câmara enviada para o projetor.');
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : 'Não foi possível iniciar a transmissão.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function stop(disconnect = false) {
    setBusy(true);
    setError('');
    try {
      if (current.current) await cameraRequest(slug, { action: 'stop', session: current.current });
      current.current = null;
      setSession(null);
      setNotice('A câmara saiu do ar.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível terminar a transmissão.');
    } finally {
      if (disconnect) {
        media.current?.getTracks().forEach(track => track.stop());
        media.current = null;
        setPreview(null);
      }
      setBusy(false);
    }
  }

  async function sendCaption(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      await cameraRequest(slug, { action: event ? 'caption' : 'clear', session, name, description });
      setNotice(event ? 'Identificação enviada por 10 segundos.' : 'Identificação retirada.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível mostrar a identificação.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.studio} aria-label="Câmara Live">
      <div className={styles.heading}><Video size={22} aria-hidden="true" /><h2>Câmara Live</h2>
        {session && <span role="status">Câmara no ar</span>}
      </div>
      <p>Liga este dispositivo e o computador do projetor à mesma rede para usar o modo LAN.</p>
      <label>
        Ligação
        <select value={lan ? 'lan' : 'internet'} disabled={busy || !!session} onChange={event => setLan(event.target.value === 'lan')}>
          <option value="lan">LAN · vídeo direto</option>
          <option value="internet">Internet · pode usar o servidor</option>
        </select>
      </label>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      <div className={styles.workspace}>
        <div>
          <div className={styles.preview}>
            {preview ? <video ref={video} autoPlay muted playsInline aria-label="Prévia da câmara" /> :
              <div><Camera size={28} aria-hidden="true" /><p>A prévia aparece aqui.</p></div>}
          </div>
          <div className={styles.actions}>
            {!preview ? <button type="button" disabled={busy} onClick={() => void openCamera()}>Abrir câmara</button> : (
              <>
                {!session && <button type="button" disabled={busy} onClick={() => void start()}>Enviar câmara para o ar</button>}
                {session && <button type="button" disabled={busy} onClick={() => void stop()}><Square size={15} /> Retirar do ar</button>}
                <button type="button" disabled={busy} onClick={() => void stop(true)}>Desligar câmara</button>
              </>
            )}
          </div>
        </div>
        <form className={styles.editor} onSubmit={sendCaption}>
          <h3>Identificação no ecrã</h3>
          <label>Nome no ecrã<input value={name} maxLength={80} required onChange={event => setName(event.target.value)} /></label>
          <label>Cargo ou descrição <input value={description} maxLength={100} onChange={event => setDescription(event.target.value)} /></label>
          <div className={styles.actions}>
            <button type="submit" disabled={busy || !session || !name.trim()}><Send size={16} /> Mostrar por 10 segundos</button>
            <button type="button" disabled={busy || !session} onClick={() => void sendCaption()}>Retirar identificação</button>
          </div>
        </form>
      </div>
    </section>
  );
}
