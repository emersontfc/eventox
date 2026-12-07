import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { events } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { storage } from '@/lib/storage';
import { canReadLiveSlidePhoto, slidePhotos } from '@/lib/studio-slides-server';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await context.params;
  const photoId = Number(id);
  if (!Number.isSafeInteger(photoId) || photoId < 1) return new Response(null, { status: 404 });

  const db = getDb();
  const photo = db.select({ eventId: slidePhotos.eventId, key: slidePhotos.key, mime: slidePhotos.mime })
    .from(slidePhotos).innerJoin(events, eq(events.id, slidePhotos.eventId))
    .where(and(eq(events.slug, slug), eq(slidePhotos.id, photoId))).get();
  if (!photo) return new Response(null, { status: 404 });
  if (!canReadLiveSlidePhoto(photo.eventId, photoId)) {
    const access = await getEventMembershipContext(slug);
    if (!access || !hasPermission(access.role, access.permissions, 'screen:control')) return new Response(null, { status: 404 });
  }

  const file = await storage.get(photo.key);
  if (!file) return new Response(null, { status: 404 });
  return new Response(file.body, { headers: {
    'Content-Type': photo.mime,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  } });
}
