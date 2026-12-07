import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { menuSections } from '@/db/schema';
import { menuCategories, type CustomMenuSection, type MenuGroup } from '@/lib/menu-categories';

export function readMenuSections(eventId: number, db = getDb()): CustomMenuSection[] {
  const rows: { id: number; group: MenuGroup; label: string }[] = db
    .select({ id: menuSections.id, group: menuSections.group, label: menuSections.label })
    .from(menuSections).where(eq(menuSections.eventId, eventId)).orderBy(asc(menuSections.id)).all();
  return rows.map(row => ({ ...row, id: `secao-${row.id}`, example: '' }));
}

export function createMenuSection(eventId: number, group: MenuGroup, label: string, db = getDb()) {
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');
  const labelKey = normalize(label);
  if (menuCategories.some(category => category.group === group && normalize(category.label) === labelKey)) return null;
  return db.insert(menuSections).values({ eventId, group, label, labelKey })
    .onConflictDoNothing({ target: [menuSections.eventId, menuSections.group, menuSections.labelKey] })
    .returning({ id: menuSections.id }).get();
}
