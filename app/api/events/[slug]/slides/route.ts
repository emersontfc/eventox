import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { getEventMembershipContext } from '@/lib/auth';
import { galleryFileIssue, galleryFileMime, galleryMimeExtensions } from '@/lib/gallery-uploads';
import { hasPermission } from '@/lib/permissions';
import { storage } from '@/lib/storage';
import { readSlideStudio, SlideError, slidePhotos, updateSlideStudio } from '@/lib/studio-slides-server';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ slug: string }> };

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function failure(error: unknown) {
  return error instanceof SlideError
    ? reply({ error: error.message }, error.status)
    : reply({ error: 'Não foi possível atualizar os slides.' }, 500);
}

async function operator(context: Context) {
  const access = await getEventMembershipContext((await context.params).slug);
  if (!access || !hasPermission(access.role, access.permissions, 'screen:control')) {
    throw new SlideError('Acesso reservado ao operador audiovisual.', 403);
  }
  return access.event;
}

export async function GET(_request: Request, context: Context) {
  try {
    const event = await operator(context);
    return reply(readSlideStudio(event.id));
  } catch (error) {
    return failure(error);
  }
}

function imageMatches(mime: string, bytes: Buffer) {
  switch (mime) {
    case 'image/jpeg': return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    case 'image/png': return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp': return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    default: return false;
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const event = await operator(context);
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const file = (await request.formData()).get('file');
      if (!(file instanceof File)) throw new SlideError('Escolhe uma fotografia.');
      const mime = galleryFileMime(file);
      if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') {
        throw new SlideError('Usa fotos JPG, PNG ou WebP.');
      }
      const issue = galleryFileIssue(file);
      if (issue) throw new SlideError(issue);
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!imageMatches(mime, bytes)) throw new SlideError('O ficheiro não corresponde ao formato da fotografia.');
      const key = `events/${event.slug}/slides/${randomUUID()}.${galleryMimeExtensions[mime]}`;
      await storage.put(key, bytes, { httpMetadata: { contentType: mime } });
      try {
        const photo = getDb().insert(slidePhotos).values({
          eventId: event.id, key, mime, name: file.name.slice(0, 140),
        }).returning({ id: slidePhotos.id, name: slidePhotos.name }).get();
        return reply({ photo }, 201);
      } catch (error) {
        await storage.delete(key).catch(() => {});
        throw error;
      }
    }
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SlideError('Ação inválida.');
    updateSlideStudio(event.id, input as Record<string, unknown>);
    return reply(readSlideStudio(event.id));
  } catch (error) {
    return failure(error);
  }
}
