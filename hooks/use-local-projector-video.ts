import { useEffect, useRef, useState } from 'react';
import { localVideoChannel, type LocalVideoCommand, type LocalVideoReport } from '@/lib/local-video';

type Clip = { id: string; url: string; startedAt: string };

export function useLocalProjectorVideo(slug: string, session: string, emergency: boolean) {
  const [clip, setClip] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const current = useRef<Clip | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const alert = useRef(emergency);
  alert.current = emergency;

  function report(message: LocalVideoReport) {
    channel.current?.postMessage(message);
  }

  function finish(type: 'ended' | 'stopped' | 'error', message?: string, id = current.current?.id) {
    if (!id || current.current?.id !== id) return;
    video.current?.pause();
    URL.revokeObjectURL(current.current.url);
    current.current = null;
    setClip(null);
    setPlaying(false);
    setBlocked(false);
    report({ type, id, message });
  }

  useEffect(() => {
    if (!slug || !session || typeof BroadcastChannel === 'undefined') return;
    const link = localVideoChannel(slug, session);
    channel.current = link;
    const ready = () => link.postMessage({ type: 'ready' } satisfies LocalVideoReport);
    const offline = () => link.postMessage({ type: 'offline' } satisfies LocalVideoReport);

    link.onmessage = ({ data }: MessageEvent<LocalVideoCommand>) => {
      if (data?.type === 'stop') {
        finish('stopped', undefined, data.id);
      } else if (data?.type === 'play' && typeof data.id === 'string' && data.file instanceof File) {
        if (alert.current) {
          report({ type: 'error', id: data.id, message: 'O projetor está a mostrar um aviso de emergência.' });
          return;
        }
        if (current.current) finish('stopped');
        const next = { id: data.id, url: URL.createObjectURL(data.file), startedAt: new Date().toISOString() };
        current.current = next;
        setClip(next);
      }
    };

    ready();
    window.addEventListener('pageshow', ready);
    window.addEventListener('pagehide', offline);
    return () => {
      window.removeEventListener('pageshow', ready);
      window.removeEventListener('pagehide', offline);
      finish('stopped');
      offline();
      link.close();
      channel.current = null;
    };
  }, [slug, session]);

  useEffect(() => {
    if (emergency) finish('error', 'Vídeo retirado para apresentar o aviso de emergência.');
  }, [emergency]);

  async function play() {
    const id = current.current?.id;
    const player = video.current;
    if (!id || !player) return;
    try {
      await player.play();
    } catch (error) {
      if (current.current?.id !== id) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setBlocked(true);
        report({ type: 'blocked', id });
      } else {
        finish('error', 'Este navegador não conseguiu reproduzir o ficheiro. Tenta MP4 (H.264/AAC) ou WebM.', id);
      }
    }
  }

  useEffect(() => { if (clip) void play(); }, [clip]);

  function onPlaying() {
    if (!current.current) return;
    setPlaying(true);
    setBlocked(false);
    report({ type: 'playing', id: current.current.id });
  }

  return { clip, playing, blocked, video, play, onPlaying, finish };
}
