import 'server-only';
import { and, asc, eq, ne } from 'drizzle-orm';
import { hasEventStarted } from '@/lib/guest-invitation';
import { getDb } from '@/db';
import { menuItems, menuSections, settings } from '@/db/schema';
import {
  menuCategories,
  type CustomMenuSection,
  type EffectiveMenuSection,
  type MenuCategory,
  type MenuGroup,
} from '@/lib/menu-categories';

const normalizeLabel = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');

type BaseSectionOverrides = {
  renamed: Record<string, { label: string; group: MenuGroup }>;
  deleted: string[];
};

const overridesKey = (eventId: number) => `menu-sections:overrides:${eventId}`;

function readBaseSectionOverrides(eventId: number, db = getDb()): BaseSectionOverrides {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, overridesKey(eventId))).get();
  if (!row?.value) return { renamed: {}, deleted: [] };
  try {
    const parsed = JSON.parse(row.value) as Partial<BaseSectionOverrides>;
    return {
      renamed: parsed.renamed && typeof parsed.renamed === 'object' ? parsed.renamed : {},
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted.map(String) : [],
    };
  } catch {
    return { renamed: {}, deleted: [] };
  }
}

function writeBaseSectionOverrides(eventId: number, data: BaseSectionOverrides, db = getDb()) {
  const key = overridesKey(eventId);
  const value = JSON.stringify(data);
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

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

export function readEffectiveMenuSections(eventId: number, db = getDb()): EffectiveMenuSection[] {
  const overrides = readBaseSectionOverrides(eventId, db);
  const deletedSet = new Set(overrides.deleted);
  const baseSections: EffectiveMenuSection[] = menuCategories
    .filter(cat => !deletedSet.has(cat.id))
    .map(cat => {
      const ov = overrides.renamed[cat.id];
      return {
        id: cat.id,
        group: ov?.group === 'comidas' || ov?.group === 'bebidas' ? ov.group : cat.group,
        label: ov?.label || cat.label,
        example: cat.example,
      };
    });
  const custom = readMenuSections(eventId, db);
  return [...baseSections, ...custom];
}

export function createMenuSection(eventId: number, group: MenuGroup, label: string, db = getDb()) {
  const labelKey = normalizeLabel(label);
  const effective = readEffectiveMenuSections(eventId, db);
  if (effective.some(category => category.group === group && normalizeLabel(category.label) === labelKey)) {
    return null;
  }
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
): { ok: true; sectionId: MenuCategory } | { error: string; status: number } {
  const labelKey = normalizeLabel(label);
  const effective = readEffectiveMenuSections(eventId, db);
  if (effective.some(cat => cat.id !== sectionId && cat.group === group && normalizeLabel(cat.label) === labelKey)) {
    return { error: 'Já existe uma secção com este nome no grupo escolhido.', status: 409 };
  }

  const baseCat = menuCategories.find(c => c.id === sectionId);
  if (baseCat) {
    const overrides = readBaseSectionOverrides(eventId, db);
    if (overrides.deleted.includes(sectionId)) {
      return { error: 'Secção não encontrada.', status: 404 };
    }
    overrides.renamed[sectionId] = { label, group };
    writeBaseSectionOverrides(eventId, overrides, db);
    return { ok: true, sectionId: baseCat.id };
  }

  const numId = parseCustomSectionId(sectionId);
  if (!numId) return { error: 'Secção inválida.', status: 400 };

  const existing = db
    .select({ id: menuSections.id })
    .from(menuSections)
    .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
    .get();
  if (!existing) return { error: 'Secção não encontrada.', status: 404 };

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
  const effective = readEffectiveMenuSections(eventId, db);
  const target = effective.find(s => s.id === sectionId);
  if (!target) return { error: 'Secção não encontrada.', status: 404 };
  if (effective.length <= 1) {
    return { error: 'O cardápio precisa de ter pelo menos uma secção ativa.', status: 400 };
  }

  const remaining = effective.filter(s => s.id !== sectionId);
  const fallback = remaining.find(s => s.group === target.group) ?? remaining[0];

  const baseCat = menuCategories.find(c => c.id === sectionId);
  if (baseCat) {
    db.transaction((tx: ReturnType<typeof getDb>) => {
      tx.update(menuItems)
        .set({ category: fallback.id })
        .where(and(eq(menuItems.eventId, eventId), eq(menuItems.category, sectionId)))
        .run();
      const overrides = readBaseSectionOverrides(eventId, tx);
      if (!overrides.deleted.includes(sectionId)) {
        overrides.deleted.push(sectionId);
      }
      delete overrides.renamed[sectionId];
      writeBaseSectionOverrides(eventId, overrides, tx);
    }, { behavior: 'immediate' });
    return { ok: true };
  }

  const numId = parseCustomSectionId(sectionId);
  if (!numId) return { error: 'Secção inválida.', status: 400 };

  db.transaction((tx: ReturnType<typeof getDb>) => {
    tx.update(menuItems)
      .set({ category: fallback.id })
      .where(and(eq(menuItems.eventId, eventId), eq(menuItems.category, sectionId)))
      .run();
    tx.delete(menuSections)
      .where(and(eq(menuSections.id, numId), eq(menuSections.eventId, eventId)))
      .run();
  }, { behavior: 'immediate' });

  return { ok: true };
}

export function readGuestMenu(event: { id: number; eventDate: string }, staff = false, db = getDb()) {
  if (!staff && !hasEventStarted(event.eventDate)) {
    return { menuVisible: false, menu: [], menuSections: [], effectiveSections: [] };
  }
  const eventId = event.id;
  const menu = db.select({
    id: menuItems.id, name: menuItems.name, category: menuItems.category,
    description: menuItems.description, stock: menuItems.stock, unit: menuItems.unit,
  }).from(menuItems).where(and(eq(menuItems.eventId, eventId), eq(menuItems.available, true))).all();
  return { menuVisible: true, menu, menuSections: readMenuSections(eventId, db), effectiveSections: readEffectiveMenuSections(eventId, db) };
}
