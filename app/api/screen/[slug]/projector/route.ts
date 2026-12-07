import { NextResponse } from 'next/server';
import { getEventMembershipContext } from '@/lib/auth';
import { issueProjectorToken, verifyProjector } from '@/lib/projector-token';
import { hasPermission } from '@/lib/permissions';
import type { ProjectorFrame, ProjectorReport, ProjectorStatus } from '@/lib/projector-status';

export const dynamic = 'force-dynamic';

// The single VPS process holds recent reports. Screens report again after a restart.
const latestByEvent = new Map<number, ProjectorStatus>();

type Context = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  const access = await getEventMembershipContext(slug);
  if (!access || !hasPermission(access.role, access.permissions, 'screen:control')) {
    return NextResponse.json({ error: 'Acesso reservado ao operador audiovisual.' }, { status: 403 });
  }

  const checkedAt = Date.now();
  const { id, slug: eventSlug } = access.event;
  const token = issueProjectorToken(eventSlug, id, checkedAt);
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
