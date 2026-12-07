import { NextResponse } from 'next/server';
import { getEventMembershipContext } from '../../../../../lib/auth';
import { readOperatorLiveProgram, updateLiveProgram } from '../../../../../lib/live-program-server';
import { PollError } from '@/lib/live-voting-server';
import { SlideError } from '@/lib/studio-slides-server';
import { parseCue } from '@/lib/studio-rundown';
import { hasPermission } from '../../../../../lib/permissions';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ slug: string }> };

async function eventForOperator(context: Context) {
  const { slug } = await context.params;
  const access = await getEventMembershipContext(slug);
  if (!access) return null;
  const allowed = (permission: string) => hasPermission(access.role, access.permissions, permission);
  const canProject = allowed('screen:control');
  if (!canProject && !allowed('event:manage')) return null;
  return {
    event: access.event,
    permissions: { canProject, canLaunchPolls: canProject && (allowed('games:host') || allowed('games:manage')) },
  };
}

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(_request: Request, context: Context) {
  const access = await eventForOperator(context);
  if (!access) return json({ error: 'Acesso reservado à organização.' }, 403);
  const { event, permissions } = access;
  return json(readOperatorLiveProgram(event.id, event.slug, permissions));
}

export async function POST(request: Request, context: Context) {
  const access = await eventForOperator(context);
  if (!access) return json({ error: 'Acesso reservado à organização.' }, 403);
  const { event, permissions } = access;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const type = body?.type;
  const revision = body?.revision;
  if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) {
    return json({ error: 'Atualiza o programa antes de alterar o momento.' }, 400);
  }

  const index = body?.index;
  const positioned = typeof index === 'number' && Number.isSafeInteger(index) && index >= 0;
  const cue = type === 'bind' ? parseCue(body?.cue) : undefined;
  const action = (type === 'select' || type === 'take') && positioned ? { type, index } as const
    : type === 'bind' && positioned && cue !== undefined ? { type, index, cue } as const
    : type === 'advance' || type === 'complete' || type === 'reset' ? { type } as const : null;
  if (!action) return json({ error: 'Ação inválida.' }, 400);

  try {
    const result = updateLiveProgram(event.id, event.slug, revision, action, permissions);
    return result.error ? json(result, result.status ?? 409) : json(result.state);
  } catch (failure) {
    if (failure instanceof PollError || failure instanceof SlideError) {
      return json({ error: failure.message }, failure.status);
    }
    return json({ error: 'Não foi possível atualizar o roteiro de palco.' }, 500);
  }
}
