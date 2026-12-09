import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { screenSettings, settings } from '@/db/schema';
import {
  DEFAULT_CUSTOM_COUNTDOWN,
  DEFAULT_CUSTOM_STAGE,
  type CustomCountdownConfig,
  type CustomStageConfig,
  type CustomStageDraft,
  type CustomStageFrame,
} from '@/lib/studio-custom-scenes';

const countdownKey = (eventId: number) => `studio:custom-countdown:${eventId}`;
const countdownFrameKey = (eventId: number) => `studio:countdown-frame:${eventId}`;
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

export function readCountdownFrame(eventId: number, db = getDb()): CustomCountdownConfig {
  return readSetting<CustomCountdownConfig>(countdownFrameKey(eventId), db) ?? readCustomCountdown(eventId, db);
}

export function writeCustomCountdown(eventId: number, next: CustomCountdownConfig, db = getDb(), broadcast = true): CustomCountdownConfig {
  if (broadcast) writeSetting(countdownFrameKey(eventId), next, db);
  else if (!readSetting<CustomCountdownConfig>(countdownFrameKey(eventId), db)) {
    writeSetting(countdownFrameKey(eventId), readCountdownFrame(eventId, db), db);
  }
  const key = countdownKey(eventId);
  const value = JSON.stringify(next);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  if (broadcast) db.update(screenSettings)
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
  if (!readSetting<CustomStageFrame>(stageFrameKey(eventId), db)) writeStageFrame(eventId, readStageFrame(eventId, db), db);
  const value = JSON.stringify(next);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  db.update(screenSettings)
    .set({ version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: new Date().toISOString() })
    .where(eq(screenSettings.eventId, eventId))
    .run();
  return next;
}

const libraryKey = (eventId: number) => `studio:stage-library:${eventId}`;
const stageFrameKey = (eventId: number) => `studio:stage-frame:${eventId}`;

function readSetting<T>(key: string, db: ReturnType<typeof getDb>): T | null {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  try { return row ? JSON.parse(row.value) as T : null; } catch { return null; }
}

function writeSetting(key: string, data: unknown, db: ReturnType<typeof getDb>) {
  const value = JSON.stringify(data);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function readStageLibrary(eventId: number, db = getDb()): CustomStageDraft[] {
  return readSetting<CustomStageDraft[]>(libraryKey(eventId), db) ?? [];
}

export function writeStageLibrary(eventId: number, drafts: CustomStageDraft[], db = getDb()) {
  writeSetting(libraryKey(eventId), drafts, db);
}

export function readStageFrame(eventId: number, db = getDb()): CustomStageFrame {
  return readSetting<CustomStageFrame>(stageFrameKey(eventId), db) ??
    { name: 'Cena personalizável', config: readCustomStage(eventId, db) };
}

export function writeStageFrame(eventId: number, frame: CustomStageFrame, db = getDb()) {
  writeSetting(stageFrameKey(eventId), { name: frame.name, config: frame.config }, db);
}
