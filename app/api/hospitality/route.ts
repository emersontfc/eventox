import { createMenuSection, deleteMenuSection, readEffectiveMenuSections, readMenuSections, updateMenuSection } from '../../../lib/menu-sections-server';
import { menuCategoryId } from '../../../lib/menu-categories';
import { NextResponse } from 'next/server';
import { getEventMembershipContext } from '../../../lib/auth';
import { hasPermission } from '../../../lib/permissions';
import { getDb } from '../../../db';
import { menuItems, orders, playlist, guestTables, guests } from '../../../db/schema';
import { and, eq, gte, sql, isNull } from 'drizzle-orm';

export const dynamic = 'force-dynamic';
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const clean = (value: unknown, max = 120) => String(value ?? '').trim().slice(0, max);
const idOf = (value: unknown) => Number(value);
const validId = (id: number) => Number.isInteger(id) && id > 0;

function getSlug(request: Request) {
  const url = new URL(request.url);
  return (url.searchParams.get('slug') || request.headers.get('x-event-slug') || 'emerson').toLowerCase().trim();
}


export async function GET(req: Request) {
  const slug = getSlug(req);
  const access = await getEventMembershipContext(slug);
  if (!access) return fail('Acesso reservado à equipa', 403);
  const can = (permission: string) => hasPermission(access.role, access.permissions, permission);
  try {
    const db = getDb();
    const eventId = access.event.id;
    const hospitality = can('hospitality:view');
    const music = can('playlist:view');
    if (!hospitality && !music) return fail('Sem permissão para consultar o serviço.', 403);
    const [items, requests, songs, guestList] = await Promise.all([
      hospitality ? db.select().from(menuItems).where(eq(menuItems.eventId, eventId)) : [],
      hospitality ? db.select().from(orders).where(eq(orders.eventId, eventId)) : [],
      music ? db.select().from(playlist).where(eq(playlist.eventId, eventId)) : [],
      hospitality ? db.select({
        id: guests.id,
        name: guests.name,
        tableId: guests.tableId,
        seat: guests.seat,
        status: guests.status,
      }).from(guests).where(and(eq(guests.eventId, eventId), isNull(guests.deletedAt))) : [],
    ]);
    return NextResponse.json({
      items,
      orders: requests,
      songs,
      guests: guestList,
      menuSections: hospitality ? readMenuSections(eventId, db) : [],
      effectiveSections: hospitality ? readEffectiveMenuSections(eventId, db) : [],
    });
  } catch {
    return fail('Não foi possível carregar o serviço.', 500);
  }
}

