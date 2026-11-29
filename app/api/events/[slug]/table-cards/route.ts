import { NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { guestTables } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { makeTableCardsPdf } from '@/lib/table-cards-pdf';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: rawSlug } = await params;
    const slug = rawSlug.toLowerCase().trim();
    const access = await getEventMembershipContext(slug);

    if (!access || !hasPermission(access.role, access.permissions, 'tables:view')) {
      return NextResponse.json({ error: 'Sem permissão para gerar cartões de mesa.' }, { status: 403 });
    }

    const db = getDb();
    const tables = await db
      .select({
        id: guestTables.id,
        name: guestTables.name,
        capacity: guestTables.capacity,
      })
      .from(guestTables)
      .where(eq(guestTables.eventId, access.event.id))
      .orderBy(asc(guestTables.id));

    if (!tables.length) {
      return NextResponse.json({ error: 'Ainda não existem mesas criadas neste evento.' }, { status: 404 });
    }

    // Put Mesa de Honra first, then rest in ID order
    const sortedTables = [...tables].sort((a, b) => {
      const ah = a.name.toLowerCase().includes('honra');
      const bh = b.name.toLowerCase().includes('honra');
      if (ah && !bh) return -1;
      if (!ah && bh) return 1;
      return a.id - b.id;
    });

    const reqUrl = new URL(request.url);
    const forwardedProto = request.headers.get('x-forwarded-proto');
    const forwardedHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
    const origin = forwardedHost
      ? `${forwardedProto || reqUrl.protocol.replace(':', '')}://${forwardedHost}`
      : reqUrl.origin;

    const pdfBytes = await makeTableCardsPdf({
      eventTitle: access.event.title,
      hostName: access.event.hostName,
      venue: access.event.venue,
      slug: access.event.slug,
      origin,
      tables: sortedTables,
    });

    const filename = slug.replace(/[^a-z0-9-]+/g, '-') || 'evento';
    return new Response(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}-cartoes-mesas.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Não foi possível gerar os cartões de mesa.' },
      { status: 500 }
    );
  }
}
