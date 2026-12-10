import 'server-only';
import { rememberScreenCut } from './screen-scene-server';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { getDb } from '@/db';
import { screenSettings, settings } from '@/db/schema';
import { clearActiveProjection } from '@/lib/projection-server';
import {
  liveSlideIndex, slideFrames, slideLayouts, slideLimit, slidePalettes, slideTransitions,
  type LiveSlides, type SlidePhoto, type StudioSlide,
} from '@/lib/studio-slides';

export const slidePhotos = sqliteTable('studio_slide_photos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventId: integer('event_id').notNull(),
  key: text('storage_key').notNull(),
  mime: text('mime').notNull(),
  name: text('name').notNull(),
});

export class SlideError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type Db = ReturnType<typeof getDb>;
type SlideDraft = { revision: number; slides: StudioSlide[] };
const draftKey = (eventId: number) => `slides:draft:${eventId}`;
const liveKey = (eventId: number) => `slides:live:${eventId}`;

function readValue<T>(db: Db, key: string): T | null {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return row ? JSON.parse(row.value) as T : null;
}

function writeValue(db: Db, key: string, data: unknown) {
  const value = JSON.stringify(data);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

function activeScene(db: Db, eventId: number): string | undefined {
  return db.select({ id: screenSettings.activeSceneId }).from(screenSettings).where(eq(screenSettings.eventId, eventId)).get()?.id;
}

function readDraft(db: Db, eventId: number): SlideDraft {
  return readValue<SlideDraft>(db, draftKey(eventId)) ?? { revision: 0, slides: [] };
}

export function readLiveSlides(eventId: number): LiveSlides | null {
  return readValue<LiveSlides>(getDb(), liveKey(eventId));
}

export function readSlideStudio(eventId: number) {
  const db = getDb();
  const photos: SlidePhoto[] = db.select({ id: slidePhotos.id, name: slidePhotos.name }).from(slidePhotos)
    .where(eq(slidePhotos.eventId, eventId)).orderBy(desc(slidePhotos.id)).all();
  return {
    ...readDraft(db, eventId), photos, timestamp: Date.now(),
    live: activeScene(db, eventId) === 'slides' ? readLiveSlides(eventId) : null,
  };
}

export function canReadLiveSlidePhoto(eventId: number, photoId: number) {
  return activeScene(getDb(), eventId) === 'slides' &&
    !!readLiveSlides(eventId)?.slides.some(slide => slide.photos.includes(photoId));
}

function validSlides(db: Db, eventId: number, input: unknown): StudioSlide[] {
  if (!Array.isArray(input) || input.length > slideLimit) throw new SlideError(`Podes guardar até ${slideLimit} slides.`);
  const ids = new Set<string>();
  const photos = new Set<number>();
  const slides = input.map((slide: StudioSlide) => {
    if (!slide || typeof slide.id !== 'string' || !/^[a-zA-Z0-9-]{1,50}$/.test(slide.id) || ids.has(slide.id) ||
      !Object.hasOwn(slideLayouts, slide.layout) || !Object.hasOwn(slidePalettes, slide.palette) ||
      !Object.hasOwn(slideTransitions, slide.transition) || typeof slide.title !== 'string' || slide.title.length > 75 ||
      typeof slide.caption !== 'string' || slide.caption.length > 180 ||
      !Number.isInteger(slide.duration) || slide.duration < 4 || slide.duration > 25 ||
      (slide.frame !== undefined && !Object.hasOwn(slideFrames, slide.frame)) ||
      (slide.fit !== 'cover' && slide.fit !== 'contain') ||
      !Array.isArray(slide.photos) || slide.photos.length > slideLayouts[slide.layout].slots ||
      slide.photos.some(photo => !Number.isSafeInteger(photo) || photo < 1) ||
      new Set(slide.photos).size !== slide.photos.length) throw new SlideError('Confere os textos, as fotografias e a duração dos slides.');
    ids.add(slide.id);
    slide.photos.forEach(id => photos.add(id));
    return {
      id: slide.id, layout: slide.layout, palette: slide.palette, transition: slide.transition, frame: slide.frame ?? 'classic',
      title: slide.title.trim(), caption: slide.caption.trim(), photos: slide.photos, fit: slide.fit, duration: slide.duration,
    };
  });
  if (photos.size) {
    const available = db.select({ id: slidePhotos.id }).from(slidePhotos)
      .where(and(eq(slidePhotos.eventId, eventId), inArray(slidePhotos.id, [...photos]))).all();
    if (available.length !== photos.size) throw new SlideError('Uma das fotografias não pertence a este evento.');
  }
  return slides;
}

function cutTo(db: Db, eventId: number, sceneId: string, now: number) {
  const timestamp = new Date(now).toISOString();
  const patch = { activeSceneId: sceneId, sceneStartedAt: timestamp, updatedAt: timestamp, stageStatus: 'no_ar' };
  db.insert(screenSettings).values({ eventId, ...patch }).onConflictDoUpdate({
    target: screenSettings.eventId,
    set: { ...patch, version: sql`${screenSettings.version} + 1` },
  }).run();
}

function hasCompleteSlides(draft: SlideDraft) {
  return draft.slides.length > 0 && draft.slides.every(slide => slide.title || slide.caption || slide.photos.length);
}

export function readRundownSlideSequence(db: Db, eventId: number) {
  const draft = readDraft(db, eventId);
  return hasCompleteSlides(draft) ? draft.slides : null;
}

export function rundownSlides(db: Db, eventId: number) {
  const draft = readDraft(db, eventId);
  return { count: draft.slides.length, ready: hasCompleteSlides(draft), first: draft.slides[0] ?? null };
}

export function launchStudioSlides(db: Db, eventId: number, auto: boolean, now: number, revision?: number) {
  const draft = readDraft(db, eventId);
  if (revision !== undefined && revision !== draft.revision) {
    throw new SlideError('O rascunho mudou. Reabre a secção antes de projetar.', 409);
  }
  if (!hasCompleteSlides(draft)) throw new SlideError('Guarda conteúdo em todos os slides antes de projetar.');

  const scene = activeScene(db, eventId);
  const live = scene === 'slides' ? readValue<LiveSlides>(db, liveKey(eventId)) : null;
  writeValue(db, liveKey(eventId), {
    slides: draft.slides, index: 0, startedAt: now, auto,
    returnScene: live?.returnScene ?? (scene === 'slides' ? 'welcome' : scene || 'welcome'),
  } satisfies LiveSlides);
  clearActiveProjection(db, eventId);
  rememberScreenCut(db, eventId, 'slides');
  cutTo(db, eventId, 'slides', now);
}

export function updateSlideStudio(eventId: number, body: Record<string, unknown>) {
  const db = getDb();
  db.transaction(() => {
    const now = Date.now();
    if (body.action === 'save') {
      const draft = readDraft(db, eventId);
      if (body.revision !== draft.revision) throw new SlideError('A sequência foi alterada noutro separador. Reabre a secção antes de editar.', 409);
      writeValue(db, draftKey(eventId), { revision: draft.revision + 1, slides: validSlides(db, eventId, body.slides) });
      return;
    }
    if (body.action === 'launch') {
      if (typeof body.revision !== 'number') throw new SlideError('Atualiza o rascunho antes de projetar.', 409);
      launchStudioSlides(db, eventId, body.auto === true, now, body.revision);
      return;
    }
    const live = activeScene(db, eventId) === 'slides' ? readValue<LiveSlides>(db, liveKey(eventId)) : null;
    if (!['previous', 'next', 'stop'].includes(String(body.action))) throw new SlideError('Ação inválida.');
    if (!live) throw new SlideError('Os slides já saíram do ar.', 409);
    if (body.action === 'stop') {
      db.delete(settings).where(eq(settings.key, liveKey(eventId))).run();
      cutTo(db, eventId, live.returnScene, now);
      return;
    }
    const current = liveSlideIndex(live, now);
    const index = Math.max(0, Math.min(live.slides.length - 1, current + (body.action === 'next' ? 1 : -1)));
    if (index !== current) {
      writeValue(db, liveKey(eventId), { ...live, index, startedAt: now });
      cutTo(db, eventId, 'slides', now);
    }
  }, { behavior: 'immediate' });
}
