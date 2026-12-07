import { NextResponse } from 'next/server';
import { getDb } from '../../../db';
import { events, guestTables, guests, orders, settings, screenSettings } from '../../../db/schema';
import { eq, and, ne, count, notLike, gt, sql, isNull, isNotNull } from 'drizzle-orm';
import { hasPermission } from '../../../lib/permissions';
import { planGuestImport } from '../../../lib/guest-import';
import { hashPasscode, getEventMembershipContext, type EventMembershipContext } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

function getSlug(request: Request) {
  const url = new URL(request.url);
  return (url.searchParams.get('slug') || request.headers.get('x-event-slug') || 'emerson').toLowerCase().trim();
}

function canDeleteGuests(access: EventMembershipContext) {
  return !access.authenticatedByPasscode && access.event.ownerId === access.user.id;
}

async function recordArrivalForScreen(db: ReturnType<typeof getDb>, eventId: number, guestId: number) {
  try {
    const key = `arrivals:order:${eventId}`;
    const [existing] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
    let ids: number[] = [];
    if (existing?.value) {
      try {
        const parsed = JSON.parse(existing.value);
        if (Array.isArray(parsed)) ids = parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0);
      } catch {}
    }
    const nextIds = [guestId, ...ids.filter((id) => id !== guestId)].slice(0, 12);
    await db
      .insert(settings)
      .values({ key, value: JSON.stringify(nextIds) })
      .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(nextIds) } });

    await db
      .update(screenSettings)
      .set({ version: sql`coalesce(${screenSettings.version}, 0) + 1`, updatedAt: new Date().toISOString() })
      .where(eq(screenSettings.eventId, eventId));
  } catch {
    // Non-blocking screen sync
  }
}

