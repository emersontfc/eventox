import 'server-only';
import { customStageScene, type CustomStageDraft } from './studio-custom-scenes';
import { readStageLibrary } from './studio-custom-scenes-server';
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db';
import { screenSettings, settings } from '../db/schema';
import type { ProgramItem } from './event-program';
import { hasEventStarted } from './guest-invitation';
import { readProgram } from './event-program-server';
import { rundownPolls, takeRundownPoll } from './live-voting-server';
import { launchStudioSlides, rundownSlides } from './studio-slides-server';
import { publishScreenScene } from './screen-scene-server';
import { rundownMomentKeys, type RundownCue } from './studio-rundown';
import type { GuestProgram, LiveProgramPanelState, OperatorLiveProgram, PublicLiveProgram } from './live-program';

type StoredProgram =
  | { status: 'ready' | 'complete'; version: number }
  | { status: 'live'; version: number; moment: ProgramItem; index: number; startedAt: string };

type Action =
  | { type: 'select' | 'take'; index: number }
  | { type: 'bind'; index: number; cue: RundownCue | null }
  | { type: 'advance' | 'complete' | 'reset' };

const liveProgramKey = (eventId: number) => `event-program:live:${eventId}`;

type Db = ReturnType<typeof getDb>;
type CueBindings = Record<string, RundownCue>;
export type RundownPermissions = { canProject: boolean; canLaunchPolls: boolean };

const cueKey = (eventId: number) => `event-program:cues:${eventId}`;

function readBindings(db: Db, eventId: number): CueBindings {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, cueKey(eventId))).get();
  return row ? JSON.parse(row.value) as CueBindings : {};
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
  const program = readProgram(event.id, event.slug, db).published;
  const index = state.status === 'live' ? findCurrentIndex(state, program) : null;
  return { programVisible: true, program, liveProgram: publicState(state, program, index) };
}

function panelState(db: Db, eventId: number, permissions: RundownPermissions, state: OperatorLiveProgram): LiveProgramPanelState {
  return {
    ...state, ...permissions,
    assets: {
      customStages: permissions.canProject ? readStageLibrary(eventId, db) : [],
      slides: permissions.canProject ? rundownSlides(db, eventId) : { count: 0, ready: false, first: null },
      polls: permissions.canLaunchPolls ? rundownPolls(db, eventId) : [],
    },
  };
}

export function readOperatorLiveProgram(eventId: number, slug: string, permissions: RundownPermissions): LiveProgramPanelState {
  const db = getDb();
  const state = toOperatorState(readStoredProgram(db, eventId), readProgram(eventId, slug, db).published, readBindings(db, eventId), readStageLibrary(eventId, db));
  return panelState(db, eventId, permissions, state);
}

type ProgramResult = { state: LiveProgramPanelState; error?: string; status?: number };

export function updateLiveProgram(eventId: number, slug: string, revision: string, action: Action, permissions: RundownPermissions) {
  return getDb().transaction((tx: Db): ProgramResult => {
    const state = readStoredProgram(tx, eventId);
    const items = readProgram(eventId, slug, tx).published;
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
        if (cue?.kind === 'custom') {
          const stage = stages.find(entry => entry.id === cue.id);
          if (!stage) return result('A cena guardada não está disponível.');
          publishScreenScene(tx, eventId, customStageScene, now, true, stage);
        }
        if (cue?.kind === 'scene') publishScreenScene(tx, eventId, cue.scene, now, true);
        if (cue?.kind === 'slides') launchStudioSlides(tx, eventId, cue.auto, time);
        if (cue?.kind === 'poll') takeRundownPoll(tx, eventId, cue.id);
        published = !!cue;
      } else if (current.currentIndex === index) {
        return result();
      }
      updated = { status: 'live', version, index, moment, startedAt: now };
    }

    writeSetting(tx, liveProgramKey(eventId), updated);
    if (!published) {
      tx.update(screenSettings)
        .set({ version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: now })
        .where(eq(screenSettings.eventId, eventId)).run();
    }
    return { state: panelState(tx, eventId, permissions, toOperatorState(updated, items, bindings, stages)) };
  }, { behavior: 'immediate' }) as ProgramResult;
}
