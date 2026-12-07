import 'server-only';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { getDb } from '@/db';
import { screenScenes, screenSettings } from '@/db/schema';
import { isManualScreenScene } from '@/lib/gala-scenes';
import { clearActiveProjection } from '@/lib/projection-server';

export function publishScreenScene(db: ReturnType<typeof getDb>, eventId: number, sceneId: string, now: string, clearStaged = false) {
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
