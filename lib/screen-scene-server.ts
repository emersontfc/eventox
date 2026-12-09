import 'server-only';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { getDb } from '@/db';
import { screenScenes, screenSettings, settings } from '@/db/schema';
import { isManualScreenScene } from '@/lib/gala-scenes';
import { clearActiveProjection } from '@/lib/projection-server';

import { customStageScene, type CustomStageFrame } from '@/lib/studio-custom-scenes';
import { readStageFrame, writeStageFrame } from '@/lib/studio-custom-scenes-server';
import { liveCameraScene } from '@/lib/live-camera';

const previousKey = (eventId: number) => `studio:previous-cut:${eventId}`;
type PreviousCut = { sceneId: string; stage?: CustomStageFrame };
type Db = ReturnType<typeof getDb>;

export function readPreviousScene(db: Db, eventId: number): PreviousCut | null {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, previousKey(eventId))).get();
  try { return row ? JSON.parse(row.value) as PreviousCut : null; } catch { return null; }
}

export function rememberScreenCut(db: Db, eventId: number, nextSceneId: string, stage?: CustomStageFrame) {
  const current = db.select({ sceneId: screenSettings.activeSceneId }).from(screenSettings)
    .where(eq(screenSettings.eventId, eventId)).get();
  const sceneId = current?.sceneId || 'welcome';
  if (sceneId === liveCameraScene || (sceneId === nextSceneId && !stage)) return;
  if (sceneId === nextSceneId && stage && JSON.stringify(readStageFrame(eventId, db)) ===
    JSON.stringify({ name: stage.name, config: stage.config })) return;
  const previous: PreviousCut = { sceneId, ...(sceneId === customStageScene ? { stage: readStageFrame(eventId, db) } : {}) };
  const key = previousKey(eventId);
  const value = JSON.stringify(previous);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function restorePreviousScene(db: Db, eventId: number, now: string) {
  const previous = readPreviousScene(db, eventId);
  if (!previous) return null;
  const restored = publishScreenScene(db, eventId, previous.sceneId, now, true, previous.stage, false);
  if (restored) db.delete(settings).where(eq(settings.key, previousKey(eventId))).run();
  return restored;
}

export function publishScreenScene(db: ReturnType<typeof getDb>, eventId: number, sceneId: string, now: string, clearStaged = false, stage?: CustomStageFrame, remember = true) {
  if (remember) rememberScreenCut(db, eventId, sceneId, stage);
  if (stage && sceneId === customStageScene) writeStageFrame(eventId, stage, db);
  const scene = {
    activeSceneId: sceneId,
    ...(clearStaged ? { stagedSceneId: null } : {}),
    sceneStartedAt: now,
    autoRotate: false,
    isPaused: false,
    stageStatus: 'no_ar',
    updatedAt: now,
  };
  const result = db.insert(screenSettings).values({ eventId, ...scene })
    .onConflictDoUpdate({
      target: screenSettings.eventId,
      set: { ...scene, version: sql`${screenSettings.version} + 1` },
    })
    .returning({ activeSceneId: screenSettings.activeSceneId, version: screenSettings.version }).get();
  if (result) clearActiveProjection(db, eventId);
  return result;
}

type ScreenState = typeof screenSettings.$inferSelect;
type SceneInRotation = Pick<typeof screenScenes.$inferSelect, 'sceneType'>;

export function advanceScreenIfDue(
  db: ReturnType<typeof getDb>,
  state: ScreenState,
  scenes?: SceneInRotation[],
): ScreenState {
  const now = Date.now();
  const elapsed = now - Date.parse(state.sceneStartedAt ?? '');
  if (!state.autoRotate || state.isPaused || state.holdScene || state.emergencyMode ||
    isManualScreenScene(state.activeSceneId) || !state.sceneStartedAt ||
    !(elapsed >= (state.sceneDurationSeconds || state.rotateInterval || 15) * 1000)) {
    return state;
  }

  const active: SceneInRotation[] = scenes ?? db.select({ sceneType: screenScenes.sceneType }).from(screenScenes)
    .where(and(eq(screenScenes.eventId, state.eventId), eq(screenScenes.isActive, true)))
    .orderBy(asc(screenScenes.position), asc(screenScenes.id)).all();
  if (active.length < 2) return state;

  const index = active.findIndex(scene => scene.sceneType === state.activeSceneId);
  const timestamp = new Date(now).toISOString();
  const updated = db.update(screenSettings)
    .set({
      activeSceneId: active[(index + 1) % active.length].sceneType,
      sceneStartedAt: timestamp,
      updatedAt: timestamp,
      version: sql`${screenSettings.version} + 1`,
    })
    .where(and(
      eq(screenSettings.eventId, state.eventId),
      eq(screenSettings.version, state.version),
      eq(screenSettings.sceneStartedAt, state.sceneStartedAt),
      eq(screenSettings.activeSceneId, state.activeSceneId),
      eq(screenSettings.autoRotate, true),
      eq(screenSettings.isPaused, false),
      eq(screenSettings.holdScene, false),
      eq(screenSettings.emergencyMode, false),
    )).returning().get();
  return updated ?? db.select().from(screenSettings).where(eq(screenSettings.eventId, state.eventId)).get() ?? state;
}
