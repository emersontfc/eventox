'use client';

import React, { useEffect, useState } from 'react';
import { Music2, X, ChevronUp, ChevronDown, CheckCircle2, ExternalLink } from 'lucide-react';
import { parseMusicEmbed, EmbedInfo } from '../lib/music-embed';

export interface PlayingSong {
  id?: number;
  title: string;
  artist?: string;
  url?: string;
  status?: string;
}

interface EmbeddedMusicPlayerProps {
  song: PlayingSong | null;
  onClose: () => void;
  onMarkPlayed?: () => void;
  isPlayed?: boolean;
  mode?: 'docked' | 'inline' | 'modal';
}

export default function EmbeddedMusicPlayer({
  song,
  onClose,
  onMarkPlayed,
  isPlayed = false,
  mode = 'docked',
}: EmbeddedMusicPlayerProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [resolvedEmbed, setResolvedEmbed] = useState<EmbedInfo | null>(null);
  const [resolving, setResolving] = useState(false);

  const directEmbed: EmbedInfo | null = song ? parseMusicEmbed(song.url) : null;

  useEffect(() => {
    setResolvedEmbed(null);
    if (!song || directEmbed) {
      setResolving(false);
      return;
    }

    const query = `${song.title} ${song.artist || ''}`.trim();
    if (query.length < 2) return;

    let cancelled = false;
    setResolving(true);
    fetch(`/api/music/resolve?q=${encodeURIComponent(query)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw: unknown) => {
        if (cancelled) return;
        const data = raw as { type?: EmbedInfo['type']; embedUrl?: string; sourceLabel?: string } | null;
        if (data?.embedUrl && data.type) {
          setResolvedEmbed({
            type: data.type,
            embedUrl: data.embedUrl,
            sourceLabel: data.sourceLabel || 'YouTube',
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setResolving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [song?.id, song?.title, song?.artist, song?.url, directEmbed]);

  if (!song) return null;

  const embedInfo: EmbedInfo | null = directEmbed || resolvedEmbed;
  const fallbackSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.title} ${song.artist || ''}`.trim())}`;

  // INLINE MODE: Mounted directly into the container
  if (mode === 'inline') {
    return (
      <div className="w-full overflow-hidden rounded-2xl border border-amber-500/30 bg-neutral-950/90 shadow-2xl p-4 backdrop-blur-md">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <Music2 className="h-5 w-5 animate-pulse" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-white tracking-wide">{song.title}</h4>
              <p className="text-xs text-amber-200/70">{song.artist || 'Música da Celebração'} · <span className="text-amber-400 font-medium">{embedInfo?.sourceLabel || (resolving ? 'A localizar…' : 'YouTube')}</span></p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white transition"
            title="Fechar leitor"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-3 overflow-hidden rounded-xl bg-black">
          {!embedInfo ? (
            <div className="p-6 text-center text-xs text-neutral-300 space-y-2">
              <p>{resolving ? 'A localizar vídeo disponível…' : 'Não foi possível incorporar o vídeo automaticamente.'}</p>
              {!resolving && (
                <a
                  href={fallbackSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-amber-400 underline"
                >
                  <ExternalLink size={13} /> Abrir no YouTube
                </a>
              )}
            </div>
          ) : embedInfo.type === 'audio' ? (
            <div className="p-4">
              <audio controls autoPlay src={embedInfo.embedUrl} className="w-full" />
            </div>
          ) : (
            <div className="relative aspect-video w-full">
              <iframe
                src={embedInfo.embedUrl}
                title={song.title}
                className="absolute inset-0 h-full w-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  // DOCKED MODE: Compact corner mini-player so DJ/staff can still see & click all commands
  return (
    <div className="fixed bottom-4 right-4 z-40 w-[min(360px,calc(100vw-2rem))] transition-all duration-300 ease-in-out">
      <div className="overflow-hidden rounded-2xl border border-amber-500/40 bg-neutral-950/95 shadow-2xl shadow-black/80 backdrop-blur-xl">
        {/* Top bar with track info and quick controls */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 bg-gradient-to-r from-neutral-900 via-neutral-950 to-neutral-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500/30 to-amber-700/20 border border-amber-500/40 text-amber-300">
              <Music2 className="h-4 w-4" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-bold uppercase tracking-wider text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20 shrink-0">
                  {embedInfo?.sourceLabel || (resolving ? 'A procurar' : 'YouTube')}
                </span>
                <h4 className="text-xs sm:text-sm font-bold text-white truncate">{song.title}</h4>
              </div>
              <p className="text-[11px] text-neutral-400 truncate">{song.artist || 'Banda Sonora Oficial'}</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onMarkPlayed && (
              <button
                type="button"
                onClick={onMarkPlayed}
                className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold border transition cursor-pointer ${
                  isPlayed
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/5 text-neutral-200 hover:bg-emerald-500/20 hover:text-emerald-300 border-white/15'
                }`}
                title="Marcar música como tocada"
              >
                <CheckCircle2 size={13} />
                <span className="hidden sm:inline">{isPlayed ? 'Tocada' : 'Marcar tocada'}</span>
              </button>
            )}
            {embedInfo && embedInfo.type !== 'audio' && (
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition cursor-pointer"
                title={isExpanded ? 'Minimizar vídeo (continua a tocar)' : 'Expandir vídeo'}
              >
                {isExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            )}

            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white transition cursor-pointer"
              title="Parar e fechar música"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Expandable Player Stage (compact height so it never blocks controls) */}
        <div className={isExpanded ? 'border-t border-white/10 bg-black' : 'h-0 overflow-hidden'}>
          {!embedInfo ? (
            <div className="p-4 text-center text-xs text-neutral-300 space-y-2">
              <p>{resolving ? 'A localizar vídeo disponível…' : 'Vídeo indisponível para incorporação direta.'}</p>
              {!resolving && (
                <a
                  href={fallbackSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-amber-400 underline"
                >
                  <ExternalLink size={13} /> Abrir no YouTube
                </a>
              )}
            </div>
          ) : embedInfo.type === 'audio' ? (
            <div className="p-2.5 space-y-1.5">
              <audio key={embedInfo.embedUrl} controls autoPlay src={embedInfo.embedUrl} className="w-full h-9" />
              <div className="flex justify-end">
                <a
                  href={fallbackSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] text-amber-300/80 hover:text-amber-300"
                >
                  <ExternalLink size={11} /> Abrir versão completa no YouTube
                </a>
              </div>
            </div>
          ) : embedInfo.type === 'spotify' ? (
            <div className="p-2">
              <iframe
                key={embedInfo.embedUrl}
                src={embedInfo.embedUrl}
                title={song.title}
                className="w-full rounded-xl border-0"
                height="152"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
              />
            </div>
          ) : (
            <div className="relative aspect-video w-full max-h-[190px]">
              <iframe
                key={embedInfo.embedUrl}
                src={embedInfo.embedUrl}
                title={song.title}
                className="absolute inset-0 h-full w-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
