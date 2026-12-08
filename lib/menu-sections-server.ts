import 'server-only';
import { and, asc, eq, ne } from 'drizzle-orm';
import { getDb } from '@/db';
import { menuItems, menuSections } from '@/db/schema';
import { menuCategories, type CustomMenuSection, type MenuGroup } from '@/lib/menu-categories';

const normalizeLabel = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');

function parseCustomSectionId(sectionId: string): number | null {
  const match = /^secao-(\d+)$/.exec(sectionId.trim());
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function readMenuSections(eventId: number, db = getDb()): CustomMenuSection[] {
  const rows: { id: number; group: MenuGroup; label: string }[] = db
    .select({ id: menuSections.id, group: menuSections.group, label: menuSections.label })
    .from(menuSections).where(eq(menuSections.eventId, eventId)).orderBy(asc(menuSections.id)).all();
  return rows.map(row => ({ ...row, id: `secao-${row.id}`, example: '' }));
}

export function createMenuSection(eventId: number, group: MenuGroup, label: string, db = getDb()) {
  const labelKey = normalizeLabel(label);
  if (menuCategories.some(category => category.group === group && normalizeLabel(category.label) === labelKey)) return null;
  return db.insert(menuSections).values({ eventId, group, label, labelKey })
    .onConflictDoNothing({ target: [menuSections.eventId, menuSections.group, menuSections.labelKey] })
    .returning({ id: menuSections.id }).get();
}

export function updateMenuSection(
  eventId: number,
  sectionId: string,
  group: MenuGroup,
  label: string,
  db = getDb()
): { ok: true; sectionId: `secao-${number}` } | { error: string; status: number } {
  const numId = parseCustomSectionId(sectionId);
  if (!numId) return { error: 'Secção inválida.', status: 400 };

  const existing = db
    .select({ id: menuSections.id })
    .from(menuSections)
    .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
    .get();
  if (!existing) return { error: 'Secção não encontrada.', status: 404 };

  const labelKey = normalizeLabel(label);
  if (menuCategories.some(category => category.group === group && normalizeLabel(category.label) === labelKey)) {
    return { error: 'Já existe uma secção padrão com este nome no grupo escolhido.', status: 409 };
  }

  const duplicate = db
    .select({ id: menuSections.id })
    .from(menuSections)
    .where(
      and(
        eq(menuSections.eventId, eventId),
        eq(menuSections.group, group),
        eq(menuSections.labelKey, labelKey),
        ne(menuSections.id, numId)
      )
    )
    .get();
  if (duplicate) {
    return { error: 'Já existe uma secção com este nome no grupo escolhido.', status: 409 };
  }

  db.update(menuSections)
    .set({ group, label, labelKey })
    .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
    .run();

  return { ok: true, sectionId: `secao-${numId}` };
}

export function deleteMenuSection(
  eventId: number,
  sectionId: string,
  db = getDb()
): { ok: true } | { error: string; status: number } {
  const numId = parseCustomSectionId(sectionId);
  if (!numId) return { error: 'Secção inválida.', status: 400 };

  const existing = db
    .select({ id: menuSections.id, group: menuSections.group })
    .from(menuSections)
    .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
    .get();
  if (!existing) return { error: 'Secção não encontrada.', status: 404 };

  const fallbackCategory = existing.group === 'comidas' ? 'prato_principal' : 'bebida';
  const storedCategory = `secao-${numId}`;

  db.transaction((tx: ReturnType<typeof getDb>) => {
    tx.update(menuItems)
      .set({ category: fallbackCategory })
      .where(and(eq(menuItems.eventId, eventId), eq(menuItems.category, storedCategory)))
      .run();
    tx.delete(menuSections)
      .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
      .run();
  }, { behavior: 'immediate' });

  return { ok: true };
}
