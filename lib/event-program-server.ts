import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import { settings } from '../db/schema';
import { defaultProgram, type ProgramItem } from './event-program';

export const programKey = (id: number) => `event-program:${id}`;

export function readProgram(id: number, slug: string, db = getDb()) {
  const record = db.select({ value: settings.value }).from(settings).where(eq(settings.key, programKey(id))).get();
  const fallback = defaultProgram(slug);
  if (record) {
    const program = JSON.parse(record.value) as { draft: ProgramItem[]; published: ProgramItem[] };
    if (slug !== 'emerson') return program;

    const replacePresetCopy = (item: ProgramItem) => {
      if (item.title === 'Entrada Solene & Discursos de Homenagem') {
        const description = item.description === 'Entrada oficial do homenageado, palavras da família, colegas e mesa de honra.'
          ? fallback[1].description : item.description;
        return { ...item, title: fallback[1].title, description };
      }
      if (item.title === 'Brinde de Honra & Sessão Fotográfica') return { ...item, title: fallback[2].title };
      return item;
    };
    return { draft: program.draft.map(replacePresetCopy), published: program.published.map(replacePresetCopy) };
  }
  return { draft: fallback, published: fallback };
}

export function readPublishedTimeline(eventId: number, slug: string, db = getDb()) {
  return [...readProgram(eventId, slug, db).published].sort((a, b) => a.time.localeCompare(b.time));
}
