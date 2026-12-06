import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { events, liveInteractions, screenSettings } from '@/db/schema';
import { eq, and, desc, inArray, ne, or, sql } from 'drizzle-orm';
import { getEventMembershipContext, isEventAdmin } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { WORD_CLOUD_MAX_LENGTH } from '@/lib/word-cloud';

export const dynamic = 'force-dynamic';

async function canModerate(slug: string) {
  if (await isEventAdmin(slug, 'games:host')) return true;
  const context = await getEventMembershipContext(slug);
  return !!context && hasPermission(context.role, context.permissions, 'messages:moderate');
}

function refreshScreen(db: ReturnType<typeof getDb>, eventId: number, now: string) {
  db.update(screenSettings)
    .set({ version: sql`${screenSettings.version} + 1`, updatedAt: now })
    .where(eq(screenSettings.eventId, eventId)).run();
}

// GET: List public interactions or the operator's moderation queue
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const { searchParams } = new URL(request.url);
    const typeFilter = searchParams.get('type'); // 'wordcloud' | 'poll' | 'qa'

    const db = getDb();
    const [event] = await db.select().from(events).where(eq(events.slug, slug.toLowerCase().trim())).limit(1);

    if (!event) {
      return NextResponse.json({ error: 'Evento não encontrado.' }, { status: 404 });
    }

    const manage = searchParams.get('manage') === '1';
    if (manage && !(await canModerate(slug))) {
      return NextResponse.json({ error: 'Permissão insuficiente para moderar.' }, { status: 403 });
    }

    const visible = inArray(liveInteractions.status, ['aprovado', 'exibido']);
    const rows = await db.select().from(liveInteractions).where(and(
      eq(liveInteractions.eventId, event.id),
      typeFilter ? eq(liveInteractions.type, typeFilter) : undefined,
      manage ? ne(liveInteractions.status, 'rejeitado') : or(ne(liveInteractions.type, 'wordcloud'), visible),
    )).orderBy(
      manage ? desc(sql`${liveInteractions.status} = 'pendente'`) : desc(liveInteractions.votes),
      desc(liveInteractions.id),
    ).limit(100);

    return NextResponse.json({ items: rows });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao listar interações.' },
      { status: 500 }
    );
  }
}

