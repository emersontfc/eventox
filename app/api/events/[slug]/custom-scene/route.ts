import { removeCustomStageBindings } from '@/lib/live-program-server';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { events } from '@/db/schema';
import { getEventMembershipContext, isEventAdmin } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { publishScreenScene } from '@/lib/screen-scene-server';
import { storage } from '@/lib/storage';
import {
  computeCountdownRemaining,
  customCountdownScene,
  customStageScene,
  isCustomStageId,
  type CustomStageDraft,
  type CustomCountdownConfig,
  type CustomStageConfig,
} from '@/lib/studio-custom-scenes';
import {
  readCustomCountdown,
  readCustomStage,
  readStageLibrary,
  writeStageLibrary,
  writeCustomCountdown,
  writeCustomStage,
} from '@/lib/studio-custom-scenes-server';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const cleanStr = (v: unknown, max = 240) => String(v ?? '').trim().slice(0, max);
const cleanColor = (v: unknown, fallback: string) => {
  const s = String(v ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
};

async function canControlScreen(slug: string) {
  const admin = await isEventAdmin(slug, 'screen:control');
  if (admin) return true;
  const ctx = await getEventMembershipContext(slug);
  return Boolean(ctx && hasPermission(ctx.role, ctx.permissions, 'screen:control'));
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: rawSlug } = await params;
    const slug = rawSlug.toLowerCase().trim();
    const db = getDb();
    const [event] = await db.select({ id: events.id, slug: events.slug }).from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: 'Evento não encontrado.' }, { status: 404 });

    const { searchParams } = new URL(request.url);
    const imageKey = searchParams.get('imageKey');
    if (imageKey) {
      const expectedPrefix = `custom-scene/${event.id}/`;
      if (!imageKey.startsWith(expectedPrefix) || imageKey.includes('..')) {
        return NextResponse.json({ error: 'Imagem inválida.' }, { status: 400 });
      }
      const file = await storage.get(imageKey);
      if (!file) return NextResponse.json({ error: 'Imagem não encontrada.' }, { status: 404 });
      return new Response(file.body, {
        headers: {
          'Content-Type': file.contentType || 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    }

    if (!(await canControlScreen(slug))) {
      return NextResponse.json({ error: 'Acesso reservado ao operador audiovisual.' }, { status: 403 });
    }

    return NextResponse.json({
      countdown: readCustomCountdown(event.id, db),
      stage: readCustomStage(event.id, db),
      library: readStageLibrary(event.id, db),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Erro ao carregar cena personalizada.' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: rawSlug } = await params;
    const slug = rawSlug.toLowerCase().trim();
    if (!(await canControlScreen(slug))) {
      return NextResponse.json({ error: 'Acesso reservado ao operador audiovisual.' }, { status: 403 });
    }

    const db = getDb();
    const [event] = await db.select({ id: events.id, slug: events.slug }).from(events).where(eq(events.slug, slug)).limit(1);
    if (!event) return NextResponse.json({ error: 'Evento não encontrado.' }, { status: 404 });

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'Seleciona uma imagem válida.' }, { status: 400 });
      }
      const ext = ALLOWED_MIME[file.type];
      if (!ext) {
        return NextResponse.json({ error: 'Formato não suportado. Usa JPG, PNG, WEBP ou GIF.' }, { status: 400 });
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json({ error: 'A imagem deve ter no máximo 10 MB.' }, { status: 400 });
      }
      const key = `custom-scene/${event.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const buffer = Buffer.from(await file.arrayBuffer());
      await storage.put(key, buffer, { httpMetadata: { contentType: file.type } });
      const imageUrl = `/api/events/${encodeURIComponent(event.slug)}/custom-scene?imageKey=${encodeURIComponent(key)}`;
      return NextResponse.json({ ok: true, imageUrl });
    }

    const body = (await request.json()) as {
      target?: 'countdown' | 'stage';
      action?: string;
      publishToScreen?: boolean;
      id?: string;
      revision?: number;
      name?: string;
      config?: Partial<CustomCountdownConfig> & Partial<CustomStageConfig>;
    };
    const now = new Date().toISOString();

    if (body.target === 'countdown') {
      const current = readCustomCountdown(event.id, db);
      const incoming = body.config || {};
      const durationSeconds = incoming.durationSeconds !== undefined
        ? Math.max(5, Math.min(7200, Math.round(Number(incoming.durationSeconds) || 180)))
        : current.durationSeconds;

      let next: CustomCountdownConfig = {
        ...current,
        badge: incoming.badge !== undefined ? cleanStr(incoming.badge, 80) : current.badge,
        title: incoming.title !== undefined ? cleanStr(incoming.title, 120) || current.title : current.title,
        subtitle: incoming.subtitle !== undefined ? cleanStr(incoming.subtitle, 240) : current.subtitle,
        finishedTitle: incoming.finishedTitle !== undefined ? cleanStr(incoming.finishedTitle, 120) || current.finishedTitle : current.finishedTitle,
        finishedSubtitle: incoming.finishedSubtitle !== undefined ? cleanStr(incoming.finishedSubtitle, 240) : current.finishedSubtitle,
        durationSeconds,
        accentColor: cleanColor(incoming.accentColor, current.accentColor),
        bgColor: cleanColor(incoming.bgColor, current.bgColor),
        textColor: cleanColor(incoming.textColor, current.textColor),
        style:
          incoming.style === 'minimal' ||
          incoming.style === 'pulse' ||
          incoming.style === 'cinema' ||
          incoming.style === 'flip_cards' ||
          incoming.style === 'neon_bar'
            ? incoming.style
            : current.style,
      };

      const act = body.action || 'save';
      if (act === 'start') {
        next = { ...next, status: 'running', startedAt: now, remainingWhenPaused: null };
      } else if (act === 'pause') {
        const { remaining } = computeCountdownRemaining(next);
        next = { ...next, status: 'paused', remainingWhenPaused: remaining, startedAt: null };
      } else if (act === 'resume') {
        const rem = Math.max(1, next.remainingWhenPaused ?? next.durationSeconds);
        const virtualStart = new Date(Date.now() - (next.durationSeconds - rem) * 1000).toISOString();
        next = { ...next, status: 'running', startedAt: virtualStart, remainingWhenPaused: null };
      } else if (act === 'reset') {
        next = { ...next, status: 'idle', startedAt: null, remainingWhenPaused: null };
      } else if (act === 'finish') {
        next = { ...next, status: 'finished', startedAt: null, remainingWhenPaused: 0 };
      }

      const publish = body.publishToScreen || act === 'publish';
      const saved = db.transaction((tx: typeof db) => {
        const updated = writeCustomCountdown(event.id, next, tx, Boolean(publish) || act !== 'save');
        if (publish) publishScreenScene(tx, event.id, customCountdownScene, now, true);
        return updated;
      }, { behavior: 'immediate' });
      return NextResponse.json({ ok: true, countdown: saved });
    }

    if (body.target === 'stage') {
      return db.transaction((tx: typeof db) => {
        const deleting = body.action === 'delete-draft';
        const named = deleting || body.action === 'save-draft' || body.action === 'publish-draft' || body.action === 'duplicate';
        const library = named ? readStageLibrary(event.id, tx) : [];
        const selected = body.id ? library.find(draft => draft.id === body.id) : undefined;
        if ((named && body.id && (!isCustomStageId(body.id) || !selected)) || ((deleting || body.action === 'duplicate') && !selected)) {
          return NextResponse.json({ error: 'A cena guardada já não está disponível.' }, { status: 404 });
        }
        if (selected && selected.revision !== body.revision) {
          return NextResponse.json({ error: 'A cena mudou noutro painel. Atualiza a biblioteca e tenta novamente.' }, { status: 409 });
        }
        if (deleting && selected) {
          const updated = library.filter(draft => draft.id !== selected.id);
          writeStageLibrary(event.id, updated, tx);
          removeCustomStageBindings(tx, event.id, selected.id);
          return NextResponse.json({ ok: true, library: updated });
        }
        if (named && (body.action === 'duplicate' || !selected) && library.length >= 100) {
          return NextResponse.json({ error: 'A biblioteca atingiu o limite de 100 cenas.' }, { status: 409 });
        }
        const current = selected?.config ?? readCustomStage(event.id, tx);
        const incoming = body.action === 'duplicate' ? {} : body.config || {};
        const next: CustomStageConfig = {
          ...current,
          badge: incoming.badge !== undefined ? cleanStr(incoming.badge, 80) : current.badge,
          title: incoming.title !== undefined ? cleanStr(incoming.title, 140) || current.title : current.title,
          subtitle: incoming.subtitle !== undefined ? cleanStr(incoming.subtitle, 400) : current.subtitle,
          footer: incoming.footer !== undefined ? cleanStr(incoming.footer, 100) : current.footer,
          imageUrl: incoming.imageUrl !== undefined ? cleanStr(incoming.imageUrl, 500) : current.imageUrl,
          layout: incoming.layout === 'hero_center' || incoming.layout === 'split_left' || incoming.layout === 'split_right' || incoming.layout === 'backdrop_cinema'
            ? incoming.layout
            : current.layout,
          cardStyle:
            incoming.cardStyle === 'clean' ||
            incoming.cardStyle === 'luxury_frame' ||
            incoming.cardStyle === 'glass_card' ||
            incoming.cardStyle === 'spotlight_stage'
              ? incoming.cardStyle
              : current.cardStyle,
          animation:
            incoming.animation === 'fade_zoom' ||
            incoming.animation === 'slide_up' ||
            incoming.animation === 'ken_burns' ||
            incoming.animation === 'glow_pulse' ||
            incoming.animation === 'float_gentle'
              ? incoming.animation
              : current.animation,
          bgColor: cleanColor(incoming.bgColor, current.bgColor),
          bgSecondaryColor: cleanColor(incoming.bgSecondaryColor, current.bgSecondaryColor),
          accentColor: cleanColor(incoming.accentColor, current.accentColor),
          textColor: cleanColor(incoming.textColor, current.textColor),
          showParticles: incoming.showParticles !== undefined ? Boolean(incoming.showParticles) : current.showParticles,
        };

        if (named) {
          const name = body.action === 'duplicate' && selected
            ? `${selected.name.slice(0, 89)} · cópia` : cleanStr(body.name, 100);
          if (!name) return NextResponse.json({ error: 'Escreve um nome para a cena.' }, { status: 400 });
          const original = body.action === 'duplicate' ? undefined : selected;
          const draft: CustomStageDraft = { id: original?.id ?? randomUUID(), revision: (original?.revision ?? 0) + 1, name, config: next };
          const updated = original ? library.map(entry => entry.id === draft.id ? draft : entry) : [...library, draft];
          writeStageLibrary(event.id, updated, tx);
          if (body.action === 'publish-draft') publishScreenScene(tx, event.id, customStageScene, now, true, draft);
          return NextResponse.json({ ok: true, draft, library: updated });
        }

        const saved = writeCustomStage(event.id, next, tx);
        if (body.publishToScreen || body.action === 'publish') {
          publishScreenScene(tx, event.id, customStageScene, now, true, { name: 'Cena personalizável', config: saved });
        }
        return NextResponse.json({ ok: true, stage: saved });
      }, { behavior: 'immediate' });
    }

    return NextResponse.json({ error: 'Alvo de cena inválido.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao guardar cena personalizada.' },
      { status: 500 }
    );
  }
}
