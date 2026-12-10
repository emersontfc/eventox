'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { LiveProgramPanelState } from '../lib/live-program';
import { cueLabel, cueValue, rundownMomentKeys } from '@/lib/studio-rundown';
import { galaScenes } from '@/lib/gala-scenes';
import { standardStudioScenes } from '@/lib/studio-scenes';
import { INVITE_TIME_ZONE } from '@/lib/guest-invitation';
import { projectorClockNow, rehearsalSpeed, scheduleMinute, type ProjectorRehearsal } from '@/lib/projector-rundown';
import ScaledStagePreview from './ScaledStagePreview';
import { CustomStageCanvas } from './CustomScenesRenderer';
import { CinemaSlide } from './CinemaSlide';
import LiveProgramHighlights from './LiveProgramHighlights';
import styles from './live-program.module.css';

const eventClock = new Intl.DateTimeFormat('pt-PT', {
  timeZone: INVITE_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export default function LiveProgramControl({ slug, rehearsalTab, rehearsing, onRehearse }: {
  slug: string;
  rehearsalTab: boolean;
  rehearsing: boolean;
  onRehearse: (rehearsal: ProjectorRehearsal | null) => void;
}) {
  const endpoint = `/api/events/${encodeURIComponent(slug)}/live-program`;
  const [state, setState] = useState<LiveProgramPanelState | null>(null);
  const [preparedKey, setPreparedKey] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const [rehearsalStart, setRehearsalStart] = useState<'now' | 'first' | 'time'>('now');
  const [rehearsalTime, setRehearsalTime] = useState('');
  const [rehearsalRate, setRehearsalRate] = useState<ProjectorRehearsal['rate']>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clock, setClock] = useState<number | null>(null);
  const clockSample = useRef<{ serverNow: number; receivedAt: number } | null>(null);
  const reading = useRef<AbortController | null>(null);
  const writing = useRef(false);

  const updateState = useCallback((result: LiveProgramPanelState) => {
    setState(result);
    clockSample.current = { serverNow: result.serverNow, receivedAt: performance.now() };
    setClock(result.serverNow);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      const sample = clockSample.current;
      if (sample) setClock(sample.serverNow + performance.now() - sample.receivedAt);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const refresh = useCallback(async (showError = false) => {
    if (writing.current || reading.current) return;
    const controller = new AbortController();
    reading.current = controller;
    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Não foi possível carregar o programa ao vivo.');
      const result = await response.json() as LiveProgramPanelState;
      if (!controller.signal.aborted) updateState(result);
      if (showError) setError('');
    } catch (failure) {
      if (showError && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Não foi possível carregar o programa.');
      }
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [endpoint, updateState]);

  useEffect(() => {
    setState(null);
    clockSample.current = null;
    setClock(null);
    setPreparedKey(null);
    setShowPreview(false);
    void refresh(true);
    const check = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = window.setInterval(check, 6000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      reading.current?.abort();
      reading.current = null;
    };
  }, [refresh]);

  async function apply(type: 'select' | 'take' | 'bind' | 'complete' | 'reset', index?: number, cue?: string) {
    if (!state || writing.current) return;
    writing.current = true;
    reading.current?.abort();
    reading.current = null;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, index, cue, revision: state.revision }),
      });
      if (!response.ok) {
        const result = await response.json() as { state?: LiveProgramPanelState; error?: string };
        if (result.state) updateState(result.state);
        throw new Error(result.error || 'Não foi possível atualizar o programa.');
      }
      updateState(await response.json() as LiveProgramPanelState);
      if (type === 'take' || type === 'select' || type === 'reset' || type === 'complete') {
        setPreparedKey(null);
        setShowPreview(false);
      }
      if (type === 'take') setNotice('Momento enviado para o ar.');
      if (type === 'bind') setNotice('Ação guardada.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar o programa.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const keys = state ? rundownMomentKeys(state.program) : [];
  const nextIndex = state?.currentIndex != null ? state.currentIndex + 1 : state?.status === 'ready' ? 0 : -1;
  const chosenIndex = preparedKey === null ? -1 : keys.indexOf(preparedKey);
  const preparedIndex = chosenIndex >= 0 ? chosenIndex : nextIndex;
  const prepared = state?.program[preparedIndex];
  const preparedCue = state?.cues[preparedIndex] ?? null;
  const preparedStage = preparedCue?.kind === 'custom' ? state?.assets.customStages.find(stage => stage.id === preparedCue.id) : null;
  const preparedPoll = preparedCue?.kind === 'poll' ? state?.assets.polls.find(poll => poll.id === preparedCue.id) : null;
  const slidesReady = preparedCue?.kind !== 'slides' || !!state?.assets.slides.ready;
  const cueReady = slidesReady && (preparedCue?.kind !== 'custom' || !!preparedStage) && (preparedCue?.kind !== 'poll' || !!preparedPoll);

  function startRehearsal() {
    const first = state?.program[0]?.time;
    const sample = clockSample.current;
    if (!first || (rehearsalStart === 'now' && !sample)) return;
    const serverTime = sample ? sample.serverNow + performance.now() - sample.receivedAt : 0;
    const time = rehearsalStart === 'now' ? eventClock.format(serverTime) : rehearsalStart === 'first' ? first : rehearsalTime;
    const offsetMs = scheduleMinute(time) * 60_000 + (rehearsalStart === 'now' ? Math.floor(serverTime % 60_000) : 0);
    if (Number.isFinite(offsetMs)) onRehearse({ offsetMs, startedAt: projectorClockNow(), rate: rehearsalRate });
  }

  return (
    <section className={styles.control} aria-labelledby="live-program-heading">
      <header className={styles.header}>
        <div>
          <h2 id="live-program-heading"><CalendarDays size={21} aria-hidden="true" /> {rehearsalTab ? 'Ensaio' : 'Roteiro de palco'}</h2>
          {!rehearsalTab && <p>Prepara os momentos manualmente ou ativa o roteiro automático no Estúdio.</p>}
          <p>Hora de Maputo{clock !== null && <> · <time dateTime={eventClock.format(clock)}>{eventClock.format(clock)}</time></>}</p>
        </div>
        <button type="button" className={styles.secondary} disabled={busy} onClick={() => void refresh(true)}>Atualizar</button>
      </header>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!state && !error && <p role="status">A carregar o programa…</p>}
      {state && rehearsalTab && (
        <>
          {!state.program.length && !rehearsing && <p>Publica os momentos na secção Programa para ensaiar.</p>}
          {state.canProject && (state.program.length > 0 || rehearsing) && (
            <section className={`${styles.prepared} ${styles.rehearsal}`} aria-label="Ensaio do roteiro">
              <div>
                <h3>Ensaio do roteiro</h3>
                <p>Testa os horários no projetor sem alterar o programa em direto.</p>
              </div>
              <div className={styles.actions}>
                {rehearsing ? (
                  <button type="button" className={styles.secondary} onClick={() => onRehearse(null)}>Terminar ensaio</button>
                ) : (
                  <>
                    <label>
                      Começar
                      <select className={styles.secondary} value={rehearsalStart}
                        onChange={event => setRehearsalStart(event.target.value as typeof rehearsalStart)}>
                        <option value="now">Pela hora atual de Maputo</option>
                        <option value="first">No primeiro momento ({state.program[0].time})</option>
                        <option value="time">Numa hora à escolha</option>
                      </select>
                    </label>
                    {rehearsalStart === 'time' && (
                      <label>
                        Hora inicial
                        <input type="time" className={styles.secondary} value={rehearsalTime}
                          onChange={event => setRehearsalTime(event.target.value)} />
                      </label>
                    )}
                    <label>
                      Ritmo
                      <select className={styles.secondary} value={rehearsalRate}
                        onChange={event => setRehearsalRate(event.target.value === '1' ? 1 : rehearsalSpeed)}>
                        <option value="1">Tempo real</option>
                        <option value={rehearsalSpeed}>Acelerado (1 min em 5 s)</option>
                      </select>
                    </label>
                    <button type="button" className={styles.primary}
                      disabled={(rehearsalStart === 'time' && !rehearsalTime) || (rehearsalStart === 'now' && clock === null)}
                      onClick={startRehearsal}>Ensaiar no projetor</button>
                  </>
                )}
              </div>
            </section>
          )}
        </>
      )}
      {state && !rehearsalTab && (
        <>
          <LiveProgramHighlights state={state} dark />
          {state.cueError && <p className={styles.error} role="status">{state.current?.title} · {state.cueError}</p>}
          {state.needsSelection && <p className={styles.error} role="status">O momento em curso foi alterado no programa. Seleciona o momento atual.</p>}
          {!state.program.length ? (
            <p>Publica os momentos na secção Programa para os acompanhar durante a gala.</p>
          ) : (
            <>
              {prepared && (
                <section className={styles.prepared} aria-label="Momento preparado">
                  <div>
                    <span className={styles.badge}>Em preparação</span>
                    <h3>{prepared.time} · {prepared.title}</h3>
                    <p>{cueLabel(preparedCue, state.assets)}</p>
                    {!slidesReady && <p>Guarda uma sequência completa na secção Slides.</p>}
                    {preparedCue?.kind === 'poll' && !preparedPoll && <p>Associa outra votação a este momento.</p>}
                    {preparedPoll?.status === 'draft' && <p>A votação será aberta ao enviar para o ar.</p>}
                  </div>
                  <div className={styles.actions}>
                    {preparedCue && state.canProject && cueReady && (
                      <button className={styles.secondary} type="button" aria-expanded={showPreview}
                        onClick={() => setShowPreview(value => !value)}>
                        {showPreview ? 'Fechar prévia' : 'Ver prévia'}
                      </button>
                    )}
                    <button className={styles.primary} type="button"
                      disabled={busy || (!!preparedCue && (!state.canProject || !cueReady))}
                      onClick={() => void apply(preparedCue ? 'take' : 'select', preparedIndex)}>
                      {preparedCue ? 'Enviar para o ar' : 'Definir como atual'}
                    </button>
                  </div>
                  {showPreview && preparedCue?.kind === 'scene' && (
                    <iframe className={styles.preview} title={`Prévia de ${cueLabel(preparedCue, state.assets)}`}
                      src={`/${encodeURIComponent(slug)}/screen?preview=1&scene=${encodeURIComponent(preparedCue.scene)}`} />
                  )}
                  {showPreview && preparedStage && (
                    <div className={styles.preview} aria-label={`Prévia de ${preparedStage.name}`}>
                      <ScaledStagePreview><CustomStageCanvas config={preparedStage.config} /></ScaledStagePreview>
                    </div>
                  )}
                  {showPreview && preparedCue?.kind === 'slides' && state.assets.slides.first && (
                    <div className={styles.preview} aria-label="Prévia do primeiro slide">
                      <CinemaSlide slug={slug} slide={state.assets.slides.first} />
                    </div>
                  )}
                  {showPreview && preparedPoll && (
                    <ol className={styles.pollPreview} aria-label="Opções da votação">
                      {preparedPoll.options.map(option => <li key={option}>{option}</li>)}
                    </ol>
                  )}
                </section>
              )}
              <div className={styles.actions}>
                {state.status === 'live' && !state.next && !state.needsSelection && (
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => void apply('complete')}>Concluir programa</button>
                )}
                {state.status === 'complete' && (
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => void apply('reset')}>Voltar ao início</button>
                )}
              </div>
              <ol className={styles.program}>
                {state.program.map((item, index) => {
                  const cue = state.cues[index];
                  const selected = index === preparedIndex;
                  const unavailableStage = cue?.kind === 'custom' && !state.assets.customStages.some(stage => stage.id === cue.id);
                  const unavailablePoll = cue?.kind === 'poll' && !state.assets.polls.some(poll => poll.id === cue.id);
                  return (
                    <li key={keys[index]} className={index === state.currentIndex ? styles.selected : ''}
                      data-prepared={selected}>
                      <time dateTime={item.time} title="Hora prevista">{item.time}</time>
                      <div>
                        <strong>{item.title}</strong>
                        {index === state.currentIndex && <span className={styles.badge}>Em curso</span>}
                        {state.canProject && (
                          <label className={styles.cueSelect}>
                            <span>Ação no ecrã</span>
                            <select aria-label={`Ação no ecrã para ${item.title}`} value={cueValue(cue)}
                              disabled={busy} onChange={event => void apply('bind', index, event.target.value)}>
                              <option value="">Só atualizar o programa</option>
                              <optgroup label="Momentos da gala">
                                {galaScenes.map(scene => <option key={scene.id} value={`scene:${scene.id}`}>{scene.title}</option>)}
                              </optgroup>
                              <optgroup label="Outras cenas">
                                {standardStudioScenes.map(scene => <option key={scene.id} value={`scene:${scene.id}`}>{scene.title}</option>)}
                              </optgroup>
                              {(state.assets.customStages.length > 0 || unavailableStage) && (
                                <optgroup label="Cenas personalizadas guardadas">
                                  {unavailableStage && <option value={cueValue(cue)}>Cena indisponível</option>}
                                  {state.assets.customStages.map(stage => <option key={stage.id} value={`custom:${stage.id}`}>{stage.name}</option>)}
                                </optgroup>
                              )}
                              <optgroup label="Slides">
                                <option value="slides:auto">Slides · automático</option>
                                <option value="slides:manual">Slides · manual</option>
                              </optgroup>
                              {(state.assets.polls.length > 0 || unavailablePoll) && (
                                <optgroup label="Votações">
                                  {unavailablePoll && <option value={cueValue(cue)}>Votação indisponível</option>}
                                  {state.assets.polls.map(poll => <option key={poll.id} value={`poll:${poll.id}`}>{poll.title}</option>)}
                                </optgroup>
                              )}
                            </select>
                          </label>
                        )}
                      </div>
                      <button type="button" className={styles.secondary} disabled={busy}
                        aria-pressed={selected} aria-label={`Preparar ${item.title}`}
                        onClick={() => { setPreparedKey(keys[index]); setShowPreview(false); }}>Preparar</button>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </>
      )}
    </section>
  );
}