export async function POST(req: Request) {
  const slug = getSlug(req);
  const access = await getEventMembershipContext(slug);
  if (!access) return fail('Acesso reservado à equipa', 403);
  const can = (permission: string) => hasPermission(access.role, access.permissions, permission);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail('Pedido inválido'); }

  try {
    const db = getDb();
    const eventId = access.event.id;
    const action = clean(body.action, 40);
    const permissions: Record<string, string> = {
      'section-create': 'hospitality:menu:manage',
      'section-update': 'hospitality:menu:manage',
      'section-delete': 'hospitality:menu:manage',
      'item-save': 'hospitality:menu:manage',
      'item-delete': 'hospitality:menu:manage',
      'order-create': 'hospitality:order:create',
      'order-status': 'hospitality:order:update',
      'song-save': 'playlist:control',
      'song-status': 'playlist:control',
      'song-move': 'playlist:control',
      'song-delete': 'playlist:control',
    };
    if (!Object.hasOwn(permissions, action)) return fail('Ação desconhecida.');
    if (!can(permissions[action])) return fail('Sem permissão para esta ação.', 403);

    if (action === 'section-create') {
      const label = typeof body.label === 'string' ? body.label.trim().replace(/\s+/g, ' ') : '';
      const group = body.group;
      if (!label || label.length > 45 || (group !== 'comidas' && group !== 'bebidas')) {
        return fail('Indica um nome de até 45 caracteres e escolhe onde a secção aparece.');
      }
      const section = createMenuSection(eventId, group, label, db);
      if (!section) return fail('Já existe uma secção com este nome no grupo escolhido.', 409);
      return NextResponse.json({ ok: true, sectionId: `secao-${section.id}` }, { status: 201 });
    }
    if (action === 'section-update') {
      const sectionId = clean(body.id, 30);
      const label = typeof body.label === 'string' ? body.label.trim().replace(/\s+/g, ' ') : '';
      const group = body.group;
      if (!sectionId || !label || label.length > 45 || (group !== 'comidas' && group !== 'bebidas')) {
        return fail('Indica um nome de até 45 caracteres e escolhe onde a secção aparece.');
      }
      const result = updateMenuSection(eventId, sectionId, group, label, db);
      if ('error' in result) return fail(result.error, result.status);
      return NextResponse.json({ ok: true, sectionId: result.sectionId });
    }
    if (action === 'section-delete') {
      const sectionId = clean(body.id, 30);
      if (!sectionId) return fail('Secção inválida.');
      const result = deleteMenuSection(eventId, sectionId, db);
      if ('error' in result) return fail(result.error, result.status);
      return NextResponse.json({ ok: true });
    }
    if (action === 'item-save') {
      const id = idOf(body.id), name = clean(body.name, 140);
      const category = menuCategoryId(clean(body.category, 30).toLowerCase(), readEffectiveMenuSections(eventId, db));

      const stock = idOf(body.stock);
      const unit = clean(body.unit, 30) || 'unidade';

      if (!name || !category || !Number.isSafeInteger(stock) || stock < 0 || stock > 1000000) {
        return fail('Verifica o nome, categoria culinária e quantidade de stock/porções.');
      }

      const values = {
        eventId,
        name,
        category,
        stock,
        unit,
        description: clean(body.description, 400),
        available: body.available !== false,
      };

      if (validId(id)) {
        const existing = await db.select({ id: menuItems.id }).from(menuItems).where(and(eq(menuItems.id, id), eq(menuItems.eventId, eventId)));
        if (!existing.length) return fail('Produto não encontrado');
        await db.update(menuItems).set(values).where(eq(menuItems.id, id));
      } else {
        await db.insert(menuItems).values(values);
      }
    } else if (action === 'item-delete') {
      const id = idOf(body.id);
      if (!validId(id)) return fail('Produto inválido');
      const history = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.itemId, id), eq(orders.eventId, eventId))).limit(1);
      if (history.length) return fail('Este produto tem pedidos associados. Desativa-o para preservar o histórico.');
      await db.delete(menuItems).where(and(eq(menuItems.id, id), eq(menuItems.eventId, eventId)));
    } else if (action === 'item-toggle') {
      const id = idOf(body.id);
      if (!validId(id)) return fail('Produto inválido');
      const [item] = await db.select({ id: menuItems.id, available: menuItems.available }).from(menuItems).where(and(eq(menuItems.id, id), eq(menuItems.eventId, eventId))).limit(1);
      if (!item) return fail('Produto não encontrado');
      await db.update(menuItems).set({ available: !item.available }).where(eq(menuItems.id, id));
      return NextResponse.json({ ok: true, available: !item.available });
    } else if (action === 'item-adjust-stock') {
      const id = idOf(body.id);
      const delta = Number(body.delta);
      if (!validId(id) || !Number.isInteger(delta)) return fail('Parâmetros inválidos');
      const [item] = await db.select({ id: menuItems.id, stock: menuItems.stock }).from(menuItems).where(and(eq(menuItems.id, id), eq(menuItems.eventId, eventId))).limit(1);
      if (!item) return fail('Produto não encontrado');
      const newStock = Math.max(0, item.stock + delta);
      await db.update(menuItems).set({ stock: newStock }).where(eq(menuItems.id, id));
      return NextResponse.json({ ok: true, stock: newStock });
    } else if (action === 'load-gala-menu') {
      const galaDefaults = [
        { name: 'Tártaro de Salmão com Abacate & Citrinos', category: 'entrada', stock: 120, unit: 'porção', description: 'Salmão fresco finamente cortado, cubos de abacate maduro, vinagrete de citrinos frescos e emulsão de ervas finas com tostas crocantes.' },
        { name: 'Bruschettas Mediterrânicas de Tomate Cereja', category: 'entrada', stock: 150, unit: 'porção (3 unid)', description: 'Pão rústico artesanal com tomate cereja confitado, manjericão fresco, alho suave, azeite virgem extra e redução balsâmica.' },
        { name: 'Tábua de Queijos Nobres & Charcutaria Fina', category: 'entrada', stock: 80, unit: 'tábua', description: 'Seleção requintada de queijo manchego, brie e gouda trufado, presunto serrano, nozes caramelizadas e compotas de figo.' },
        { name: 'Lombo de Novilho em Crosta de Ervas Finas', category: 'prato_principal', stock: 140, unit: 'prato', description: 'Carne tenra de novilho grelhada no ponto ideal, envolvida em crosta aromática com molho de vinho do Porto e batata dauphinoise.' },
        { name: 'Robalo Selvagem na Chapa com Risotto de Limão', category: 'prato_principal', stock: 110, unit: 'prato', description: 'Filete de robalo selvagem selado na manteiga de tomilho, servido sobre risotto cremoso de limão siciliano e espargos verdes.' },
        { name: 'Ravioli de Cogumelos Selvagens com Creme de Trufa', category: 'prato_principal', stock: 75, unit: 'prato', description: 'Massa fresca artesanal recheada com cogumelos boletus e porto belo, envolvida em creme de trufa negra e parmesão envelhecido.' },
        { name: 'Chamuças Artesanais com Chutney de Manga', category: 'salgado', stock: 200, unit: 'porção (4 unid)', description: 'Triângulos crocantes recheados com frango estufado com especiarias orientais suaves, servidos com chutney caseiro de manga.' },
        { name: 'Rissóis Dourados de Camarão da Costa', category: 'salgado', stock: 200, unit: 'porção (4 unid)', description: 'Massa fina e estaladiça com recheio cremoso e generoso de camarão da costa e toque de coentros frescos.' },
        { name: 'Bolo Solene de Gala Red Velvet & Frutos Silvestres', category: 'doce', stock: 180, unit: 'fatia de honra', description: 'O bolo solene do corte de honra da festa: massa aveludada red velvet, recheio de cream cheese suave e cobertura generosa de frutos frescos.' },
        { name: 'Petit Gâteau de Chocolate Belga com Gelado', category: 'doce', stock: 90, unit: 'dose', description: 'Bolo quente com coração derretido de puro chocolate belga a 70%, servido com gelado de baunilha de Madagáscar e crocante de amêndoa.' },
        { name: 'Mousse Aveludada de Maracujá Fresco com Merengue', category: 'doce', stock: 95, unit: 'taça', description: 'Creme leve e sedoso preparado com polpa natural de maracujá, finalizado com suspiro tostado e raspas de chocolate branco.' },
        { name: 'Espumante Brut de Honra & Champagne', category: 'bar', stock: 60, unit: 'garrafa', description: 'Servido para o brinde solene oficial de abertura e corte do bolo. Bolha fina, aroma frutado e frescura incomparável.' },
        { name: 'Cocktail de Assinatura "Eventox Gold"', category: 'cocktails', stock: 150, unit: 'copo balão', description: 'Gin premium importado, xarope de flor de sabugueiro, citrinos frescos, água tónica premium e flocos de ouro comestível.' },
        { name: 'Vinhos Tintos & Brancos Reserva Selecionada', category: 'bar', stock: 100, unit: 'garrafa', description: 'Garrafeira selecionada especialmente para a celebração: tintos encorpados e brancos aromáticos com perfil harmonioso.' },
        { name: 'Águas Aromatizadas, Sumos Naturais & Bar Livre', category: 'bebida', stock: 300, unit: 'serviço contínuo', description: 'Estação contínua com sumos naturais de fruta, águas aromatizadas com hortelã e pepino, refrigerantes e cervejas.' },
      ];
      for (const item of galaDefaults) {
        await db.insert(menuItems).values({
          eventId,
          name: item.name,
          category: item.category,
          stock: item.stock,
          unit: item.unit,
          description: item.description,
          available: true,
        });
      }
      return NextResponse.json({ ok: true, count: galaDefaults.length });
    } else if (action === 'order-create') {
      const tableId = idOf(body.tableId), itemId = idOf(body.itemId), quantity = idOf(body.quantity);
      const guestId = idOf(body.guestId);
      const suppliedName = clean(body.guestName, 120);
      if (!validId(tableId) || !validId(itemId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) return fail('Mesa, produto ou quantidade inválidos.');

      const error = db.transaction((tx: typeof db) => {
        const table = tx.select({ id: guestTables.id }).from(guestTables)
          .where(and(eq(guestTables.id, tableId), eq(guestTables.eventId, eventId))).get();
        if (!table) return { message: 'Mesa inexistente neste evento.', status: 400 };

        let guestName = suppliedName;
        if (validId(guestId)) {
          const guest = tx.select({ name: guests.name }).from(guests)
            .where(and(eq(guests.id, guestId), eq(guests.eventId, eventId), isNull(guests.deletedAt))).get();
          if (!guest) return { message: 'Convidado indisponível para este pedido.', status: 409 };
          guestName = guest.name;
        }

        const update = tx.update(menuItems).set({ stock: sql`${menuItems.stock} - ${quantity}` })
          .where(and(eq(menuItems.id, itemId), eq(menuItems.eventId, eventId), eq(menuItems.available, true), gte(menuItems.stock, quantity)))
          .returning({ id: menuItems.id }).get();
        if (!update) return { message: 'Stock insuficiente ou produto indisponível.', status: 400 };
        tx.insert(orders).values({
          eventId,
          tableId,
          guestId: validId(guestId) ? guestId : null,
          guestName,
          itemId,
          quantity,
          status: 'pendente',
          note: clean(body.note, 300),
          createdAt: new Date().toISOString(),
        }).run();
        return null;
      }, { behavior: 'immediate' });
      if (error) return fail(error.message, error.status);
    } else if (action === 'order-status') {
      const id = idOf(body.id), status = clean(body.status, 20);
      if (!validId(id) || !['pendente', 'preparacao', 'entregue', 'cancelado'].includes(status)) return fail('Estado inválido.');
      const [old] = await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.eventId, eventId)));
      if (!old) return fail('Pedido inexistente.');
      if (old.status === 'cancelado' && status !== 'cancelado') return fail('Pedido cancelado. Regista um novo pedido.');
      if (old.status === 'entregue' && status === 'cancelado') return fail('Pedido entregue. Não pode ser cancelado automaticamente.');
      if (status === 'cancelado' && old.status !== 'cancelado') await db.update(menuItems).set({ stock: sql`${menuItems.stock} + ${old.quantity}` }).where(eq(menuItems.id, old.itemId));
      await db.update(orders).set({ status }).where(eq(orders.id, id));
    } else if (action === 'song-save') {
      const id = idOf(body.id), title = clean(body.title, 150), artist = clean(body.artist, 120), url = clean(body.url, 500);
      if (!title) return fail('Indica o título da música.');
      if (url && !/^https:\/\//i.test(url)) return fail('Utiliza um link HTTPS válido.');
      if (validId(id)) {
        await db.update(playlist).set({ title, artist, url }).where(and(eq(playlist.id, id), eq(playlist.eventId, eventId)));
      } else {
        const [position] = await db.select({ max: sql<number>`coalesce(max(${playlist.position}),0)` }).from(playlist).where(eq(playlist.eventId, eventId));
        await db.insert(playlist).values({ eventId, title, artist, url, position: Number(position.max) + 1, status: 'fila' });
      }
    } else if (action === 'song-status') {
      const id = idOf(body.id), status = clean(body.status, 20);
      if (!validId(id) || !['fila', 'tocando', 'tocada'].includes(status)) return fail('Estado inválido');
      if (status === 'tocando') await db.update(playlist).set({ status: 'fila' }).where(and(eq(playlist.eventId, eventId), eq(playlist.status, 'tocando')));
      await db.update(playlist).set({ status }).where(and(eq(playlist.id, id), eq(playlist.eventId, eventId)));
    } else if (action === 'song-move') {
      const id = idOf(body.id), direction = idOf(body.direction);
      if (!validId(id) || ![1, -1].includes(direction)) return fail('Movimento inválido');
      const all = await db.select().from(playlist).where(eq(playlist.eventId, eventId)).orderBy(playlist.position, playlist.id);
      const index = all.findIndex((s: any) => s.id === id);
      if (index === -1) return fail('Música não encontrada');
      const swap = all[index + direction];
      if (!swap) return NextResponse.json({ ok: true });
      await db.update(playlist).set({ position: swap.position }).where(eq(playlist.id, id));
      await db.update(playlist).set({ position: all[index].position }).where(eq(playlist.id, swap.id));
    } else if (action === 'song-delete') {
      const id = idOf(body.id);
      if (!validId(id)) return fail('Música inválida');
      await db.delete(playlist).where(and(eq(playlist.id, id), eq(playlist.eventId, eventId)));
    } else {
      return fail('Ação desconhecida.');
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Erro no processamento.');
  }
}
