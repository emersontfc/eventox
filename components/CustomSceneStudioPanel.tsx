'use client';

import React, { useEffect, useState } from 'react';
import {
  Clock, Play, Pause, RotateCcw, Radio, Sparkles, ImagePlus, Trash2, CheckCircle2, Palette, LayoutTemplate,
} from 'lucide-react';
import {
  CUSTOM_COUNTDOWN_PRESETS,
  CUSTOM_SCENE_PALETTES,
  CUSTOM_STAGE_PRESETS,
  DEFAULT_CUSTOM_COUNTDOWN,
  DEFAULT_CUSTOM_STAGE,
  computeCountdownRemaining,
  type CustomCountdownConfig,
  type CustomStageConfig,
  type CustomStageDraft,
} from '@/lib/studio-custom-scenes';
import ScaledStagePreview from './ScaledStagePreview';
import { CustomCountdownStage, CustomStageCanvas } from './CustomScenesRenderer';

interface Props {
  slug: string;
  activeSceneId?: string;
  onUpdated?: () => void;
}

export default function CustomSceneStudioPanel({ slug, activeSceneId, onUpdated }: Props) {
  const [subTab, setSubTab] = useState<'countdown' | 'stage'>('countdown');
  const [countdown, setCountdown] = useState<CustomCountdownConfig>(DEFAULT_CUSTOM_COUNTDOWN);
  const [stage, setStage] = useState<CustomStageConfig>(DEFAULT_CUSTOM_STAGE);
  const [stageBaseline, setStageBaseline] = useState<CustomStageConfig>(DEFAULT_CUSTOM_STAGE);
  const [library, setLibrary] = useState<CustomStageDraft[]>([]);
  const [prepared, setPrepared] = useState<CustomStageDraft | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/events/${encodeURIComponent(slug)}/custom-scene`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw: unknown) => {
        if (cancelled || !raw) return;
        const data = raw as { countdown?: CustomCountdownConfig; stage?: CustomStageConfig; library?: CustomStageDraft[] };
        if (data.countdown) setCountdown({ ...DEFAULT_CUSTOM_COUNTDOWN, ...data.countdown });
        setLibrary(data.library ?? []);
        if (data.stage) {
          const initial = { ...DEFAULT_CUSTOM_STAGE, ...data.stage };
          setStage(initial);
          setStageBaseline(initial);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (countdown.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [countdown.status]);

  const showToast = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 3500);
  };

  const sendCountdown = async (action: string, publishToScreen = false, overrideConfig?: Partial<CustomCountdownConfig>) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}/custom-scene`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: 'countdown',
          action,
          publishToScreen,
          config: overrideConfig ? { ...countdown, ...overrideConfig } : countdown,
        }),
      });
      const json = (await res.json()) as { countdown?: CustomCountdownConfig; error?: string };
      if (!res.ok) throw new Error(json.error || 'Erro ao atualizar contagem.');
      if (json.countdown) setCountdown({ ...DEFAULT_CUSTOM_COUNTDOWN, ...json.countdown });
      onUpdated?.();
      showToast(publishToScreen ? 'Contagem enviada para o ecrã principal!' : 'Contagem regressiva atualizada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar.');
    } finally {
      setSaving(false);
    }
  };

  const stageIsDirty = name !== (prepared?.name ?? '') ||
    JSON.stringify(stage) !== JSON.stringify(stageBaseline);

  function prepare(draft: CustomStageDraft | null) {
    setPrepared(draft);
    setName(draft?.name ?? '');
    const config = draft?.config ?? DEFAULT_CUSTOM_STAGE;
    setStage(config);
    setStageBaseline(config);
  }

  function selectDraft(draft: CustomStageDraft | null) {
    if (stageIsDirty && !window.confirm('Trocar de cena sem guardar o rascunho atual?')) return;
    prepare(draft);
    setErrorMsg(null);
  }

  const sendStage = async (action: 'save-draft' | 'publish-draft' | 'duplicate' | 'delete-draft') => {
    if (action === 'delete-draft' && (!prepared || !window.confirm(
      `Apagar «${prepared.name}» da biblioteca e retirar esta ação dos momentos do Roteiro de palco?`,
    ))) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}/custom-scene`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'stage', action, id: prepared?.id, revision: prepared?.revision, name, config: stage }),
      });
      const json = await res.json() as { draft?: CustomStageDraft; library?: CustomStageDraft[]; error?: string };
      if (!res.ok || !json.library || (action !== 'delete-draft' && !json.draft)) throw new Error(json.error || 'Erro ao guardar cena.');
      setLibrary(json.library);
      prepare(json.draft ?? null);
      if (action === 'publish-draft') onUpdated?.();
      showToast(action === 'delete-draft' ? 'Cena apagada da biblioteca.' : action === 'publish-draft' ? 'Cena enviada para o ar.' : action === 'duplicate' ? 'Cópia criada.' : 'Rascunho guardado.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar cena.');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (file: File) => {
    setUploading(true);
    setErrorMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}/custom-scene`, {
        method: 'POST',
        body: form,
      });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) throw new Error(json.error || 'Falha no upload da imagem.');
      setStage((prev) => ({ ...prev, imageUrl: json.imageUrl! }));
      showToast('Imagem carregada! Clica em "Guardar" ou "Colocar no Ar".');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar imagem.');
    } finally {
      setUploading(false);
    }
  };

  const { remaining, finished } = computeCountdownRemaining(countdown, nowMs);
  const remMins = Math.floor(remaining / 60);
  const remSecs = remaining % 60;
  const formattedRem = `${String(remMins).padStart(2, '0')}:${String(remSecs).padStart(2, '0')}`;

  if (loading) {
    return <div className="p-6 text-sm text-neutral-400">A carregar cenas criativas…</div>;
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setSubTab('countdown')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              subTab === 'countdown'
                ? 'bg-amber-500 text-slate-950 shadow-lg'
                : 'bg-white/5 text-neutral-300 hover:bg-white/10 border border-white/10'
            }`}
          >
            <Clock size={15} /> Contagem Regressiva
            {activeSceneId === 'drama_countdown' && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]">NO AR</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('stage')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              subTab === 'stage'
                ? 'bg-amber-500 text-slate-950 shadow-lg'
                : 'bg-white/5 text-neutral-300 hover:bg-white/10 border border-white/10'
            }`}
          >
            <Sparkles size={15} /> Cena Personalizável
            {activeSceneId === 'custom_stage' && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]">NO AR</span>
            )}
          </button>
        </div>

        {statusMsg && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-lg">
            <CheckCircle2 size={14} /> {statusMsg}
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
          {errorMsg}
        </div>
      )}

      {/* SUBTAB 1: CUSTOM COUNTDOWN */}
      {subTab === 'countdown' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Live Preview & Transport (first on mobile for instant feedback) */}
          <div className="lg:col-span-5 lg:order-2 space-y-4 p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Pré-visualização &amp; Controlo
              </span>
              <span className="text-xs font-mono font-bold text-white bg-white/10 px-2.5 py-1 rounded-lg">
                {formattedRem} · {countdown.status === 'running' ? 'A decorrer' : countdown.status === 'paused' ? 'Pausado' : finished ? 'Concluído' : 'Pronto'}
              </span>
            </div>

            <ScaledStagePreview>
              <CustomCountdownStage config={countdown} />
            </ScaledStagePreview>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => void sendCountdown('start', true)}
                className="w-full min-h-11 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Play size={16} /> Iniciar Contagem &amp; Colocar no Ar
              </button>

              <div className="grid grid-cols-2 gap-2">
                {countdown.status === 'running' ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void sendCountdown('pause')}
                    className="min-h-10 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Pause size={14} /> Pausar
                  </button>
                ) : countdown.status === 'paused' ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void sendCountdown('resume')}
                    className="min-h-10 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play size={14} /> Retomar
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void sendCountdown('save', false)}
                    className="min-h-10 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Guardar Config
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void sendCountdown('reset')}
                  className="min-h-10 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-neutral-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw size={14} /> Reiniciar
                </button>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={() => void sendCountdown('publish', true)}
                className="w-full min-h-10 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Radio size={15} /> Só Colocar Cena no Ar
              </button>
            </div>
          </div>

          {/* Configuration Form */}
          <div className="lg:col-span-7 lg:order-1 space-y-4 p-4 sm:p-5 rounded-2xl bg-slate-900/70 border border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Configurar Contagem
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {CUSTOM_COUNTDOWN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setCountdown((prev) => ({
                        ...prev,
                        ...preset.config,
                        status: 'idle',
                        startedAt: null,
                        remainingWhenPaused: null,
                      }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 border border-white/15 text-[11px] text-amber-200 font-semibold cursor-pointer"
                  >
                    ✦ {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Etiqueta / Selo Superior</span>
                <input
                  type="text"
                  value={countdown.badge}
                  onChange={(e) => setCountdown({ ...countdown, badge: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                  placeholder="✦ ESTREIA EM DIRETO ✦"
                />
              </label>

              <label className="text-xs text-neutral-300 space-y-1">
                <span>Estilo Visual</span>
                <select
                  value={countdown.style}
                  onChange={(e) => setCountdown({ ...countdown, style: e.target.value as CustomCountdownConfig['style'] })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="cinema">Anel Cinematográfico</option>
                  <option value="pulse">Anel com Pulso Dourado</option>
                  <option value="flip_cards">Cartões Digitais (MM : SS)</option>
                  <option value="neon_bar">Barra Cinematográfica</option>
                  <option value="minimal">Minimalista (Números Grandes)</option>
                </select>
              </label>
            </div>

            <label className="block text-xs text-neutral-300 space-y-1">
              <span>Título Principal</span>
              <input
                type="text"
                value={countdown.title}
                onChange={(e) => setCountdown({ ...countdown, title: e.target.value })}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                placeholder="Ex: Transmissão do Drama Introdutório"
              />
            </label>

            <label className="block text-xs text-neutral-300 space-y-1">
              <span>Subtítulo / Instrução ao Público</span>
              <input
                type="text"
                value={countdown.subtitle}
                onChange={(e) => setCountdown({ ...countdown, subtitle: e.target.value })}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
              />
            </label>

            <div className="space-y-2">
              <span className="text-xs text-neutral-300 block">Duração da Contagem</span>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { label: '30s', sec: 30 },
                  { label: '1 min', sec: 60 },
                  { label: '2 min', sec: 120 },
                  { label: '3 min', sec: 180 },
                  { label: '5 min', sec: 300 },
                  { label: '10 min', sec: 600 },
                ].map((preset) => (
                  <button
                    key={preset.sec}
                    type="button"
                    onClick={() => setCountdown({ ...countdown, durationSeconds: preset.sec, status: 'idle', startedAt: null, remainingWhenPaused: null })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      countdown.durationSeconds === preset.sec
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-white/5 text-neutral-300 border-white/15 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <div className="inline-flex items-center gap-1.5 ml-auto">
                  <input
                    type="number"
                    min={5}
                    max={7200}
                    value={countdown.durationSeconds}
                    onChange={(e) =>
                      setCountdown({
                        ...countdown,
                        durationSeconds: Math.max(5, Math.min(7200, Number(e.target.value) || 60)),
                        status: 'idle',
                        startedAt: null,
                        remainingWhenPaused: null,
                      })
                    }
                    className="w-20 rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                  <span className="text-xs text-neutral-400">seg</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Título ao Terminar (00:00)</span>
                <input
                  type="text"
                  value={countdown.finishedTitle}
                  onChange={(e) => setCountdown({ ...countdown, finishedTitle: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Mensagem ao Terminar</span>
                <input
                  type="text"
                  value={countdown.finishedSubtitle}
                  onChange={(e) => setCountdown({ ...countdown, finishedSubtitle: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>

            {/* Palettes + Color pickers */}
            <div className="space-y-2.5 pt-1">
              <span className="text-xs text-neutral-300 flex items-center gap-1.5">
                <Palette size={14} className="text-amber-400" /> Paletas Rápidas &amp; Cores
              </span>
              <div className="flex flex-wrap gap-2">
                {CUSTOM_SCENE_PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setCountdown((prev) => ({
                        ...prev,
                        bgColor: p.bgColor,
                        accentColor: p.accentColor,
                        textColor: p.textColor,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 hover:border-amber-400/60 text-[11px] text-neutral-200 cursor-pointer"
                  >
                    <span className="w-3 h-3 rounded-full border border-white/30" style={{ background: p.bgColor }} />
                    <span className="w-3 h-3 rounded-full" style={{ background: p.accentColor }} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <label className="text-xs text-neutral-300 flex items-center justify-between gap-2 bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                  <span>Fundo</span>
                  <input
                    type="color"
                    value={countdown.bgColor}
                    onChange={(e) => setCountdown({ ...countdown, bgColor: e.target.value })}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                </label>
                <label className="text-xs text-neutral-300 flex items-center justify-between gap-2 bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                  <span>Destaque</span>
                  <input
                    type="color"
                    value={countdown.accentColor}
                    onChange={(e) => setCountdown({ ...countdown, accentColor: e.target.value })}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                </label>
                <label className="text-xs text-neutral-300 flex items-center justify-between gap-2 bg-slate-950 border border-white/10 rounded-xl px-3 py-2">
                  <span>Texto</span>
                  <input
                    type="color"
                    value={countdown.textColor}
                    onChange={(e) => setCountdown({ ...countdown, textColor: e.target.value })}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: FULLY CUSTOMIZABLE STAGE SCENE */}
      {subTab === 'stage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Live Scaled 16:9 Preview + Publish */}
          <div className="lg:col-span-5 lg:order-2 space-y-4 p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-white/10">
            <div className="space-y-2">
              <label className="block text-sm text-white">Biblioteca de cenas
                <select value={prepared?.id ?? ''} disabled={saving || uploading}
                  onChange={event => selectDraft(library.find(draft => draft.id === event.target.value) ?? null)}
                  className="mt-1 w-full min-h-11 rounded-xl bg-slate-950 border border-white/20 px-3">
                  <option value="">Nova cena</option>
                  {library.map(draft => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="studio-control" disabled={saving || uploading} onClick={() => selectDraft(null)}>Nova cena</button>
                <button type="button" className="studio-control" disabled={!prepared || stageIsDirty || saving || uploading}
                  onClick={() => void sendStage('duplicate')}>Duplicar cena</button>
                <button type="button" className="studio-control text-rose-300" disabled={!prepared || saving || uploading}
                  onClick={() => void sendStage('delete-draft')}>Apagar cena</button>
              </div>
              {prepared && <p className="text-sm text-slate-300">A editar «{prepared.name}»</p>}
              <label className="block text-sm text-white">Nome na biblioteca
                <input value={name} maxLength={100} onChange={event => setName(event.target.value)}
                  className="mt-1 w-full min-h-11 rounded-xl bg-slate-950 border border-white/20 px-3" />
              </label>
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 block">
              Prévia protegida · 16:9
            </span>

            <ScaledStagePreview>
              <CustomStageCanvas config={stage} />
            </ScaledStagePreview>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={saving || uploading || !name.trim()}
                onClick={() => void sendStage('publish-draft')}
                className="w-full min-h-11 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Radio size={16} /> Enviar para o ar
              </button>
              <button
                type="button"
                disabled={saving || uploading || !name.trim()}
                onClick={() => void sendStage('save-draft')}
                className="w-full min-h-10 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs cursor-pointer"
              >
                {prepared ? 'Guardar alterações' : 'Guardar cena'}
              </button>
            </div>
          </div>

          {/* Stage Editor Form */}
          <div className="lg:col-span-7 lg:order-1 space-y-4 p-4 sm:p-5 rounded-2xl bg-slate-900/70 border border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Editor de Cena Personalizável
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {CUSTOM_STAGE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStage((prev) => ({ ...prev, ...preset.config }))}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 border border-white/15 text-[11px] text-amber-200 font-semibold cursor-pointer"
                  >
                    ✦ {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Etiqueta / Badge</span>
                <input
                  type="text"
                  value={stage.badge}
                  onChange={(e) => setStage({ ...stage, badge: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Rodapé (opcional)</span>
                <input
                  type="text"
                  value={stage.footer}
                  onChange={(e) => setStage({ ...stage, footer: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>

            <label className="block text-xs text-neutral-300 space-y-1">
              <span>Título Principal</span>
              <input
                type="text"
                value={stage.title}
                onChange={(e) => setStage({ ...stage, title: e.target.value })}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
              />
            </label>

            <label className="block text-xs text-neutral-300 space-y-1">
              <span>Texto / Subtítulo</span>
              <textarea
                rows={3}
                value={stage.subtitle}
                onChange={(e) => setStage({ ...stage, subtitle: e.target.value })}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
              />
            </label>

            {/* Image Upload / URL */}
            <div className="space-y-2 p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
              <span className="text-xs font-semibold text-neutral-200 block">Imagem da Cena (opcional)</span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold cursor-pointer">
                  <ImagePlus size={15} /> {uploading ? 'A carregar…' : 'Carregar Imagem'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    disabled={uploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImageUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <input
                  type="url"
                  value={stage.imageUrl}
                  onChange={(e) => setStage({ ...stage, imageUrl: e.target.value })}
                  placeholder="Ou cola o URL de uma imagem…"
                  className="flex-1 min-w-[180px] rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
                />
                {stage.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setStage({ ...stage, imageUrl: '' })}
                    className="p-2 rounded-xl bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                    title="Remover imagem"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Layout, Card Style & Animation */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs text-neutral-300 space-y-1">
                <span className="flex items-center gap-1"><LayoutTemplate size={12} /> Disposição</span>
                <select
                  value={stage.layout}
                  onChange={(e) => setStage({ ...stage, layout: e.target.value as CustomStageConfig['layout'] })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="hero_center">Centro Elegante</option>
                  <option value="split_left">Imagem à Esquerda</option>
                  <option value="split_right">Imagem à Direita</option>
                  <option value="backdrop_cinema">Fundo Tela Cheia</option>
                </select>
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Estilo do Cartão</span>
                <select
                  value={stage.cardStyle}
                  onChange={(e) => setStage({ ...stage, cardStyle: e.target.value as CustomStageConfig['cardStyle'] })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="luxury_frame">Moldura Dourada</option>
                  <option value="glass_card">Vidro Translúcido</option>
                  <option value="spotlight_stage">Palco Spotlight</option>
                  <option value="clean">Limpo (Sem Moldura)</option>
                </select>
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>Animação</span>
                <select
                  value={stage.animation}
                  onChange={(e) => setStage({ ...stage, animation: e.target.value as CustomStageConfig['animation'] })}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="fade_zoom">Zoom Suave</option>
                  <option value="slide_up">Deslizar para Cima</option>
                  <option value="ken_burns">Ken Burns (Imagem Viva)</option>
                  <option value="glow_pulse">Pulso Dourado</option>
                  <option value="float_gentle">Flutuação Suave</option>
                </select>
              </label>
            </div>

            {/* Palettes & Colors */}
            <div className="space-y-2.5">
              <span className="text-xs text-neutral-300 flex items-center gap-1.5">
                <Palette size={14} className="text-amber-400" /> Paletas Rápidas &amp; Cores
              </span>
              <div className="flex flex-wrap gap-2">
                {CUSTOM_SCENE_PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setStage((prev) => ({
                        ...prev,
                        bgColor: p.bgColor,
                        bgSecondaryColor: p.bgSecondaryColor,
                        accentColor: p.accentColor,
                        textColor: p.textColor,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 hover:border-amber-400/60 text-[11px] text-neutral-200 cursor-pointer"
                  >
                    <span className="w-3 h-3 rounded-full border border-white/30" style={{ background: p.bgColor }} />
                    <span className="w-3 h-3 rounded-full" style={{ background: p.accentColor }} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  { label: 'Fundo 1', key: 'bgColor' as const },
                  { label: 'Fundo 2', key: 'bgSecondaryColor' as const },
                  { label: 'Destaque', key: 'accentColor' as const },
                  { label: 'Texto', key: 'textColor' as const },
                ].map((c) => (
                  <label
                    key={c.key}
                    className="text-xs text-neutral-300 flex items-center justify-between gap-2 bg-slate-950 border border-white/10 rounded-xl px-3 py-2"
                  >
                    <span>{c.label}</span>
                    <input
                      type="color"
                      value={stage[c.key]}
                      onChange={(e) => setStage({ ...stage, [c.key]: e.target.value })}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </label>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={stage.showParticles}
                onChange={(e) => setStage({ ...stage, showParticles: e.target.checked })}
              />
              Mostrar luzes ambientais animadas no fundo
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