// POST: Submit word cloud, vote poll, submit question or upvote
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const db = getDb();
    const [event] = await db.select().from(events).where(eq(events.slug, slug.toLowerCase().trim())).limit(1);

    if (!event) {
      return NextResponse.json({ error: 'Evento não encontrado.' }, { status: 404 });
    }

    const body = await request.json() as {
      action?: 'submit' | 'upvote' | 'moderate' | 'create-poll';
      type?: 'wordcloud' | 'poll' | 'qa' | 'song_vote';
      content?: string;
      senderName?: string;
      tableNumber?: string;
      id?: number;
      status?: 'pendente' | 'aprovado' | 'rejeitado' | 'exibido';
      pollOptions?: string[];
      pollTitle?: string;
    };

    const now = new Date().toISOString();
    const action = body.action || 'submit';

    // 1. Participant submits a Word, Question, or Song Vote
    if (action === 'submit') {
      const type = body.type || 'wordcloud';
      const rawContent = typeof body.content === 'string' ? body.content.trim() : '';
      const content = type === 'wordcloud' ? rawContent.replace(/\s+/gu, ' ') : rawContent.slice(0, 200);
      const senderName = (body.senderName || 'Convidado Anónimo').trim().slice(0, 50);
      const tableNumber = (body.tableNumber || '').trim().slice(0, 10);

      if (!content) {
        return NextResponse.json({ error: 'Conteúdo obrigatório.' }, { status: 400 });
      }

      if (type === 'wordcloud' && content.length > WORD_CLOUD_MAX_LENGTH) {
        return NextResponse.json({ error: `Usa até ${WORD_CLOUD_MAX_LENGTH} caracteres.` }, { status: 400 });
      }

      if (type === 'wordcloud') {
        const saved = db.transaction((tx: ReturnType<typeof getDb>) => {
          const existing = tx.update(liveInteractions)
            .set({ votes: sql`max(1, coalesce(${liveInteractions.votes}, 1)) + 1` })
            .where(eq(liveInteractions.id, tx
              .select({ id: liveInteractions.id })
              .from(liveInteractions)
              .where(and(
                eq(liveInteractions.eventId, event.id),
                eq(liveInteractions.type, 'wordcloud'),
                ne(liveInteractions.status, 'rejeitado'),
                sql`lower(${liveInteractions.content}) = lower(${content})`,
              )).orderBy(desc(liveInteractions.id)).limit(1)))
            .returning({ id: liveInteractions.id, status: liveInteractions.status }).get();

          const entry = existing ?? tx.insert(liveInteractions).values({
            eventId: event.id,
            type,
            senderName,
            tableNumber: tableNumber || null,
            content,
            votes: 1,
            status: 'pendente',
            createdAt: now,
          }).returning({ id: liveInteractions.id, status: liveInteractions.status }).get();
          refreshScreen(tx, event.id, now);
          return entry;
        });

        return NextResponse.json({ ok: true, ...saved });
      }

      const [newInteraction] = await db
        .insert(liveInteractions)
        .values({
          eventId: event.id,
          type,
          senderName,
          tableNumber: tableNumber || null,
          content,
          votes: 1,
          status: 'aprovado',
          createdAt: now,
        })
        .returning();

      return NextResponse.json({ ok: true, status: newInteraction.status, interaction: newInteraction });
    }

    // 2. Upvote an interaction (e.g. Q&A or Poll option)
    if (action === 'upvote' && body.id) {
      const [item] = await db
        .select()
        .from(liveInteractions)
        .where(and(eq(liveInteractions.id, body.id), eq(liveInteractions.eventId, event.id)))
        .limit(1);

      if (!item || item.type === 'wordcloud') {
        return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
      }

      const nextVotes = (item.votes || 0) + 1;
      await db
        .update(liveInteractions)
        .set({ votes: nextVotes })
        .where(eq(liveInteractions.id, item.id));

      return NextResponse.json({ ok: true, id: item.id, votes: nextVotes });
    }

    // 3. Moderator / Operator moderation
    if (action === 'moderate' && body.id) {
      const interactionId = body.id;
      if (!(await canModerate(slug))) {
        return NextResponse.json({ error: 'Permissão insuficiente para moderar.' }, { status: 403 });
      }

      const targetStatus = body.status ?? 'aprovado';
      if (!['pendente', 'aprovado', 'rejeitado', 'exibido'].includes(targetStatus)) {
        return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 });
      }
      const updated = db.transaction((tx: ReturnType<typeof getDb>) => {
        const result = tx.update(liveInteractions)
          .set({ status: targetStatus, displayedAt: targetStatus === 'exibido' ? now : null })
          .where(and(eq(liveInteractions.id, interactionId), eq(liveInteractions.eventId, event.id)))
          .run();
        if (result.changes) refreshScreen(tx, event.id, now);
        return result.changes;
      });
      if (!updated) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });

      return NextResponse.json({ ok: true, status: targetStatus });
    }

    // 4. Create Live Poll (Operator)
    if (action === 'create-poll' && body.pollTitle && Array.isArray(body.pollOptions)) {
      const isOwnerOrAdmin = await isEventAdmin(slug, 'games:host');
      const authContext = await getEventMembershipContext(slug);

      if (!isOwnerOrAdmin && (!authContext || !hasPermission(authContext.role, authContext.permissions, 'games:manage'))) {
        return NextResponse.json({ error: 'Permissão insuficiente para criar votação.' }, { status: 403 });
      }

      // Clear previous active polls for this event
      await db
        .update(liveInteractions)
        .set({ status: 'rejeitado' })
        .where(and(eq(liveInteractions.eventId, event.id), eq(liveInteractions.type, 'poll')));

      for (const opt of body.pollOptions) {
        if (!opt?.trim()) continue;
        await db.insert(liveInteractions).values({
          eventId: event.id,
          type: 'poll',
          senderName: body.pollTitle.trim(),
          content: opt.trim(),
          votes: 0,
          status: 'aprovado',
          createdAt: now,
        });
      }

      // Switch TV to poll scene
      const [settings] = await db.select().from(screenSettings).where(eq(screenSettings.eventId, event.id)).limit(1);
      await db
        .update(screenSettings)
        .set({
          activeSceneId: 'poll',
          version: (settings?.version || 1) + 1,
          updatedAt: now,
        })
        .where(eq(screenSettings.eventId, event.id));

      return NextResponse.json({ ok: true, title: body.pollTitle });
    }

    return NextResponse.json({ error: 'Ação não suportada.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao processar interação.' },
      { status: 500 }
    );
  }
}
