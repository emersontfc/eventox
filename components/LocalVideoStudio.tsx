'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Film, Play, SkipForward, Square, X } from 'lucide-react';
import { localVideoChannel, type LocalVideoCommand, type LocalVideoReport } from '@/lib/local-video';

type Phase = 'offline' | 'connecting' | 'ready' | 'loading' | 'playing' | 'blocked';

export default function LocalVideoStudio({ slug, projectorPath, emergency }: {
  slug: string;
  projectorPath: string | null;
  emergency: boolean;
}) {
  const [files, setFiles] = useState<{ id: string; file: File }[]>([]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('offline');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const screen = useRef<Window | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const current = useRef<string | null>(null);
  const running = phase === 'loading' || phase === 'playing' || phase === 'blocked';

  function control(type: 'stop' | 'skip') {
    if (current.current) channel.current?.postMessage({ type, id: current.current } satisfies LocalVideoCommand);
  }

  function move(position: number, direction: -1 | 1) {
    setFiles(previous => {
      const next = [...previous];
      const target = position + direction;
      if (target < 0 || target >= next.length) return previous;
      [next[position], next[target]] = [next[target], next[position]];
      return next;
    });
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
      if (data.type === 'loading' || data.type === 'playing' || data.type === 'blocked') {
        setIndex(data.index);
        setPhase(data.type);
      } else if (data.type === 'skipped') {
        setError(data.message || 'O ficheiro não abriu. A passar ao próximo vídeo.');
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
    if (!files.length || phase !== 'ready' || !channel.current || emergency) return;
    setError('');
    setNotice('');
    const id = crypto.randomUUID();
    try {
      channel.current.postMessage({ type: 'play', id, files: files.map(entry => entry.file) } satisfies LocalVideoCommand);
      current.current = id;
      setIndex(0);
      setPhase('loading');
    } catch {
      setError('Não foi possível abrir o ficheiro no ecrã local. Seleciona-o novamente.');
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-4" aria-labelledby="local-video-heading">
      <div className="space-y-1">
        <h2 id="local-video-heading" className="flex items-center gap-2 text-lg font-bold"><Film size={20} aria-hidden="true" /> Vídeo local</h2>
        <p className="text-sm text-slate-300">Abre o ecrã neste computador, move a janela para o projetor e carrega em F. Adiciona os vídeos, organiza a ordem e envia a playlist para o ar.</p>
      </div>
      <button className="studio-control" type="button" onClick={openScreen}>
        <ExternalLink size={16} aria-hidden="true" /> {phase === 'offline' ? 'Abrir ecrã local' : 'Focar ecrã local'}
      </button>
      <label className="grid gap-2 text-sm max-w-xl">
        Adicionar vídeos
        <input type="file" multiple accept="video/*,.mp4,.webm,.mov,.m4v" disabled={running} onChange={event => {
          const selected = Array.from(event.target.files ?? []);
          setFiles(previous => [...previous, ...selected.map(file => ({ id: crypto.randomUUID(), file }))]);
          event.target.value = '';
          setNotice('');
          setError('');
        }} />
      </label>
      {files.length > 0 && (
        <ol aria-label="Ordem da playlist" className="grid gap-1 max-w-2xl text-sm">
          {files.map(({ id, file }, position) => (
            <li key={id} aria-current={running && index === position ? 'true' : undefined}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-1 aria-current:border-teal-400">
              <span className="min-w-0 grow break-words">{file.name}</span>
              <button className="studio-control" type="button" aria-label={`Subir ${file.name}`}
                disabled={running || position === 0} onClick={() => move(position, -1)}><ArrowUp size={14} /></button>
              <button className="studio-control" type="button" aria-label={`Descer ${file.name}`}
                disabled={running || position === files.length - 1} onClick={() => move(position, 1)}><ArrowDown size={14} /></button>
              <button className="studio-control" type="button" aria-label={`Retirar ${file.name}`}
                disabled={running} onClick={() => setFiles(previous => previous.filter(entry => entry.id !== id))}><X size={14} /></button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="studio-control studio-accent" type="button" disabled={!files.length || phase !== 'ready' || emergency} onClick={send}>
          <Play size={16} aria-hidden="true" /> Enviar playlist para o ar
        </button>
        {running && <>
          {index + 1 < files.length && <button className="studio-control" type="button" onClick={() => control('skip')}>
            <SkipForward size={16} aria-hidden="true" /> Saltar vídeo
          </button>}
          <button className="studio-control" type="button" onClick={() => control('stop')}>
            <Square size={16} aria-hidden="true" /> Parar e voltar à cena
          </button>
        </>}
      </div>
      <p role="status" className="text-sm text-slate-300">
        {notice || (emergency ? 'Aviso de emergência ativo.' : ({
          offline: 'Ecrã local fechado.',
          connecting: 'À espera do ecrã local.',
          ready: 'Ecrã local pronto.',
          loading: `A abrir vídeo ${index + 1} de ${files.length}.`,
          playing: `Vídeo ${index + 1} de ${files.length} no ar.`,
          blocked: 'Carrega em «Reproduzir com som» na janela do projetor.',
        })[phase])}
      </p>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </section>
  );
}