export async function GET(request: Request) {
  const slug = getSlug(request);
  const access = await getEventMembershipContext(slug);
  if (!access) return NextResponse.json({ error: 'Acesso reservado à equipa' }, { status: 403 });
  const can = (permission: string) => hasPermission(access.role, access.permissions, permission);

  try {
    const db = getDb();
    const event = access.event;
    const eventId = event.id;
    const [tables, people, deletedPeople, prefs, orderSummary] = await Promise.all([
      can('tables:view') || can('guests:view') || can('hospitality:view')
        ? db.select().from(guestTables).where(eq(guestTables.eventId, eventId)) : [],
      can('guests:view') || can('hospitality:view')
        ? db.select().from(guests).where(and(eq(guests.eventId, eventId), isNull(guests.deletedAt))) : [],
      can('guests:view')
        ? db.select().from(guests).where(and(eq(guests.eventId, eventId), isNotNull(guests.deletedAt))) : [],
      can('event:manage') ? db.select().from(settings).where(notLike(settings.key, 'event-program:%')) : [],
      can('hospitality:view') ? db.select({ total: count() }).from(orders)
        .where(and(eq(orders.eventId, eventId), eq(orders.status, 'pendente'))) : [],
    ]);

    const settingsObj = Object.fromEntries(prefs.map((x: any) => [x.key, x.value]));
    if (event) {
      settingsObj.eventName = event.title;
      settingsObj.eventDate = event.eventDate;
      settingsObj.venue = event.venue;
      settingsObj.hostName = event.hostName;
      settingsObj.description = event.description;
      settingsObj.slug = event.slug;
      settingsObj.passcode = '';
      settingsObj.photoAlbumUrl = event.photoAlbumUrl || '';
    }

    return NextResponse.json({
      tables,
      guests: people,
      deletedGuests: deletedPeople,
      canDeleteGuests: canDeleteGuests(access),
      pendingOrders: orderSummary[0]?.total ?? 0,
      settings: settingsObj,
      event: event ? {
        id: event.id,
        slug: event.slug,
        title: event.title,
        hostName: event.hostName,
        eventDate: event.eventDate,
        venue: event.venue,
        description: event.description,
        coverTheme: event.coverTheme,
        photoAlbumUrl: event.photoAlbumUrl || '',
      } : null,
    });
  } catch (e) {
    return NextResponse.json({ error: 'Não foi possível carregar os dados.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const slug = getSlug(request);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 }); }

  try {
    const action = String(body.action || '');
    const permissions: Record<string, string> = {
      'guest-import': 'guests:create',
      'guest-save': Number(body.id) > 0 ? 'guests:edit' : 'guests:create',
      'guest-move': 'guests:edit',
      'guest-status': body.status === 'presente' ? 'guests:checkin' : 'guests:rsvp',
      'table-save': Number(body.id) > 0 ? 'tables:edit' : 'tables:create',
      'table-create': 'tables:create',
      'table-rename': 'tables:edit',
      'table-delete': 'tables:delete',
      settings: 'event:manage',
    };
    const permission = Object.hasOwn(permissions, action) ? permissions[action] : undefined;
    const deletionAction = ['guest-delete', 'guest-delete-permanently', 'guest-restore'].includes(action);
    if (!permission && !deletionAction) return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 });
    const access = await getEventMembershipContext(slug);
    if (!access || (permission && !hasPermission(access.role, access.permissions, permission))) {
      return NextResponse.json({ error: 'Sem permissão para esta ação.' }, { status: 403 });
    }
    if (deletionAction && !canDeleteGuests(access)) {
      return NextResponse.json({ error: 'Só a conta que criou o evento pode eliminar ou restaurar convidados.' }, { status: 403 });
    }
    const db = getDb();
    const event = access.event;
    const eventId = event.id;

    if (action === 'guest-import') {
      if (typeof body.text !== 'string' || body.text.length > 1000000) throw new Error('Lista inválida ou demasiado grande.');
      const [tables, existing] = await Promise.all([
        db.select().from(guestTables).where(eq(guestTables.eventId, eventId)),
        db.select().from(guests).where(and(eq(guests.eventId, eventId), isNull(guests.deletedAt))),
      ]);
      const plan = planGuestImport(body.text, tables, existing, body.skipDuplicates !== false);
      if (plan.errors.length) throw new Error(plan.errors.slice(0, 5).join(' '));
      if (!plan.records.length) throw new Error('Não há novos convidados para adicionar.');

      const timestamp = new Date().toISOString();
      const inserts = [];
      for (let i = 0; i < plan.records.length; i += 10) {
        inserts.push(db.insert(guests).values(plan.records.slice(i, i + 10).map(g => ({ ...g, eventId, createdAt: timestamp }))));
      }
      if (typeof (db as any).batch === 'function') {
        await (db as any).batch(inserts);
      } else {
        await Promise.all(inserts);
      }
      return NextResponse.json({ ok: true, imported: plan.records.length, skipped: plan.skipped });
    } else if (action === 'guest-save') {
      const id = Number(body.id || 0), tableId = Number(body.tableId), seat = Number(body.seat);
      const name = String(body.name || '').trim().slice(0, 120);
      const status = String(body.status || 'pendente');
      if (!name || !Number.isInteger(tableId) || !Number.isInteger(seat) || seat < 1 || !['pendente', 'confirmado', 'recusado', 'presente'].includes(status)) {
        throw new Error('Verifica nome, mesa, lugar e estado.');
      }

      const [targetTable] = await db.select().from(guestTables).where(and(eq(guestTables.id, tableId), eq(guestTables.eventId, eventId))).limit(1);
      if (!targetTable) throw new Error('Mesa não encontrada.');
      if (seat > targetTable.capacity) {
        throw new Error(`A mesa "${targetTable.name}" tem apenas ${targetTable.capacity} lugares. O lugar #${seat} não existe.`);
      }

      const record = {
        eventId,
        name,
        tableId,
        seat,
        status,
        phone: String(body.phone || '').slice(0, 50),
        notes: String(body.notes || '').slice(0, 500),
      };

      const occupied = await db.select().from(guests).where(and(eq(guests.eventId, eventId), eq(guests.tableId, tableId), eq(guests.seat, seat), isNull(guests.deletedAt))).limit(1);
      if (occupied.length && occupied[0].id !== id) throw new Error('Este lugar já está ocupado.');

      if (id) {
        const existing = await db.select().from(guests).where(and(eq(guests.id, id), eq(guests.eventId, eventId), isNull(guests.deletedAt))).limit(1);
        if (!existing.length) throw new Error('Convidado não encontrado.');
        const [updated] = await db.update(guests).set(record)
          .where(and(eq(guests.id, id), eq(guests.eventId, eventId), isNull(guests.deletedAt)))
          .returning({ id: guests.id });
        if (!updated) throw new Error('Convidado não encontrado.');
        if (status === 'presente' && existing[0].status !== 'presente') {
          await recordArrivalForScreen(db, eventId, id);
        }
      } else {
        const [inserted] = await db.insert(guests).values({ ...record, createdAt: new Date().toISOString() }).returning({ id: guests.id });
        if (status === 'presente' && inserted?.id) {
          await recordArrivalForScreen(db, eventId, inserted.id);
        }
      }
    } else if (action === 'guest-move') {
      const id = Number(body.id), tableId = Number(body.tableId), seat = Number(body.seat);
      const fromTableId = Number(body.fromTableId), fromSeat = Number(body.fromSeat);
      const targetId = body.guestId === null ? null : Number(body.guestId);
      if (![id, tableId, seat, fromTableId, fromSeat].every(value => Number.isSafeInteger(value) && value > 0) ||
          (targetId !== null && (!Number.isSafeInteger(targetId) || targetId < 1 || targetId === id))) {
        throw new Error('Confere os lugares selecionados.');
      }

      db.transaction((tx: typeof db) => {
        const source = tx.select().from(guests)
          .where(and(eq(guests.id, id), eq(guests.eventId, eventId), isNull(guests.deletedAt))).get();
        const table = tx.select().from(guestTables)
          .where(and(eq(guestTables.id, tableId), eq(guestTables.eventId, eventId))).get();
        const occupant = tx.select().from(guests)
          .where(and(eq(guests.eventId, eventId), eq(guests.tableId, tableId), eq(guests.seat, seat), isNull(guests.deletedAt))).get();
        if (!source || source.tableId !== fromTableId || source.seat !== fromSeat ||
            !table || seat > table.capacity || (occupant?.id ?? null) !== targetId) {
          throw new Error('Os lugares mudaram desde a seleção. Escolhe novamente.');
        }

        const updateSeat = (guestId: number, nextTableId: number, nextSeat: number) => {
          tx.update(guests).set({ tableId: nextTableId, seat: nextSeat })
            .where(and(eq(guests.id, guestId), eq(guests.eventId, eventId))).run();
        };
        if (occupant) {
          const originalTable = tx.select().from(guestTables)
            .where(and(eq(guestTables.id, fromTableId), eq(guestTables.eventId, eventId))).get();
          if (!originalTable || fromSeat > originalTable.capacity) {
            throw new Error('O lugar de origem já não está disponível para troca.');
          }
          // Vacate the original seat inside the transaction so the unique constraint holds during the swap.
          updateSeat(source.id, fromTableId, -source.id);
          updateSeat(occupant.id, fromTableId, fromSeat);
        }
        updateSeat(source.id, tableId, seat);
      }, { behavior: 'immediate' });
    } else if (action === 'guest-status') {
      const id = Number(body.id);
      const status = String(body.status);
      if (!Number.isSafeInteger(id) || id < 1 || !['confirmado', 'presente'].includes(status)) {
        throw new Error('Convidado ou estado inválido.');
      }
      const [updated] = await db.update(guests).set({ status })
        .where(and(eq(guests.id, id), eq(guests.eventId, eventId), isNull(guests.deletedAt), ne(guests.status, 'presente')))
        .returning({ id: guests.id });
      if (!updated) {
        return NextResponse.json({ error: 'A entrada já foi registada ou o convidado deixou de estar disponível.' }, { status: 409 });
      }
      if (status === 'presente') {
        await recordArrivalForScreen(db, eventId, updated.id);
      }
    } else if (deletionAction) {
      const id = Number(body.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('Convidado inválido.');
      const deletedAt = body.deletedAt;
      if (action !== 'guest-delete' && (typeof deletedAt !== 'string' || !deletedAt)) {
        throw new Error('Atualiza a lista e seleciona um convidado eliminado.');
      }

      const changed = db.transaction((tx: typeof db) => {
        const target = and(eq(guests.id, id), eq(guests.eventId, eventId),
          action === 'guest-delete' ? isNull(guests.deletedAt) : eq(guests.deletedAt, String(deletedAt)));
        const guest = tx.select().from(guests).where(target).get();
        if (!guest) return false;

        if (action === 'guest-delete') {
          tx.update(guests).set({ deletedAt: new Date().toISOString() }).where(target).run();
        } else if (action === 'guest-restore') {
          const tableId = Number(body.tableId), seat = Number(body.seat);
          const table = tx.select().from(guestTables)
            .where(and(eq(guestTables.id, tableId), eq(guestTables.eventId, eventId))).get();
          if (!table || !Number.isSafeInteger(seat) || seat < 1 || seat > table.capacity) {
            throw new Error('Seleciona uma mesa e um lugar válidos para restaurar o convidado.');
          }
          tx.update(guests).set({ deletedAt: null, tableId, seat }).where(target).run();
        } else {
          tx.update(orders).set({
            guestId: null,
            guestName: sql`coalesce(nullif(${orders.guestName}, ''), ${guest.name})`,
          }).where(eq(orders.guestId, id)).run();
          tx.delete(guests).where(target).run();
        }

        tx.update(screenSettings).set({
          version: sql`coalesce(${screenSettings.version}, 0) + 1`,
          updatedAt: new Date().toISOString(),
        }).where(eq(screenSettings.eventId, eventId)).run();
        return true;
      }, { behavior: 'immediate' });
      if (!changed) {
        return NextResponse.json({ error: 'O convidado mudou de estado. Atualiza a lista e tenta novamente.' }, { status: 409 });
      }
    } else if (action === 'table-save' || action === 'table-create' || action === 'table-rename') {
      const id = Number(body.id || 0);
      const name = String(body.name || '').trim().slice(0, 90);
      const capacity = body.capacity === undefined && action === 'table-rename' ? undefined
        : Number(body.capacity ?? (name.toLowerCase().includes('honra') ? 4 : 10));
      if (!name || !Number.isSafeInteger(id) || id < 0 || (action === 'table-create' && id !== 0) || (action === 'table-rename' && !id) ||
          (capacity !== undefined && (!Number.isSafeInteger(capacity) || capacity < 2 || capacity > 30))) {
        throw new Error('Confere o nome e a capacidade da mesa.');
      }

      db.transaction((tx: typeof db) => {
        if (action === 'table-create' || !id) {
          tx.insert(guestTables).values({ eventId, name, capacity }).run();
          return;
        }
        const table = tx.select().from(guestTables)
          .where(and(eq(guestTables.id, id), eq(guestTables.eventId, eventId))).get();
        if (!table) throw new Error('Mesa não encontrada.');
        if (capacity !== undefined) {
          const outside = tx.select({ id: guests.id }).from(guests)
            .where(and(eq(guests.eventId, eventId), eq(guests.tableId, id), isNull(guests.deletedAt), gt(guests.seat, capacity))).get();
          if (outside) throw new Error('Move os convidados dos lugares que ficariam fora da nova capacidade.');
        }
        tx.update(guestTables).set({ name, ...(capacity !== undefined ? { capacity } : {}) })
          .where(and(eq(guestTables.id, id), eq(guestTables.eventId, eventId))).run();
      }, { behavior: 'immediate' });
    } else if (action === 'table-delete') {
      const id = Number(body.id);
      if (!Number.isInteger(id) || id < 1) throw new Error('Mesa inválida.');
      db.transaction((tx: typeof db) => {
        const seatedGuests = tx.select({ deletedAt: guests.deletedAt }).from(guests)
          .where(and(eq(guests.tableId, id), eq(guests.eventId, eventId))).all();
        if (seatedGuests.some((guest: { deletedAt: string | null }) => guest.deletedAt === null)) {
          throw new Error('Move os convidados que estão nesta mesa antes de a eliminar.');
        }
        if (seatedGuests.length > 0) {
          throw new Error('Há convidados eliminados ligados a esta mesa. Restaura-os noutra mesa ou elimina-os definitivamente primeiro.');
        }
        tx.delete(guestTables).where(and(eq(guestTables.id, id), eq(guestTables.eventId, eventId))).run();
      }, { behavior: 'immediate' });
    } else if (action === 'settings') {
      const eventDate = String(body.eventDate || '');
      const eventName = String(body.eventName || '').trim().slice(0, 100);
      const venue = String(body.venue || '').trim().slice(0, 150);
      const hostName = String(body.hostName || '').trim().slice(0, 100);
      const description = String(body.description || '').trim().slice(0, 500);
      const passcode = String(body.passcode || '').trim().slice(0, 50);
      const photoAlbumUrl = typeof body.photoAlbumUrl === 'string' ? body.photoAlbumUrl.trim().slice(0, 500) : undefined;

      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(eventDate) || !eventName) throw new Error('Data ou nome do evento inválido.');

      if (event) {
        await db.update(events).set({
          title: eventName,
          eventDate,
          venue,
          ...(hostName ? { hostName } : {}),
          ...(description ? { description } : {}),
          ...(passcode ? { passcode: hashPasscode(passcode) } : {}),
          ...(photoAlbumUrl !== undefined ? { photoAlbumUrl } : {}),
        }).where(eq(events.id, eventId));
      }

      const settingsEntries: Record<string, string> = { eventDate, eventName, venue, hostName, description };
      if (photoAlbumUrl !== undefined) settingsEntries.photoAlbumUrl = photoAlbumUrl;
      if (body.dressCode !== undefined) settingsEntries.dressCode = String(body.dressCode || '').trim().slice(0, 500);
      if (body.dressCodeColors !== undefined) settingsEntries.dressCodeColors = String(body.dressCodeColors || '').trim().slice(0, 300);
      for (const [key, value] of Object.entries(settingsEntries)) {
        await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
      }
    } else {
      throw new Error('Ação desconhecida.');
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível guardar.';
    return NextResponse.json({ error: message.includes('UNIQUE') ? 'Este lugar já está ocupado.' : message }, { status: 400 });
  }
}
