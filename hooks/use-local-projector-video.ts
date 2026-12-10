import { useEffect, useRef, useState } from 'react';
import { localVideoChannel, type LocalVideoCommand, type LocalVideoReport } from '@/lib/local-video';

type Clip = { index: number; url: string; startedAt: string };
type Playlist = { id: string; files: File[]; clip: Clip };

export function useLocalProjectorVideo(slug: string, session: string, emergency: boolean) {
  const [clip, setClip] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const current = useRef<Playlist | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const alert = useRef(emergency);
  alert.current = emergency;

  function report(message: LocalVideoReport) {
    channel.current?.postMessage(message);
  }

  function finish(type: 'ended' | 'stopped' | 'error', message?: string) {
    const run = current.current;
    if (!run) return;
    current.current = null;
    video.current?.pause();
    URL.revokeObjectURL(run.clip.url);
    setClip(null);
    setPlaying(false);
    setBlocked(false);
    report({ type, id: run.id, index: run.clip.index, message });
  }

  function startClip(id: string, files: File[], index: number) {
    if (current.current) URL.revokeObjectURL(current.current.clip.url);
    const next = { index, url: URL.createObjectURL(files[index]), startedAt: new Date().toISOString() };
    current.current = { id, files, clip: next };
    setBlocked(false);
    setClip(next);
    report({ type: 'loading', id, index });
  }

  function advance(failure?: string) {
    const run = current.current;
    if (!run) return;
    const index = run.clip.index + 1;
    if (index >= run.files.length) {
      finish(failure ? 'error' : 'ended', failure);
      return;
    }
    if (failure) report({ type: 'skipped', id: run.id, index: run.clip.index, message: failure });
    startClip(run.id, run.files, index);
  }

  useEffect(() => {
    if (!slug || !session || typeof BroadcastChannel === 'undefined') return;
    const link = localVideoChannel(slug, session);
    channel.current = link;
    const ready = () => link.postMessage({ type: 'ready' } satisfies LocalVideoReport);
    const offline = () => link.postMessage({ type: 'offline' } satisfies LocalVideoReport);

    link.onmessage = ({ data }: MessageEvent<LocalVideoCommand>) => {
      if (data?.type === 'stop' && current.current?.id === data.id) finish('stopped');
      if (data?.type === 'skip' && current.current?.id === data.id) advance();
      if (data?.type !== 'play' || typeof data.id !== 'string' || !Array.isArray(data.files) ||
        !data.files.length || !data.files.every(file => file instanceof File)) return;

      if (alert.current) {
        report({ type: 'error', id: data.id, index: 0, message: 'O projetor está a mostrar um aviso de emergência.' });
        return;
      }
      if (current.current) finish('stopped');
      startClip(data.id, data.files, 0);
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
    if (emergency) finish('error', 'Playlist interrompida para apresentar o aviso de emergência.');
  }, [emergency]);

  function onError(expected: Clip) {
    const run = current.current;
    if (run?.clip !== expected) return;
    advance(`Falha ao reproduzir «${run.files[expected.index].name}». Tenta MP4 (H.264/AAC) ou WebM.`);
  }

  async function play() {
    const run = current.current;
    const player = video.current;
    if (!run || !player) return;
    try {
      await player.play();
    } catch (error) {
      if (current.current !== run) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setBlocked(true);
        report({ type: 'blocked', id: run.id, index: run.clip.index });
      } else {
        onError(run.clip);
      }
    }
  }

  useEffect(() => { if (clip) void play(); }, [clip]);

  function onPlaying(expected: Clip) {
    const run = current.current;
    if (run?.clip !== expected) return;
    setPlaying(true);
    setBlocked(false);
    report({ type: 'playing', id: run.id, index: expected.index });
  }

  function onEnded(expected: Clip) {
    if (current.current?.clip === expected) advance();
  }

  return { clip, playing, blocked, video, play, onPlaying, onEnded, onError };
}
