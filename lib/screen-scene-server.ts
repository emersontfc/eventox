import 'server-only';
import { sql } from 'drizzle-orm';
import type { getDb } from '@/db';
import { screenSettings } from '@/db/schema';
import { clearActiveProjection } from '@/lib/projection-server';

export function publishScreenScene(db: ReturnType<typeof getDb>, eventId: number, sceneId: string, now: string, clearStaged = false) {
  const scene = {
    activeSceneId: sceneId,
    ...(clearStaged ? { stagedSceneId: null } : {}),
    sceneStartedAt: now,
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
