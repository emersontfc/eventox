'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Film, Play, Square } from 'lucide-react';
import { localVideoChannel, type LocalVideoCommand, type LocalVideoReport } from '@/lib/local-video';

type Phase = 'offline' | 'connecting' | 'ready' | 'loading' | 'playing' | 'blocked';

export default function LocalVideoStudio({ slug, projectorPath, emergency }: {
  slug: string;
  projectorPath: string | null;
  emergency: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>('offline');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const screen = useRef<Window | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const current = useRef<string | null>(null);
  const running = phase === 'loading' || phase === 'playing' || phase === 'blocked';

  function stop() {
    if (current.current) channel.current?.postMessage({ type: 'stop', id: current.current } satisfies LocalVideoCommand);
  }

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!screen.current?.closed) return;
      screen.current = null;
      channel.current?.close();
      channel.current = null;
      current.current = null;
      setPhase('offline');
    }, 1000);
    return () => {
      window.clearInterval(timer);
      stop();
      channel.current?.close();
    };
  }, []);

  function openScreen() {
    setError('');
    setNotice('');
    if (screen.current && !screen.current.closed) {
      screen.current.focus();
      return;
    }
    if (typeof BroadcastChannel === 'undefined' || !globalThis.crypto?.randomUUID) {
      setError('Usa um navegador atualizado e uma ligação HTTPS para abrir o ecrã local.');
      return;
    }

    const session = crypto.randomUUID();
    const url = new URL(projectorPath ?? `/${encodeURIComponent(slug)}/screen`, window.location.origin);
    const params = new URLSearchParams(url.hash.slice(1));
    params.set('video-local', session);
    url.hash = params.toString();
    channel.current?.close();
    const link = localVideoChannel(slug, session);
    channel.current = link;
    link.onmessage = ({ data }: MessageEvent<LocalVideoReport>) => {
      if (data?.type === 'ready' || data?.type === 'offline') {
        current.current = null;
        setPhase(data.type === 'ready' ? 'ready' : 'connecting');
        return;
      }
      if (!data || !('id' in data) || data.id !== current.current) return;
      if (data.type === 'playing' || data.type === 'blocked') {
        setPhase(data.type);
      } else {
        current.current = null;
        setPhase('ready');
        if (data.type === 'error') setError(data.message || 'Não foi possível reproduzir o vídeo.');
        else setNotice('O ecrã regressou à cena online.');
      }
    };

    screen.current = window.open(url.href, '_blank');
    if (!screen.current) {
      link.close();
      channel.current = null;
      setPhase('offline');
      setError('O navegador bloqueou a janela. Autoriza janelas deste site e tenta novamente.');
      return;
    }
    setPhase('connecting');
  }

  function send() {
    if (!file || phase !== 'ready' || !channel.current || emergency) return;
    setError('');
    setNotice('');
    const id = crypto.randomUUID();
    try {
      channel.current.postMessage({ type: 'play', id, file } satisfies LocalVideoCommand);
      current.current = id;
      setPhase('loading');
    } catch {
      setError('Não foi possível abrir o ficheiro no ecrã local. Seleciona-o novamente.');
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-4" aria-labelledby="local-video-heading">
      <div className="space-y-1">
        <h2 id="local-video-heading" className="flex items-center gap-2 text-lg font-bold"><Film size={20} aria-hidden="true" /> Vídeo local</h2>
        <p className="text-sm text-slate-300">Abre o ecrã neste computador, move a janela para o projetor e carrega em F. Depois escolhe o ficheiro e envia-o para o ar.</p>
      </div>
      <button className="studio-control" type="button" onClick={openScreen}>
        <ExternalLink size={16} aria-hidden="true" /> {phase === 'offline' ? 'Abrir ecrã local' : 'Focar ecrã local'}
      </button>
      <label className="grid gap-2 text-sm max-w-xl">
        Ficheiro de vídeo
        <input type="file" accept="video/*,.mp4,.webm,.mov,.m4v" disabled={running} onChange={event => {
          setFile(event.target.files?.[0] ?? null);
          setNotice('');
          setError('');
        }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="studio-control studio-accent" type="button" disabled={!file || phase !== 'ready' || emergency} onClick={send}>
          <Play size={16} aria-hidden="true" /> Enviar vídeo para o ar
        </button>
        {running && <button className="studio-control" type="button" onClick={stop}>
          <Square size={16} aria-hidden="true" /> Parar e voltar à cena
        </button>}
      </div>
      <p role="status" className="text-sm text-slate-300">
        {notice || (emergency ? 'Aviso de emergência ativo.' : ({
          offline: 'Ecrã local fechado.',
          connecting: 'À espera do ecrã local.',
          ready: 'Ecrã local pronto.',
          loading: 'A abrir o vídeo.',
          playing: 'Vídeo local no ar.',
          blocked: 'Carrega em «Reproduzir com som» na janela do projetor.',
        })[phase])}
      </p>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </section>
  );
}
