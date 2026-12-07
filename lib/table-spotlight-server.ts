import 'server-only';

import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { settings } from '@/db/schema';
import type { TableSpotlight } from './table-spotlight';

export const tableSpotlightKey = (eventId: number) => `studio:table-spotlight:${eventId}`;

type StoredSpotlight = TableSpotlight & { previousScene: string };

export function readTableSpotlight(eventId: number, db = getDb()): StoredSpotlight | null {
  const stored = db.select({ value: settings.value }).from(settings)
    .where(eq(settings.key, tableSpotlightKey(eventId))).get();
  if (!stored) return null;
  try {
    const data = JSON.parse(stored.value) as StoredSpotlight;
    return typeof data?.id === 'string' && Number.isSafeInteger(data.table?.id) && typeof data.table.name === 'string' &&
      typeof data.prompt === 'string' && typeof data.previousScene === 'string' ? data : null;
  } catch {
    return null;
  }
}

export function readPublicTableSpotlight(eventId: number): TableSpotlight | null {
  const spotlight = readTableSpotlight(eventId);
  if (!spotlight) return null;
  const { id, table, prompt } = spotlight;
  return { id, table, prompt };
}
