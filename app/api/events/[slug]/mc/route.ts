import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { settings } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { readPublishedTimeline } from '@/lib/event-program-server';
import { readLiveProgram } from '@/lib/live-program-server';
import { MC_BRIEF_LIMIT, type McBrief, type McPanelData } from '@/lib/mc-brief';
import { canEditMcBrief, hasPermission } from '@/lib/permissions';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ slug: string }> };

const keyFor = (eventId: number) => `event-program:mc:${eventId}`;

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function readBrief(db: ReturnType<typeof getDb>, eventId: number): McBrief {
  const record = db.select({ value: settings.value }).from(settings).where(eq(settings.key, keyFor(eventId))).get();
  if (!record?.value) return { instructions: '', activities: '', revision: 0 };
  try {
    const parsed = JSON.parse(record.value) as Partial<McBrief>;
    return {
      instructions: typeof parsed.instructions === 'string' ? parsed.instructions : '',
      activities: typeof parsed.activities === 'string' ? parsed.activities : '',
      revision: typeof parsed.revision === 'number' && Number.isSafeInteger(parsed.revision) ? parsed.revision : 0,
    };
  } catch {
    return { instructions: '', activities: '', revision: 0 };
  }
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const access = await getEventMembershipContext((await params).slug);
    if (!access) return reply({ error: 'Acesso reservado à equipa.' }, 403);

    const { event, role, permissions } = access;
    const canEdit = canEditMcBrief(role, permissions);
    const canReadBrief = canEdit || hasPermission(role, permissions, 'mc:view');
    const canReadProgramme = canEdit || hasPermission(role, permissions, 'program:view');
    if (!canReadBrief && !canReadProgramme) return reply({ error: 'Acesso reservado à equipa.' }, 403);

    const items = canReadProgramme ? readPublishedTimeline(event.id, event.slug) : null;
    const panel: McPanelData = {
      eventName: event.title, canEdit,
      programme: items ? { items, live: readLiveProgram(event.id, items) } : null,
      brief: canReadBrief ? readBrief(getDb(), event.id) : null,
    };
    return reply(panel);
  } catch (err) {
    console.error('[MC GET error]', err);
    return reply({ error: err instanceof Error ? err.message : 'Não foi possível carregar a área do MC.' }, 500);
  }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    const access = await getEventMembershipContext((await params).slug);
    if (!access || !canEditMcBrief(access.role, access.permissions)) {
      return reply({ error: 'Sem permissão para editar a área do MC.' }, 403);
    }
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const instructions = body?.instructions;
    const activities = body?.activities;
    const revision = body?.revision;
    if (typeof instructions !== 'string' || typeof activities !== 'string' ||
      instructions.length > MC_BRIEF_LIMIT || activities.length > MC_BRIEF_LIMIT ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
      return reply({ error: 'Confere as instruções e as brincadeiras.' }, 400);
    }

    const db = getDb();
    const saved = db.transaction((tx: ReturnType<typeof getDb>) => {
      const current = readBrief(tx, access.event.id);
      if (current.revision !== revision) return null;
      const brief: McBrief = { instructions: instructions.trim(), activities: activities.trim(), revision: revision + 1 };
      const key = keyFor(access.event.id);
      const value = JSON.stringify(brief);
      tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
      return brief;
    }, { behavior: 'immediate' });
    if (!saved) return reply({ error: 'As instruções foram alteradas noutro separador. Atualiza a página antes de guardar.' }, 409);

    return reply({ brief: saved });
  } catch (err) {
    console.error('[MC PUT error]', err);
    return reply({ error: err instanceof Error ? err.message : 'Não foi possível guardar a área do MC.' }, 500);
  }
}
