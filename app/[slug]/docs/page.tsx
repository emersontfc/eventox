import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { getDb } from '@/db';
import { events } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { guestGuide, staffGuide } from '@/lib/event-guide';
import { canOpenOrganizerSection } from '@/lib/organizer-sections';
import EventGuide from './EventGuide';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Guia do evento',
  description: 'Como confirmar presença, participar no evento e usar o painel de organização.',
};

export default async function EventDocsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = getDb().select({ slug: events.slug, title: events.title }).from(events)
    .where(eq(events.slug, slug)).get() as { slug: string; title: string } | undefined;
  if (!event) notFound();

  const access = await getEventMembershipContext(event.slug);
  const chapters = access ? [
    ...guestGuide,
    ...staffGuide.map(chapter => ({
      ...chapter,
      topics: chapter.topics.map(topic => ({
        ...topic,
        links: topic.links?.filter(link => !link.tab || canOpenOrganizerSection(link.tab, access.role, access.permissions)),
      })),
    })),
  ] : guestGuide;

  return <EventGuide event={event} chapters={chapters} staff={Boolean(access)} />;
}
