import { NextResponse } from 'next/server';
import { getDb } from '../../../../../db';
import { users, eventMemberships, invitations, auditLogs } from '../../../../../db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { getEventMembershipContext, hashPassword, logAuditAction, type EventMembershipContext } from '../../../../../lib/auth';
import { hasPermission, parseOptionalTeamAccess, ROLE_DEFINITIONS, EventRole } from '../../../../../lib/permissions';

export const dynamic = 'force-dynamic';

function canCreateMember(access: EventMembershipContext) {
  return access.role === 'proprietario' && !access.authenticatedByPasscode;
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const authContext = await getEventMembershipContext(slug);

    if (!authContext || !hasPermission(authContext.role, authContext.permissions, 'team:view')) {
      return NextResponse.json({ error: 'Acesso reservado à equipa de organização.' }, { status: 403 });
    }

    const db = getDb();
    const eventId = authContext.event.id;

    // 1. Members list
    const memberRows = await db
      .select({
        membershipId: eventMemberships.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        avatarUrl: users.avatarUrl,
        role: eventMemberships.role,
        permissions: eventMemberships.permissions,
        status: eventMemberships.status,
        createdAt: eventMemberships.createdAt,
      })
      .from(eventMemberships)
      .innerJoin(users, eq(eventMemberships.userId, users.id))
      .where(eq(eventMemberships.eventId, eventId));

    // Also include event owner if not in memberships table
    if (authContext.event.ownerId) {
      const isOwnerInMembers = memberRows.some((m: any) => m.userId === authContext.event.ownerId);
      if (!isOwnerInMembers) {
        const [ownerUser] = await db.select().from(users).where(eq(users.id, authContext.event.ownerId)).limit(1);
        if (ownerUser) {
          memberRows.unshift({
            membershipId: 0,
            userId: ownerUser.id,
            name: ownerUser.name,
            email: ownerUser.email,
            phone: ownerUser.phone,
            avatarUrl: ownerUser.avatarUrl,
            role: 'proprietario',
            permissions: JSON.stringify(['*']),
            status: 'ativo',
            createdAt: authContext.event.createdAt,
          });
        }
      }
    }

    // 2. Active invitations
    const inviteRows = await db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        permissions: invitations.permissions,
        token: invitations.token,
        status: invitations.status,
        expiresAt: invitations.expiresAt,
        createdAt: invitations.createdAt,
      })
      .from(invitations)
      .where(eq(invitations.eventId, eventId))
      .orderBy(desc(invitations.id));

    // 3. Recent audit logs for this event
    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.eventId, eventId))
      .orderBy(desc(auditLogs.id))
      .limit(30);

    return NextResponse.json({
      members: memberRows.map((m: any) => {
        let perms: string[] = [];
        try { perms = JSON.parse(m.permissions || '[]'); } catch { perms = []; }
        return {
          ...m,
          permissions: perms,
          roleDefinition: ROLE_DEFINITIONS[m.role as EventRole] || null,
        };
      }),
      invitations: inviteRows,
      auditLogs: logs,
      roles: Object.values(ROLE_DEFINITIONS),
      currentRole: authContext.role,
      isOwner: authContext.role === 'proprietario',
      canCreateMember: canCreateMember(authContext),
      canInvite: hasPermission(authContext.role, authContext.permissions, 'team:invite'),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao listar equipa.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const authContext = await getEventMembershipContext(slug);

    if (!authContext || authContext.role !== 'proprietario') {
      return NextResponse.json({ error: 'Permissão insuficiente para alterar membros.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null) as {
      action?: 'create-member' | 'update-role' | 'update-status' | 'update-permissions';
      email?: string;
      name?: string;
      password?: string;
      membershipId?: number;
      userId?: number;
      role?: string;
      status?: 'ativo' | 'suspenso' | 'bloqueado';
      permissions?: string[];
    } | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    }

    const db = getDb();
    const eventId = authContext.event.id;

    if (body.action === 'create-member') {
      if (!canCreateMember(authContext)) {
        return NextResponse.json({ error: 'Entra na tua conta de organização para cadastrar colaboradores.' }, { status: 403 });
      }
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      const role = body.role;
      const permissions = parseOptionalTeamAccess(body.permissions ?? []);
      if (name.length < 2 || name.length > 120 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: 'Confere o nome e o email do colaborador.' }, { status: 400 });
      }
      if (password.length < 6 || password.length > 128) {
        return NextResponse.json({ error: 'A palavra-passe inicial deve ter entre 6 e 128 caracteres.' }, { status: 400 });
      }
      if (typeof role !== 'string' || role === 'proprietario' || !Object.hasOwn(ROLE_DEFINITIONS, role) || !permissions) {
        return NextResponse.json({ error: 'Confere a função e os acessos adicionais.' }, { status: 400 });
      }

      const now = new Date().toISOString();
      const passwordHash = hashPassword(password);
      const member = db.transaction((tx: typeof db) => {
        const account = tx.insert(users).values({
          name, email, passwordHash, globalRole: 'user', createdAt: now, updatedAt: now,
        }).onConflictDoNothing({ target: users.email }).returning({ id: users.id }).get();
        if (!account) return null;
        tx.insert(eventMemberships).values({
          userId: account.id, eventId, role, permissions: JSON.stringify(permissions), createdAt: now,
        }).run();
        tx.update(invitations).set({ status: 'revogado' }).where(and(
          eq(invitations.eventId, eventId), eq(invitations.email, email), eq(invitations.status, 'pendente'),
        )).run();
        return account;
      }, { behavior: 'immediate' });

      if (!member) {
        return NextResponse.json({ error: 'Este email já tem uma conta. Usa um convite para a associar à equipa.' }, { status: 409 });
      }
      await logAuditAction({
        eventId, userId: authContext.user.id, userName: authContext.user.name,
        action: 'team:create_member', entity: 'membership', entityId: member.id, details: { email, role, permissions },
      });
      return NextResponse.json({ ok: true, userId: member.id }, { status: 201 });
    }

    if (body.action === 'update-role' && body.userId && body.role) {
      if (body.role === 'proprietario' || !Object.hasOwn(ROLE_DEFINITIONS, body.role)) {
        return NextResponse.json({ error: 'Função inválida.' }, { status: 400 });
      }
      // Cannot change owner role unless user is global admin
      if (body.userId === authContext.event.ownerId && authContext.user.globalRole !== 'admin') {
        return NextResponse.json({ error: 'Não é possível alterar o cargo do proprietário do evento.' }, { status: 400 });
      }

      await db
        .update(eventMemberships)
        .set({ role: body.role })
        .where(and(eq(eventMemberships.userId, body.userId), eq(eventMemberships.eventId, eventId)));

      await logAuditAction({
        eventId,
        userId: authContext.user.id,
        userName: authContext.user.name,
        action: 'team:change_role',
        entity: 'membership',
        entityId: body.userId,
        details: { targetUserId: body.userId, newRole: body.role },
      });

      return NextResponse.json({ ok: true, role: body.role });
    }

    if (body.action === 'update-status' && body.userId && body.status) {
      if (!['ativo', 'suspenso', 'bloqueado'].includes(body.status)) {
        return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 });
      }
      if (body.userId === authContext.event.ownerId) {
        return NextResponse.json({ error: 'Não é possível suspender o proprietário.' }, { status: 400 });
      }

      await db
        .update(eventMemberships)
        .set({ status: body.status })
        .where(and(eq(eventMemberships.userId, body.userId), eq(eventMemberships.eventId, eventId)));

      await logAuditAction({
        eventId,
        userId: authContext.user.id,
        userName: authContext.user.name,
        action: 'team:change_status',
        entity: 'membership',
        entityId: body.userId,
        details: { targetUserId: body.userId, newStatus: body.status },
      });

      return NextResponse.json({ ok: true, status: body.status });
    }

    if (body.action === 'update-permissions' && Number.isSafeInteger(body.userId) && body.userId! > 0) {
      const userId = body.userId!;
      const result = db.transaction((tx: typeof db) => {
        const target = tx.select({ role: eventMemberships.role, permissions: eventMemberships.permissions })
          .from(eventMemberships)
          .where(and(eq(eventMemberships.userId, userId), eq(eventMemberships.eventId, eventId))).get();
        if (!target || target.role === 'proprietario' || userId === authContext.event.ownerId) return { error: 'Membro inválido.' };

        let previous: string[] = [];
        try {
          const stored = JSON.parse(target.permissions || '[]');
          if (Array.isArray(stored)) previous = stored.filter((value: unknown) => typeof value === 'string');
        } catch {}
        const permissions = parseOptionalTeamAccess(body.permissions, previous);
        if (!permissions) return { error: 'Confere os acessos adicionais.' };

        tx.update(eventMemberships).set({ permissions: JSON.stringify(permissions) })
          .where(and(eq(eventMemberships.userId, userId), eq(eventMemberships.eventId, eventId))).run();
        return { permissions };
      }, { behavior: 'immediate' }) as { error?: string; permissions?: string[] };
      if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });

      await logAuditAction({
        eventId, userId: authContext.user.id, userName: authContext.user.name,
        action: 'team:change_permissions', entity: 'membership', entityId: userId,
        details: { targetUserId: userId, permissions: result.permissions },
      });
      return NextResponse.json({ ok: true, permissions: result.permissions });
    }

    return NextResponse.json({ error: 'Ação não suportada.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Não foi possível guardar os dados do membro.' }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const authContext = await getEventMembershipContext(slug);

    if (!authContext || authContext.role !== 'proprietario') {
      return NextResponse.json({ error: 'Permissão insuficiente para remover membros.' }, { status: 403 });
    }

    const url = new URL(request.url);
    const targetUserId = Number(url.searchParams.get('userId'));

    if (!targetUserId) {
      return NextResponse.json({ error: 'Identificador de utilizador obrigatório.' }, { status: 400 });
    }

    if (targetUserId === authContext.event.ownerId) {
      return NextResponse.json({ error: 'O proprietário do evento não pode ser removido.' }, { status: 400 });
    }

    const db = getDb();
    await db
      .delete(eventMemberships)
      .where(and(eq(eventMemberships.userId, targetUserId), eq(eventMemberships.eventId, authContext.event.id)));

    await logAuditAction({
      eventId: authContext.event.id,
      userId: authContext.user.id,
      userName: authContext.user.name,
      action: 'team:remove_member',
      entity: 'membership',
      entityId: targetUserId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao remover membro.' },
      { status: 500 }
    );
  }
}
