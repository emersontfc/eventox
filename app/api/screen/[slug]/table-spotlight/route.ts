import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { guestTables, screenSettings, settings } from '@/db/schema';
import { getEventMembershipContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { liveCameraScene } from '@/lib/live-camera';
import { publishScreenScene } from '@/lib/screen-scene-server';
import { tableSpotlightScene, type SpotlightTable, type TableSpotlight } from '@/lib/table-spotlight';
import { readTableSpotlight, tableSpotlightKey } from '@/lib/table-spotlight-server';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ slug: string }> };
const json = (value: object, status = 200) => NextResponse.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

async function operatorEvent(context: Context) {
  const { slug } = await context.params;
  const access = await getEventMembershipContext(slug);
  return access && hasPermission(access.role, access.permissions, 'screen:control') ? access.event.id : null;
}

export async function GET(_request: Request, context: Context) {
  const eventId = await operatorEvent(context);
  if (!eventId) return json({ error: 'Acesso reservado à operação do Estúdio.' }, 403);

  const tables = getDb().select({ id: guestTables.id, name: guestTables.name }).from(guestTables)
    .where(eq(guestTables.eventId, eventId)).orderBy(asc(guestTables.id)).all();
  return json({ tables });
}

export async function POST(request: Request, context: Context) {
  const eventId = await operatorEvent(context);
  if (!eventId) return json({ error: 'Acesso reservado à operação do Estúdio.' }, 403);

  const body = await request.json().catch(() => null) as {
    action?: string; tableId?: number; prompt?: string; id?: string;
  } | null;
  if (!body || (body.action !== 'publish' && body.action !== 'stop')) {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const db = getDb();
  const result = db.transaction((tx: typeof db) => {
    const screen = tx.select({
      scene: screenSettings.activeSceneId, emergency: screenSettings.emergencyMode,
    }).from(screenSettings).where(eq(screenSettings.eventId, eventId)).get();
    const key = tableSpotlightKey(eventId);
    const now = new Date().toISOString();

    if (body.action === 'stop') {
      const current = readTableSpotlight(eventId, tx);
      if (screen?.scene !== tableSpotlightScene || !current || current.id !== body.id) {
        return { error: 'A mesa que está no ar mudou.', status: 409 };
      }
      publishScreenScene(tx, eventId, current.previousScene, now, false, undefined, false);
      tx.delete(settings).where(eq(settings.key, key)).run();
      return { spotlight: null };
    }

    if (screen?.emergency) return { error: 'Encerra o aviso de emergência antes de lançar a mesa.', status: 409 };
    if (!Number.isSafeInteger(body.tableId) || !body.tableId || typeof body.prompt !== 'string' || body.prompt.length > 150) {
      return { error: 'Seleciona uma mesa e confere a pergunta.', status: 400 };
    }
    const table: SpotlightTable | undefined = tx.select({ id: guestTables.id, name: guestTables.name }).from(guestTables)
      .where(and(eq(guestTables.id, body.tableId), eq(guestTables.eventId, eventId))).get();
    if (!table) return { error: 'Mesa indisponível neste evento.', status: 404 };

    let previousScene = screen?.scene || 'welcome';
    if (previousScene === tableSpotlightScene) previousScene = readTableSpotlight(eventId, tx)?.previousScene || 'welcome';
    // The camera session ends when it leaves the air and cannot be restored as a slide.
    if (previousScene === liveCameraScene) previousScene = 'welcome';

    const spotlight: TableSpotlight = { id: randomUUID(), table, prompt: body.prompt.trim() };
    const value = JSON.stringify({ ...spotlight, previousScene });
    tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
    publishScreenScene(tx, eventId, tableSpotlightScene, now);
    return { spotlight };
  }, { behavior: 'immediate' }) as { spotlight: TableSpotlight | null } | { error: string; status: number };

  return 'error' in result ? json({ error: result.error }, result.status) : json(result);
}
