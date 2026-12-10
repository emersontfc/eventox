import { NextResponse } from 'next/server';
import { getEventMembershipContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { verifyIssuedProjector } from '@/lib/projector-token';
import { cameraAnswer, cameraCaption, CameraError, cameraViewer, pollCamera, startCamera, stopCamera, putCameraFrame, getCameraFrame } from '@/lib/live-camera-server';
import type { CameraDescription } from '@/lib/live-camera';

export const dynamic = 'force-dynamic';

function reply(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}

function description(value: unknown, type: 'offer' | 'answer'): CameraDescription | undefined {
  if (!value || typeof value !== 'object') return;
  const input = value as Partial<CameraDescription>;
  if (input.type === type && typeof input.sdp === 'string' && input.sdp.length <= 16000 && input.sdp.startsWith('v=0')) {
    return { type, sdp: input.sdp };
  }
}

async function cameraOperator(slug: string) {
  const access = await getEventMembershipContext(slug);
  return access && hasPermission(access.role, access.permissions, 'screen:control') ? access.event.id : null;
}

async function cameraViewerAccess(request: Request, slug: string) {
  const authorization = request.headers.get('authorization');
  if (authorization?.startsWith('Bearer ')) {
    const eventId = verifyIssuedProjector(slug, authorization.slice(7));
    if (eventId) return eventId;
  }
  return cameraOperator(slug);
}

export async function PUT(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const eventId = await cameraOperator((await context.params).slug);
    if (!eventId) return reply({ error: 'Acesso reservado ao operador audiovisual.' }, 403);
    const session = request.headers.get('x-camera-session');
    if (!validId(session) || request.headers.get('content-type') !== 'image/jpeg') return reply({ error: 'Imagem inválida.' }, 400);
    const frame = new Uint8Array(await request.arrayBuffer());
    if (frame.length < 4 || frame.length > 160000 || frame[0] !== 255 || frame[1] !== 216 || frame[2] !== 255) {
      return reply({ error: 'Imagem inválida.' }, 400);
    }
    putCameraFrame(eventId, session, frame);
    return new Response(null, { status: 204 });
  } catch (failure) {
    return reply({ error: 'A transmissão da câmara terminou.' }, failure instanceof CameraError ? failure.status : 500);
  }
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const eventId = await cameraViewerAccess(request, (await context.params).slug);
  if (!eventId) return reply({ error: 'Acesso reservado ao projetor.' }, 403);
  const session = request.headers.get('x-camera-session');
  if (!validId(session)) return reply({ error: 'Imagem inválida.' }, 400);
  const after = Number(new URL(request.url).searchParams.get('after'));
  const frame = getCameraFrame(eventId, session, Number.isSafeInteger(after) && after >= 0 ? after : 0);
  const headers = { 'Cache-Control': 'private, no-store' };
  return frame ? new Response(frame.bytes, { headers: {
    ...headers, 'Content-Type': 'image/jpeg', 'X-Camera-Frame': String(frame.sequence), 'X-Content-Type-Options': 'nosniff',
  } }) : new Response(null, { status: 204, headers });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return reply({ error: 'Pedido inválido.' }, 400);
    if (body.action === 'viewer' || body.action === 'offer') {
      const eventId = await cameraViewerAccess(request, slug);
      if (!eventId) return reply({ error: 'Abre o link do projetor no Estúdio Live.' }, 403);
      if (!validId(body.viewer)) return reply({ error: 'Ecrã inválido.' }, 400);
      const offer = description(body.offer, 'offer');
      if (body.action === 'offer' && (!offer || !validId(body.session))) {
        return reply({ error: 'Ligação de vídeo inválida.' }, 400);
      }
      return reply(cameraViewer(eventId, body.viewer, body.action === 'offer' ? offer : undefined,
        typeof body.session === 'string' ? body.session : undefined, body.relay === true));
    }

    const eventId = await cameraOperator(slug);
    if (!eventId) return reply({ error: 'Acesso reservado ao operador audiovisual.' }, 403);
    if (body.action === 'start') return reply(startCamera(eventId, body.lan !== false));
    if (!validId(body.session)) return reply({ error: 'A transmissão é inválida.' }, 400);
    if (body.action === 'poll') return reply(pollCamera(eventId, body.session));
    if (body.action === 'stop') {
      stopCamera(eventId, body.session);
      return reply({ session: null, now: Date.now(), caption: null });
    }
    if (body.action === 'caption' || body.action === 'clear') {
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      const subtitle = typeof body.description === 'string' ? body.description.trim().slice(0, 100) : '';
      if (body.action === 'caption' && !name) return reply({ error: 'Escreve o nome a mostrar.' }, 400);
      return reply(cameraCaption(eventId, body.session, body.action === 'clear' ? '' : name, subtitle));
    }
    if (body.action === 'answer') {
      const answer = description(body.answer, 'answer');
      if (!answer || !validId(body.viewer) || !validId(body.version)) return reply({ error: 'Ligação de vídeo inválida.' }, 400);
      cameraAnswer(eventId, body.session, body.viewer, body.version, answer);
      return reply({ session: body.session, now: Date.now(), caption: null });
    }
    return reply({ error: 'Ação desconhecida.' }, 400);
  } catch (failure) {
    if (failure instanceof CameraError) return reply({ error: failure.message }, failure.status);
    return reply({ error: 'Não foi possível sincronizar a câmara.' }, 500);
  }
}
