import 'server-only';
import { customCountdownScene, customStageScene, type CustomStageDraft } from './studio-custom-scenes';
import { readCountdownFrame, readStageFrame, readStageLibrary } from './studio-custom-scenes-server';
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db';
import { events, screenSettings, settings } from '../db/schema';
import type { ProgramItem } from './event-program';
import { hasEventStarted, invitationDates } from './guest-invitation';
import { readPublishedTimeline } from './event-program-server';
import { PollError, rundownPolls, takeRundownPoll } from './live-voting-server';
import { launchStudioSlides, readRundownSlideSequence, rundownSlides, SlideError } from './studio-slides-server';
import { publishScreenScene } from './screen-scene-server';
import { rundownMomentKeys, type RundownCue } from './studio-rundown';
import { scheduleMinute, type ProjectorRundown, type RundownVisual } from './projector-rundown';
import type { GuestProgram, LiveProgramPanelState, OperatorLiveProgram, PublicLiveProgram } from './live-program';

type StoredProgram =
  | { status: 'ready' | 'complete'; version: number }
  | { status: 'live'; version: number; moment: ProgramItem; index: number; startedAt: string; cueError?: string };

type Action =
  | { type: 'select' | 'take'; index: number }
  | { type: 'bind'; index: number; cue: RundownCue | null }
  | { type: 'advance' | 'complete' | 'reset' };

const liveProgramKey = (eventId: number) => `event-program:live:${eventId}`;

type Db = ReturnType<typeof getDb>;
type CueBindings = Record<string, RundownCue>;
type RundownEvent = { id: number; slug: string };
type ScreenState = typeof screenSettings.$inferSelect;
export type RundownPermissions = { canProject: boolean; canLaunchPolls: boolean };

const cueKey = (eventId: number) => `event-program:cues:${eventId}`;

function readBindings(db: Db, eventId: number): CueBindings {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, cueKey(eventId))).get();
  return row ? JSON.parse(row.value) as CueBindings : {};
}

export function removeCustomStageBindings(db: Db, eventId: number, stageId: string) {
  const bindings = readBindings(db, eventId);
  const remaining = Object.entries(bindings).filter(([, cue]) => cue.kind !== 'custom' || cue.id !== stageId);
  if (remaining.length !== Object.keys(bindings).length) {
    writeSetting(db, cueKey(eventId), Object.fromEntries(remaining));
  }
}

