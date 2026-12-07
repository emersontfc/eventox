import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { events } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import type { PollCommand } from '@/lib/live-voting';
import {
  createLivePoll, getGuestPoll, getManagedLivePolls, getTableGuestPoll, getTableVotingAccess, manageLivePoll, PollError, recordPollVote, recordTableVote, updateLivePoll,
} from '@/lib/live-voting-server';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function failure(error: unknown) {
  if (error instanceof PollError) return reply({ error: error.message }, error.status);
  return reply({ error: 'Não foi possível processar a votação.' }, 500);
}

function eventForSlug(slug: string): { id: number } {
  const event = getDb().select({ id: events.id })
    .from(events).where(eq(events.slug, slug)).get();
  if (!event) throw new PollError(404, 'Evento não encontrado.');
  return event;
}

async function operatorEvent(slug: string) {
  const access = await getEventMembershipContext(slug);
  if (!access || !(
    hasPermission(access.role, access.permissions, 'games:host') ||
    hasPermission(access.role, access.permissions, 'games:manage')
  )) throw new PollError(403, 'Sem permissão para gerir votações.');
  return access.event;
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const slug = (await params).slug.toLowerCase().trim();
    const query = new URL(request.url).searchParams;
    if (query.get('manage') === '1') {
      const event = await operatorEvent(slug);
      return reply({ polls: getManagedLivePolls(event.id), tables: getTableVotingAccess(event.id) });
    }

    const event = eventForSlug(slug);
    if (query.get('table') === '1') {
      return reply(getTableGuestPoll(event.id, request.headers.get('x-eventox-table-code')));
    }
    return reply(getGuestPoll(event.id, request.headers.get('x-eventox-invitation')));
  } catch (error) {
    return failure(error);
  }
}

const commands: PollCommand[] = ['open', 'close', 'reveal', 'project', 'delete'];
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const slug = (await params).slug.toLowerCase().trim();
    const input: unknown = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new PollError(400, 'Operação inválida.');
    const body = input as Record<string, unknown>;

    if (body.action === 'vote') {
      const event = eventForSlug(slug);
      if (!isId(body.pollId) || !isId(body.optionId) || (body.member !== 0 && body.member !== 1)) {
        throw new PollError(400, 'Seleciona um convidado e uma opção válidos.');
      }
      const token = request.headers.get('x-eventox-invitation');
      recordPollVote(event.id, token, body.pollId, body.optionId, body.member);
      return reply(getGuestPoll(event.id, token));
    }

    if (body.action === 'guest-table-vote') {
      const code = request.headers.get('x-eventox-table-code');
      if (code === null || !isId(body.pollId) || !isId(body.optionId)) {
        throw new PollError(400, 'Confirma o código da mesa e escolhe uma opção.');
      }
      const event = eventForSlug(slug);
      recordTableVote(event.id, body.pollId, body.optionId, { code });
      return reply(getTableGuestPoll(event.id, code));
    }

    const event = await operatorEvent(slug);
    if (body.action === 'table-vote') {
      if (!isId(body.pollId) || !isId(body.tableId) || !isId(body.optionId)) {
        throw new PollError(400, 'Seleciona uma mesa e uma opção válidas.');
      }
      recordTableVote(event.id, body.pollId, body.optionId, { tableId: body.tableId });
      return reply({ polls: getManagedLivePolls(event.id) });
    }
    if (body.action === 'create' || body.action === 'update') {
      const mode = body.mode;
      if (mode !== undefined && mode !== 'individual' && mode !== 'tables') {
        throw new PollError(400, 'Seleciona um modo de votação válido.');
      }
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const labels: string[] = Array.isArray(body.options) ? body.options.map((value: unknown) =>
        typeof value === 'string' ? value.trim() : '',
      ) : [];
      if (!title || title.length > 140 || labels.length < 2 || labels.length > 6 ||
        labels.some(label => !label || label.length > 80)) {
        throw new PollError(400, 'Indica uma pergunta e entre duas e seis opções.');
      }
      const uniqueLabels = new Set(labels.map(label => label.normalize('NFKC').toLocaleLowerCase('pt')));
      if (uniqueLabels.size !== labels.length) throw new PollError(400, 'As opções devem ser diferentes.');
      if (body.action === 'update') {
        if (!isId(body.pollId)) throw new PollError(400, 'Votação inválida.');
        updateLivePoll(event.id, body.pollId, title, labels, body.resetVotes === true, mode);
      } else {
        createLivePoll(event.id, title, labels, mode ?? 'individual');
      }
      return reply({ polls: getManagedLivePolls(event.id) }, body.action === 'create' ? 201 : 200);
    }

    const command = commands.find(value => value === body.action);
    if (!command || !isId(body.pollId)) throw new PollError(400, 'Operação inválida.');
    manageLivePoll(event.id, body.pollId, command);
    return reply({ polls: getManagedLivePolls(event.id) });
  } catch (error) {
    return failure(error);
  }
}
