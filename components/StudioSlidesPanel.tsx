'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Film, ImagePlus, Play, Plus, Save, Square, Trash2 } from 'lucide-react';
import { useLiveRefresh } from '@/hooks/use-live-refresh';
import {
  slideFrames, slideLayouts, slideLimit, slidePalettes, slidePhotoUrl, slideTransitions, transitionGroups,
  type LiveSlides, type SlidePhoto, type StudioSlide,
} from '@/lib/studio-slides';
import { CinemaPlayback, CinemaSlide } from './CinemaSlide';
import styles from './studio-slides.module.css';

type StudioData = { slides: StudioSlide[]; revision: number; photos: SlidePhoto[]; live: LiveSlides | null; timestamp: number };
type SlideAction = 'save' | 'launch' | 'previous' | 'next' | 'stop';

export default function StudioSlidesPanel({ slug }: { slug: string }) {
  const endpoint = `/api/events/${encodeURIComponent(slug)}/slides`;
  const [data, setData] = useState<StudioData | null>(null);
  const [slides, setSlides] = useState<StudioSlide[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [auto, setAuto] = useState(false);
  const [previewRun, setPreviewRun] = useState(0);
  const [rehearsal, setRehearsal] = useState<LiveSlides | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const selectedIndex = slides.findIndex(slide => slide.id === selectedId);
  const selected = slides[selectedIndex];

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(endpoint, { cache: 'no-store', signal });
    const result = await response.json() as StudioData & { error?: string };
    if (!response.ok) throw new Error(result.error || 'Não foi possível carregar os slides.');
    return result;
  }, [endpoint]);

  const initialize = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await load(signal);
      if (signal?.aborted) return;
      setData(result);
      setSlides(result.slides);
      setSelectedId(result.slides[0]?.id ?? null);
      setRevision(result.revision);
      setAuto(result.live?.auto ?? false);
      setDirty(false);
      setError('');
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : 'Não foi possível carregar os slides.');
    }
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    void initialize(controller.signal);
    return () => controller.abort();
  }, [initialize]);

  const refresh = useCallback(async (signal: AbortSignal) => {
    const result = await load(signal);
    if (!signal.aborted) setData(result);
  }, [load]);
  useLiveRefresh(!!data && !busy, refresh);

  function changeDraft(next: StudioSlide[]) {
    setSlides(next);
    setRehearsal(null);
    setDirty(true);
    setFeedback('');
  }

  function edit(patch: Partial<StudioSlide>) {
    changeDraft(slides.map(slide => slide.id === selectedId ? { ...slide, ...patch } : slide));
  }

  function addSlide() {
    const id = crypto.getRandomValues(new Uint32Array(3)).join('-');
    changeDraft([...slides, { id, layout: 'portrait', palette: 'midnight', transition: 'dissolve', frame: 'classic',
      photos: [], fit: 'contain', title: '', caption: '', duration: 7 }]);
    setSelectedId(id);
  }

  function moveSlide(direction: number) {
    const nextIndex = selectedIndex + direction;
    if (!selected || nextIndex < 0 || nextIndex >= slides.length) return;
    const next = slides.slice();
    next.splice(selectedIndex, 1);
    next.splice(nextIndex, 0, selected);
    changeDraft(next);
  }

  function removeSlide() {
    const next = slides.filter(slide => slide.id !== selectedId);
    changeDraft(next);
    setSelectedId(next[Math.min(selectedIndex, next.length - 1)]?.id ?? null);
  }

  async function command(action: SlideAction) {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, revision, ...(action === 'save' ? { slides } : {}), auto }),
      });
      const result = await response.json() as StudioData & { error?: string };
      if (!response.ok) throw new Error(result.error || 'Não foi possível atualizar os slides.');
      setData(result);
      if (action === 'save') {
        setRevision(result.revision);
        setSlides(result.slides);
        setDirty(false);
        setFeedback('Rascunho guardado.');
      } else if (action === 'launch' || action === 'stop') {
        setFeedback(action === 'launch' ? 'Sequência enviada para o ecrã.' : 'Sequência retirada do ecrã.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar os slides.');
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length || busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    const uploaded: SlidePhoto[] = [];
    const failed: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const form = new FormData();
        form.set('file', file);
        const response = await fetch(endpoint, { method: 'POST', body: form });
        const result = await response.json() as { photo?: SlidePhoto; error?: string };
        if (!response.ok || !result.photo) throw new Error(result.error || 'Falha no envio.');
        uploaded.push(result.photo);
      } catch (failure) {
        failed.push(`${file.name} — ${failure instanceof Error ? failure.message : 'Falha no envio.'}`);
      }
    }
    setData(previous => previous && { ...previous, photos: [...uploaded, ...previous.photos] });
    if (uploaded.length && selected) {
      const remaining = slideLayouts[selected.layout].slots - selected.photos.length;
      if (remaining > 0) edit({ photos: [...selected.photos, ...uploaded.slice(0, remaining).map(photo => photo.id)] });
    }
    if (uploaded.length) setFeedback(`${uploaded.length} ${uploaded.length === 1 ? 'foto carregada' : 'fotos carregadas'}.`);
    if (failed.length) setError(failed.join(' '));
    setBusy(false);
  }

  function togglePhoto(id: number) {
    if (!selected) return;
    edit({ photos: selected.photos.includes(id) ? selected.photos.filter(photo => photo !== id) : [...selected.photos, id] });
  }

  function startRehearsal() {
    const now = Date.now();
    setRehearsal({ slides, index: selectedIndex, startedAt: now, auto: true, returnScene: 'welcome' });
  }

  return (
    <section className={styles.studio} aria-label="Slides do Estúdio Live">
      <div className={styles.header}>
        <div><Film size={22} aria-hidden="true" /><h2>Slides</h2></div>
        <span role="status">{[data?.live && 'Slides no ar', dirty && 'Alterações por guardar', busy && 'A processar…'].filter(Boolean).join(' · ')}</span>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {feedback && <p className={styles.feedback} role="status">{feedback}</p>}
      {!data ? (
        <p>{error ? <button type="button" onClick={() => void initialize()}>Tentar novamente</button> : 'A carregar slides…'}</p>
      ) : (
        <>
          <div className={styles.broadcast}>
            <button type="button" disabled={busy || !dirty} onClick={() => void command('save')}><Save size={16} /> Guardar rascunho</button>
            <label>Avanço no projetor
              <select aria-label="Avanço no projetor" value={auto ? 'auto' : 'manual'} disabled={busy} onChange={event => setAuto(event.target.value === 'auto')}>
                <option value="auto">Automático</option><option value="manual">Manual</option>
              </select>
            </label>
            <button data-primary type="button" disabled={busy || dirty || !slides.length} onClick={() => void command('launch')}>
              <Play size={16} /> {data.live ? 'Republicar do início' : 'Enviar sequência para o ar'}
            </button>
            {data.live && (
              <div className={styles.liveControls} aria-label="Controlos dos slides no ar">
                <button type="button" disabled={busy} onClick={() => void command('previous')}>Anterior</button>
                <button type="button" disabled={busy} onClick={() => void command('next')}>Seguinte</button>
                <button type="button" disabled={busy} onClick={() => void command('stop')}><Square size={15} /> Sair dos slides</button>
              </div>
            )}
          </div>
          <div className={styles.workspace}>
            <div className={styles.left}>
              <div className={styles.preview} aria-label="Prévia dos slides">
                {rehearsal ? <CinemaPlayback slug={slug} show={rehearsal} timestamp={rehearsal.startedAt} /> :
                  selected ? <CinemaSlide key={`${selected.id}:${selected.transition}:${previewRun}`} slug={slug} slide={selected} /> :
                    <div className={styles.empty}><Film size={30} aria-hidden="true" /><p>Adiciona um slide para começar.</p></div>}
              </div>
              <div className={styles.toolbar}>
                <button data-primary type="button" disabled={busy || slides.length >= slideLimit} onClick={addSlide}><Plus size={16} /> Adicionar slide</button>
                {selected && !rehearsal && <button type="button" onClick={() => setPreviewRun(run => run + 1)}>
                  Testar transição
                </button>}
                {selected && <button type="button" onClick={() => rehearsal ? setRehearsal(null) : startRehearsal()}>
                  {rehearsal ? 'Parar prévia' : 'Reproduzir prévia'}
                </button>}
              </div>
              {slides.length > 0 && <ol className={styles.sequence} aria-label="Sequência de slides">
                {slides.map((slide, index) => (
                  <li key={slide.id}><button type="button" aria-pressed={slide.id === selectedId} disabled={busy}
                    onClick={() => { setSelectedId(slide.id); setRehearsal(null); }}>
                    {slide.photos[0] ? <img loading="lazy" src={slidePhotoUrl(slug, slide.photos[0])} alt="" /> :
                      <Film size={17} aria-hidden="true" />} <span>{index + 1}. {slide.title || slideLayouts[slide.layout].label}</span>
                  </button></li>
                ))}
              </ol>}
            </div>

            <div className={styles.editor}>
              {selected && (
                <fieldset disabled={busy} className={styles.fields}>
                  <legend>Editar slide {selectedIndex + 1}</legend>
                  <label>Título<input value={selected.title} maxLength={75} onChange={event => edit({ title: event.target.value })} /></label>
                  <label>Legenda<textarea value={selected.caption} rows={2} maxLength={180} onChange={event => edit({ caption: event.target.value })} /></label>
                  <div className={styles.options}>
                    <label>Layout<select aria-label="Layout" value={selected.layout} onChange={event => {
                      const layout = event.target.value as StudioSlide['layout'];
                      edit({ layout, fit: layout === 'portrait' ? 'contain' : 'cover', photos: selected.photos.slice(0, slideLayouts[layout].slots) });
                    }}>
                      {Object.entries(slideLayouts).map(([id, layout]) => <option key={id} value={id}>{layout.label}</option>)}
                    </select></label>
                    <label>Paleta<select aria-label="Paleta" value={selected.palette} onChange={event => edit({ palette: event.target.value as StudioSlide['palette'] })}>
                      {Object.entries(slidePalettes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select></label>
                    <label>Transição<select aria-label="Transição" value={selected.transition} onChange={event => edit({ transition: event.target.value as StudioSlide['transition'] })}>
                      {transitionGroups.map(group => (
                        <optgroup key={group} label={group}>
                          {Object.entries(slideTransitions).filter(([, transition]) => transition.group === group)
                            .map(([id, transition]) => <option key={id} value={id}>{transition.label}</option>)}
                        </optgroup>
                      ))}
                    </select></label>
                    <label>Moldura<select aria-label="Moldura" value={selected.frame ?? 'classic'}
                      onChange={event => edit({ frame: event.target.value as StudioSlide['frame'] })}>
                      {Object.entries(slideFrames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select></label>
                    <label>Enquadramento<select aria-label="Enquadramento" value={selected.fit} onChange={event =>
                      edit({ fit: event.target.value === 'contain' ? 'contain' : 'cover' })}>
                      <option value="contain">Mostrar foto inteira</option><option value="cover">Preencher moldura</option>
                    </select></label>
                    <label>Duração<select aria-label="Duração" value={selected.duration} onChange={event => edit({ duration: Number(event.target.value) })}>
                      {Array.from({ length: 22 }, (_, index) => index + 4).map(time => <option key={time} value={time}>{time} s</option>)}
                    </select></label>
                  </div>
                  <div className={styles.toolbar}>
                    <button type="button" aria-label="Mover slide para cima" disabled={selectedIndex === 0} onClick={() => moveSlide(-1)}><ArrowUp size={16} /></button>
                    <button type="button" aria-label="Mover slide para baixo" disabled={selectedIndex === slides.length - 1} onClick={() => moveSlide(1)}><ArrowDown size={16} /></button>
                    <button type="button" onClick={removeSlide}><Trash2 size={16} /> Remover slide</button>
                  </div>
                </fieldset>
              )}
              <div className={styles.photos}>
                <div className={styles.photoHeading}>
                  <h3>Fotografias</h3>
                  {selected && <span>{selected.photos.length}/{slideLayouts[selected.layout].slots}</span>}
                </div>
                <label className={styles.upload}><ImagePlus size={18} /> Carregar fotos
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy}
                    onChange={event => { void upload(event.currentTarget.files); event.currentTarget.value = ''; }} />
                </label>
                {data.photos.length > 0 && <ul className={styles.library} aria-label="Fotografias carregadas">
                  {data.photos.map(photo => {
                    const order = selected?.photos.indexOf(photo.id) ?? -1;
                    return <li key={photo.id}>
                      <button type="button" aria-label={photo.name} aria-pressed={order >= 0} title={photo.name}
                        disabled={busy || !selected || (order < 0 && selected.photos.length >= slideLayouts[selected.layout].slots)}
                        onClick={() => togglePhoto(photo.id)}>
                        <img src={slidePhotoUrl(slug, photo.id)} alt="" loading="lazy" />
                        {order >= 0 && <span aria-hidden="true">{order + 1}</span>}
                      </button>
                    </li>;
                  })}
                </ul>}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