function writeSetting(db: Db, key: string, data: unknown) {
  const value = JSON.stringify(data);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

function readStoredProgram(db: ReturnType<typeof getDb>, eventId: number): StoredProgram {
  const row = db.select({ value: settings.value }).from(settings)
    .where(eq(settings.key, liveProgramKey(eventId))).get();
  return row ? JSON.parse(row.value) as StoredProgram : { status: 'ready', version: 0 };
}

function findCurrentIndex(state: Extract<StoredProgram, { status: 'live' }>, items: ProgramItem[]) {
  const matches = (item: ProgramItem | undefined) =>
    item?.time === state.moment.time && item?.title === state.moment.title;

  if (matches(items[state.index]) && items[state.index].description === state.moment.description) return state.index;
  const exact = items.findIndex(item => matches(item) && item.description === state.moment.description);
  if (exact !== -1) return exact;
  const candidates = items.flatMap((item, index) => matches(item) ? [index] : []);
  return candidates.length === 1 ? candidates[0] : null;
}

function publicState(state: StoredProgram, items: ProgramItem[], currentIndex: number | null): PublicLiveProgram {
  const nextIndex = currentIndex !== null ? currentIndex + 1 : state.status === 'ready' ? 0 : null;
  return {
    status: state.status,
    current: currentIndex === null ? null : items[currentIndex] ?? null,
    next: nextIndex === null ? null : items[nextIndex] ?? null,
    startedAt: state.status === 'live' && currentIndex !== null ? state.startedAt : null,
  };
}

function toOperatorState(state: StoredProgram, items: ProgramItem[], bindings: CueBindings, stages: CustomStageDraft[]): OperatorLiveProgram {
  const currentIndex = state.status === 'live' ? findCurrentIndex(state, items) : null;
  const cues = rundownMomentKeys(items).map(key => bindings[key] ?? null);
  const revision = createHash('sha256').update(JSON.stringify([state.version, items, cues, stages.map(({ id, revision }) => [id, revision])])).digest('hex');
  return {
    ...publicState(state, items, currentIndex),
    currentIndex,
    cueError: state.status === 'live' ? state.cueError ?? null : null,
    needsSelection: state.status === 'live' && currentIndex === null,
    revision,
    cues,
    program: items,
  };
}

export function readLiveProgram(eventId: number, published: ProgramItem[]): PublicLiveProgram {
  const state = readStoredProgram(getDb(), eventId);
  const currentIndex = state.status === 'live' ? findCurrentIndex(state, published) : null;
  return publicState(state, published, currentIndex);
}

export function readGuestProgram(event: { id: number; slug: string; eventDate: string }, staff = false): GuestProgram {
  if (!staff && !hasEventStarted(event.eventDate)) {
    return { programVisible: false, program: [], liveProgram: { status: 'ready', current: null, next: null, startedAt: null } };
  }

  const db = getDb();
  const state = readStoredProgram(db, event.id);
  const program = readPublishedTimeline(event.id, event.slug, db);
  const index = state.status === 'live' ? findCurrentIndex(state, program) : null;
  return { programVisible: true, program, liveProgram: publicState(state, program, index) };
}

function panelState(db: Db, eventId: number, permissions: RundownPermissions, state: OperatorLiveProgram): LiveProgramPanelState {
  return {
    ...state, ...permissions, serverNow: Date.now(),
    assets: {
      customStages: permissions.canProject ? readStageLibrary(eventId, db) : [],
      slides: permissions.canProject ? rundownSlides(db, eventId) : { count: 0, ready: false, first: null },
      polls: permissions.canLaunchPolls ? rundownPolls(db, eventId) : [],
    },
  };
}

export function readOperatorLiveProgram(eventId: number, slug: string, permissions: RundownPermissions): LiveProgramPanelState {
  const db = getDb();
  const state = toOperatorState(readStoredProgram(db, eventId), readPublishedTimeline(eventId, slug, db), readBindings(db, eventId), readStageLibrary(eventId, db));
  return panelState(db, eventId, permissions, state);
}

function sendCue(db: Db, eventId: number, cue: RundownCue, now: number, stages: CustomStageDraft[]) {
  const timestamp = new Date(now).toISOString();
  switch (cue.kind) {
    case 'custom': {
      const stage = stages.find(entry => entry.id === cue.id);
      if (!stage) return false;
      publishScreenScene(db, eventId, customStageScene, timestamp, true, stage);
      break;
    }
    case 'scene':
      publishScreenScene(db, eventId, cue.scene, timestamp, true);
      break;
    case 'slides':
      launchStudioSlides(db, eventId, cue.auto, now);
      break;
    case 'poll':
      takeRundownPoll(db, eventId, cue.id);
      break;
  }
  return true;
}

export function readProjectorRundown(db: Db, event: RundownEvent & { eventDate: string }): ProjectorRundown | null {
  const dayStart = Date.parse(invitationDates(event.eventDate).opensAt ?? '');
  if (!Number.isFinite(dayStart)) return null;
  const items = readPublishedTimeline(event.id, event.slug, db);
  const bindings = readBindings(db, event.id);
  const state = readStoredProgram(db, event.id);
  const stages = readStageLibrary(event.id, db);
  const slides = readRundownSlideSequence(db, event.id);
  const stageFrame = readStageFrame(event.id, db).config;
  const countdown = readCountdownFrame(event.id, db);

  function visualFor(cue: RundownCue | undefined): RundownVisual | null {
    if (cue?.kind === 'scene') {
      if (cue.scene === customCountdownScene) return { scene: cue.scene, countdown };
      if (cue.scene === customStageScene) return { scene: cue.scene, stage: stageFrame };
      return { scene: cue.scene };
    }
    if (cue?.kind === 'custom') {
      const stage = stages.find(item => item.id === cue.id);
      return stage ? { scene: customStageScene, stage: stage.config } : null;
    }
    if (cue?.kind === 'slides' && slides) return { scene: 'slides', slides: { items: slides, auto: cue.auto } };
    return null;
  }

  return {
    dayStart,
    currentIndex: state.status === 'live' ? findCurrentIndex(state, items) : null,
    complete: state.status === 'complete',
    slots: rundownMomentKeys(items).map((key, index) => ({ item: items[index], visual: visualFor(bindings[key]) })),
  };
}

function isRundownRunning(screen: ScreenState) {
  return screen.autoRotate && !screen.isPaused && !screen.holdScene && !screen.emergencyMode;
}

export function advanceScheduledRundown(db: Db, event: RundownEvent, screen: ScreenState, now = Date.now()): ScreenState {
  if (!isRundownRunning(screen)) return screen;

  const date = db.select({ eventDate: events.eventDate }).from(events).where(eq(events.id, event.id)).get();
  const dayStart = Date.parse(invitationDates(date?.eventDate ?? '', now).opensAt ?? '');
  const minute = Math.floor((now - dayStart) / 60_000);
  if (!Number.isFinite(minute) || minute < 0 || minute >= 24 * 60) return screen;

  function dueMoment(items: ProgramItem[], state: StoredProgram) {
    if (state.status === 'complete') return -1;
    const index = items.reduce((latest, item, i) =>
      scheduleMinute(item.time) <= minute ? i : latest, -1);
    if (index < 0 || state.status !== 'live') return index;
    const current = findCurrentIndex(state, items);
    return current === index || state.moment.time > items[index].time ||
      (state.moment.time === items[index].time && current === null) ? -1 : index;
  }

  if (dueMoment(readPublishedTimeline(event.id, event.slug, db), readStoredProgram(db, event.id)) < 0) return screen;

  return db.transaction((tx: Db) => {
    const currentScreen = tx.select().from(screenSettings).where(eq(screenSettings.eventId, event.id)).get() ?? screen;
    if (!isRundownRunning(currentScreen)) return currentScreen;
    const state = readStoredProgram(tx, event.id);
    const items = readPublishedTimeline(event.id, event.slug, tx);
    const index = dueMoment(items, state);
    if (index < 0) return currentScreen;

    const cue = readBindings(tx, event.id)[rundownMomentKeys(items)[index]];
    let projected = false;
    let cueError: string | undefined;
    if (cue) {
      try {
        const stages = cue.kind === 'custom' ? readStageLibrary(event.id, tx) : [];
        projected = tx.transaction((inner: Db) => sendCue(inner, event.id, cue, now, stages));
        if (!projected) cueError = 'A cena guardada já não está disponível.';
      } catch (error) {
        if (!(error instanceof PollError || error instanceof SlideError)) throw error;
        cueError = error.message;
      }
    }

    const startedAt = new Date(now).toISOString();
    writeSetting(tx, liveProgramKey(event.id), {
      status: 'live', version: state.version + 1, index, moment: items[index], startedAt, cueError,
    } satisfies StoredProgram);

    if (projected) return tx.select().from(screenSettings).where(eq(screenSettings.eventId, event.id)).get() ?? currentScreen;
    return tx.update(screenSettings).set({
      version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: startedAt,
    }).where(eq(screenSettings.eventId, event.id)).returning().get() ?? currentScreen;
  }, { behavior: 'immediate' });
}

type ProgramResult = { state: LiveProgramPanelState; error?: string; status?: number };

export function updateLiveProgram(eventId: number, slug: string, revision: string, action: Action, permissions: RundownPermissions) {
  return getDb().transaction((tx: Db): ProgramResult => {
    const state = readStoredProgram(tx, eventId);
    const items = readPublishedTimeline(eventId, slug, tx);
    const bindings = readBindings(tx, eventId);
    const stages = readStageLibrary(eventId, tx);
    const current = toOperatorState(state, items, bindings, stages);
    const result = (error?: string, status = 409): ProgramResult => ({ state: panelState(tx, eventId, permissions, current), error, status });
    if (current.revision !== revision) return result('O programa mudou. Confere os momentos e tenta novamente.');

    if (action.type === 'take' || action.type === 'bind') {
      if (!permissions.canProject) return result('Acesso reservado ao operador audiovisual.', 403);
      if (!items[action.index]) return result('Seleciona um momento do programa publicado.');
      const cue = action.type === 'bind' ? action.cue : current.cues[action.index];
      if (cue?.kind === 'custom' && !stages.some(stage => stage.id === cue.id)) return result('A cena guardada não está disponível.');
      if (cue?.kind === 'poll' && !permissions.canLaunchPolls) return result('Sem permissão para gerir votações.', 403);
    }

    if (action.type === 'bind') {
      const configured = action.cue;
      if (configured?.kind === 'poll' && !rundownPolls(tx, eventId).some(poll => poll.id === configured.id)) {
        return result('A votação selecionada já não existe.');
      }
      const keys = rundownMomentKeys(items);
      const nextBindings = Object.fromEntries(keys.flatMap((key, index) => {
        const cue = index === action.index ? action.cue : current.cues[index];
        return cue ? [[key, cue]] : [];
      }));
      writeSetting(tx, cueKey(eventId), nextBindings);
      return { state: panelState(tx, eventId, permissions, toOperatorState(state, items, nextBindings, stages)) };
    }

    const time = Date.now();
    const now = new Date(time).toISOString();
    const version = state.version + 1;
    let updated: StoredProgram;
    let published = false;

    if (action.type === 'reset') {
      updated = { status: 'ready', version };
    } else if (action.type === 'complete') {
      if (state.status === 'complete') return result();
      if (state.status === 'ready') return result('Inicia o programa antes de o concluir.');
      updated = { status: 'complete', version };
    } else {
      const index = 'index' in action ? action.index :
        current.status === 'ready' ? 0 : current.currentIndex === null ? -1 : current.currentIndex + 1;
      const moment = items[index];
      if (!moment) return result('Seleciona um momento do programa publicado.');
      if (action.type === 'take') {
        const cue = current.cues[index];
        published = !!cue && sendCue(tx, eventId, cue, time, stages);
      } else if (current.currentIndex === index) {
        return result();
      }
      updated = { status: 'live', version, index, moment, startedAt: now };
    }

    writeSetting(tx, liveProgramKey(eventId), updated);
    if (!published) {
      tx.update(screenSettings)
        .set({
          version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: now,
          ...(action.type === 'reset' || action.type === 'complete' ? { autoRotate: false } : {}),
        }).where(eq(screenSettings.eventId, eventId)).run();
    }
    return { state: panelState(tx, eventId, permissions, toOperatorState(updated, items, bindings, stages)) };
  }, { behavior: 'immediate' }) as ProgramResult;
}
