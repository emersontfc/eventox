import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getEventMembershipContext, getSessionSecret } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import type { ProjectorFrame, ProjectorReport, ProjectorStatus } from '@/lib/projector-status';

export const dynamic = 'force-dynamic';

const dayInSeconds = 24 * 60 * 60;
// The single VPS process holds recent reports. Screens report again after a restart.
const latestByEvent = new Map<number, ProjectorStatus>();

function signature(slug: string, eventId: number, expires: number) {
  return createHmac('sha256', getSessionSecret())
    .update(JSON.stringify(['eventox:projector-status', slug, eventId, expires]))
    .digest();
}

function verifyProjector(slug: string, token: string) {
  const match = /^(\d{1,15})\.(\d{10})\.([\w-]{43})$/.exec(token);
  if (!match) return null;
  const eventId = Number(match[1]);
  const expires = Number(match[2]);
  if (expires <= Date.now() / 1000 || eventId < 1) return null;
  const provided = Buffer.from(match[3], 'base64url');
  const expected = signature(slug, eventId, expires);
  return provided.length === expected.length && timingSafeEqual(provided, expected) ? eventId : null;
}

type Context = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  const access = await getEventMembershipContext(slug);
  if (!access || !hasPermission(access.role, access.permissions, 'screen:control')) {
    return NextResponse.json({ error: 'Acesso reservado ao operador audiovisual.' }, { status: 403 });
  }

  const checkedAt = Date.now();
  const expires = (Math.floor(checkedAt / 1000 / dayInSeconds) + 2) * dayInSeconds;
  const { id, slug: eventSlug } = access.event;
  const token = `${id}.${expires}.${signature(eventSlug, id, expires).toString('base64url')}`;
  return NextResponse.json({
    token,
    lastReport: latestByEvent.get(id) ?? null,
    checkedAt,
  } satisfies ProjectorReport, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  const authorization = request.headers.get('Authorization') ?? '';
  const eventId = authorization.startsWith('Bearer ')
    ? verifyProjector(slug, authorization.slice(7))
    : null;
  if (eventId === null) return new Response(null, { status: 403 });

  const frame = await request.json().catch(() => null) as Partial<ProjectorFrame> | null;
  if (!frame || typeof frame.sceneId !== 'string' || !/^[a-z0-9_-]{1,50}$/.test(frame.sceneId) ||
      (frame.sceneStartedAt !== null && (typeof frame.sceneStartedAt !== 'string' || frame.sceneStartedAt.length > 40)) ||
      (frame.projectionId !== null && (typeof frame.projectionId !== 'number' || !Number.isSafeInteger(frame.projectionId) || frame.projectionId < 1)) ||
      typeof frame.emergency !== 'boolean') {
    return new Response(null, { status: 400 });
  }

  latestByEvent.set(eventId, {
    frame: {
      sceneId: frame.sceneId,
      sceneStartedAt: frame.sceneStartedAt,
      projectionId: frame.projectionId,
      emergency: frame.emergency,
    },
    receivedAt: Date.now(),
  });
  return new Response(null, { status: 204 });
}
