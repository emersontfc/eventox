import { NextResponse } from 'next/server';
import { getCurrentUser, hashPassword, verifyPassword, logAuditAction } from '../../../../lib/auth';
import { getDb } from '../../../../db';
import { users } from '../../../../db/schema';
import { and, eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Entra com o email e a palavra-passe da tua conta.' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => null) as {
      name?: string;
      phone?: string;
      avatarUrl?: string;
      currentPassword?: string;
      newPassword?: string;
    } | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
      [body.name, body.phone, body.avatarUrl, body.currentPassword, body.newPassword]
        .some(value => value !== undefined && typeof value !== 'string')) {
      return NextResponse.json({ error: 'Dados de perfil inválidos.' }, { status: 400 });
    }

    const db = getDb();
    const [fullUser] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    if (!fullUser) {
      return NextResponse.json({ error: 'Utilizador não encontrado.' }, { status: 404 });
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date().toISOString(),
    };

    if (body.name && body.name.trim().length >= 2) {
      updates.name = body.name.trim();
    }
    if (body.phone !== undefined) {
      updates.phone = body.phone.trim() || null;
    }
    if (body.avatarUrl !== undefined) {
      updates.avatarUrl = body.avatarUrl.trim() || null;
    }

    if (body.newPassword !== undefined) {
      const newPassword = body.newPassword.trim();
      if (newPassword.length < 6) {
        return NextResponse.json(
          { error: 'A nova palavra-passe deve ter pelo menos 6 caracteres.' },
          { status: 400 }
        );
      }
      if (!body.currentPassword?.trim()) {
        return NextResponse.json(
          { error: 'É necessário introduzir a palavra-passe atual para definir uma nova.' },
          { status: 400 }
        );
      }
      if (!verifyPassword(body.currentPassword, fullUser.passwordHash)) {
        return NextResponse.json({ error: 'A palavra-passe atual da conta está incorreta.' }, { status: 401 });
      }
      updates.passwordHash = hashPassword(newPassword);
    }

    const [saved] = await db.update(users).set(updates).where(and(
      eq(users.id, user.id),
      updates.passwordHash ? eq(users.passwordHash, fullUser.passwordHash) : undefined,
    )).returning({ id: users.id });
    if (!saved) {
      return NextResponse.json({ error: 'A conta foi alterada. Volta a introduzir a tua palavra-passe atual.' }, { status: 409 });
    }

    await logAuditAction({
      userId: user.id,
      userName: user.name,
      action: 'user:profile_update',
      entity: 'user',
      entityId: user.id,
      details: { changedPassword: Boolean(updates.passwordHash) },
    });

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: updates.name || user.name,
        phone: updates.phone !== undefined ? updates.phone : user.phone,
        avatarUrl: updates.avatarUrl !== undefined ? updates.avatarUrl : user.avatarUrl,
        globalRole: user.globalRole,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Não foi possível atualizar o perfil.' }, { status: 500 });
  }
}
