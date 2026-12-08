import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { screenSettings, settings } from '@/db/schema';
import {
  DEFAULT_CUSTOM_COUNTDOWN,
  DEFAULT_CUSTOM_STAGE,
  type CustomCountdownConfig,
  type CustomStageConfig,
} from '@/lib/studio-custom-scenes';

const countdownKey = (eventId: number) => `studio:custom-countdown:${eventId}`;
const stageKey = (eventId: number) => `studio:custom-stage:${eventId}`;

export function readCustomCountdown(eventId: number, db = getDb()): CustomCountdownConfig {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, countdownKey(eventId))).get();
  if (!row?.value) return { ...DEFAULT_CUSTOM_COUNTDOWN };
  try {
    return { ...DEFAULT_CUSTOM_COUNTDOWN, ...(JSON.parse(row.value) as Partial<CustomCountdownConfig>) };
  } catch {
    return { ...DEFAULT_CUSTOM_COUNTDOWN };
  }
}

export function writeCustomCountdown(eventId: number, next: CustomCountdownConfig, db = getDb()): CustomCountdownConfig {
  const key = countdownKey(eventId);
  const value = JSON.stringify(next);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  db.update(screenSettings)
    .set({ version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: new Date().toISOString() })
    .where(eq(screenSettings.eventId, eventId))
    .run();
  return next;
}

export function readCustomStage(eventId: number, db = getDb()): CustomStageConfig {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, stageKey(eventId))).get();
  if (!row?.value) return { ...DEFAULT_CUSTOM_STAGE };
  try {
    return { ...DEFAULT_CUSTOM_STAGE, ...(JSON.parse(row.value) as Partial<CustomStageConfig>) };
  } catch {
    return { ...DEFAULT_CUSTOM_STAGE };
  }
}

export function writeCustomStage(eventId: number, next: CustomStageConfig, db = getDb()): CustomStageConfig {
  const key = stageKey(eventId);
  const value = JSON.stringify(next);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  db.update(screenSettings)
    .set({ version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: new Date().toISOString() })
    .where(eq(screenSettings.eventId, eventId))
    .run();
  return next;
}
