import { rememberScreenCut } from '@/lib/screen-scene-server';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import {
  screenSettings, liveGames, gameQuestions,
  gameSessions, gameParticipants, gameAnswers
} from '@/db/schema';
import { eq, and, desc, asc, sql } from 'drizzle-orm';
import { getEventMembershipContext, logAuditAction } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

function generatePin(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function quizAccess(slug: string) {
  const access = await getEventMembershipContext(slug);
  if (!access) return null;
  return ['games:manage', 'games:host', 'screen:control'].some(permission =>
    hasPermission(access.role, access.permissions, permission)) ? access : null;
}

const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });

// GET: List live games and session status for this event
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const access = await quizAccess(slug);
    if (!access) return NextResponse.json({ error: 'Acesso reservado ao operador do evento.' }, { status: 403 });
    const db = getDb();
    const event = access.event;

    const games = await db
      .select()
      .from(liveGames)
      .where(and(eq(liveGames.eventId, event.id), eq(liveGames.status, 'ativo')))
      .orderBy(desc(liveGames.id));

    // Get questions for each game
    const gamesWithQuestions = await Promise.all(
      games.map(async (g: any) => {
        const questions = await db
          .select()
          .from(gameQuestions)
          .where(eq(gameQuestions.gameId, g.id))
          .orderBy(asc(gameQuestions.orderIndex), asc(gameQuestions.id));

        return {
          ...g,
          questionCount: questions.length,
          questions: questions.map((q: any) => {
            let parsedOpts = [];
            try { parsedOpts = JSON.parse(q.options); } catch { parsedOpts = []; }
            return { ...q, options: parsedOpts };
          }),
        };
      })
    );

    // Active session info
    const [settings] = await db.select().from(screenSettings).where(eq(screenSettings.eventId, event.id)).limit(1);
    let activeSession = null;

    if (settings?.activeGameSessionId) {
      const [session] = await db
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.id, settings.activeGameSessionId))
        .limit(1);

      if (session) {
        const participants = await db
          .select()
          .from(gameParticipants)
          .where(eq(gameParticipants.sessionId, session.id))
          .orderBy(desc(gameParticipants.score));

        activeSession = {
          ...session,
          participantCount: participants.length,
          topPlayers: participants.slice(0, 5),
        };
      }
    }

    return NextResponse.json({
      games: gamesWithQuestions,
      activeSession,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao listar jogos.' },
      { status: 500 }
    );
  }
}

// POST: Manage games and host live sessions
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const access = await quizAccess(slug);
    if (!access) return NextResponse.json({ error: 'Acesso reservado ao operador do evento.' }, { status: 403 });

    const db = getDb();
    const eventId = access.event.id;
    const userId = access.user.id;
    const now = new Date().toISOString();

    const body = await request.json() as {
      action?: string;
      gameId?: number;
      sessionId?: number;
      questionIndex?: number;
      title?: string;
      description?: string;
      gameType?: string;
      questionData?: {
        id?: number;
        title: string;
        questionType?: string;
        options: string[];
        correctAnswer: string;
        timeLimit?: number;
        points?: number;
        explanation?: string;
      };
    };

    const action = body.action || '';

    if (action === 'create-game') {
      const title = String(body.title || 'Quiz da celebração').trim().slice(0, 120);
      if (!title) return NextResponse.json({ error: 'Indica o título do quiz.' }, { status: 400 });
      const game = db.insert(liveGames).values({
        eventId, title, description: body.description || '', gameType: body.gameType || 'quiz',
        settings: JSON.stringify({ timePerQuestion: 20 }), status: 'ativo', createdAt: now,
      }).returning().get();
      return NextResponse.json({ ok: true, game });
    }

    const game = body.gameId
      ? db.select().from(liveGames).where(and(eq(liveGames.id, body.gameId), eq(liveGames.eventId, eventId),
          eq(liveGames.status, 'ativo'))).get()
      : null;
    const settings = db.select().from(screenSettings).where(eq(screenSettings.eventId, eventId)).get();
    const isActiveGame = Boolean(settings?.activeGameSessionId && settings.activeGameId === game?.id);

    if (action === 'add-question' || action === 'update-question') {
      if (!game || !body.questionData) return NextResponse.json({ error: 'Quiz não encontrado.' }, { status: 404 });
      if (isActiveGame) return conflict('Encerra a sala antes de editar as perguntas deste quiz.');
      const q = body.questionData;
      const title = String(q.title ?? '').trim();
      const options = Array.isArray(q.options) ? q.options.map(option => String(option ?? '').trim()) : [];
      const correct = String(q.correctAnswer ?? '');
      const timeLimit = q.timeLimit ?? 20;
      const points = q.points ?? 1000;
      if (!title || title.length > 160 || options.length < 2 || options.length > 4 ||
          options.some(option => !option || option.length > 100) ||
          new Set(options.map(option => option.toLocaleLowerCase('pt'))).size !== options.length ||
          !/^[0-3]$/.test(correct) || Number(correct) >= options.length ||
          !Number.isInteger(timeLimit) || timeLimit < 5 || timeLimit > 120 ||
          !Number.isInteger(points) || points < 100 || points > 5000) {
        return NextResponse.json({ error: 'Verifica a pergunta, as opções, a resposta certa, a duração e os pontos.' }, { status: 400 });
      }

      const values = { title, options: JSON.stringify(options), correctAnswer: correct, timeLimit, points,
        explanation: String(q.explanation ?? '').trim().slice(0, 250) };
      if (action === 'update-question') {
        if (!q.id) return NextResponse.json({ error: 'Pergunta não encontrada.' }, { status: 404 });
        const question = db.update(gameQuestions).set(values)
          .where(and(eq(gameQuestions.id, q.id), eq(gameQuestions.gameId, game.id))).returning().get();
        if (!question) return NextResponse.json({ error: 'Pergunta não encontrada.' }, { status: 404 });
        return NextResponse.json({ ok: true, question });
      }
      const order = db.select({ value: sql<number>`coalesce(max(${gameQuestions.orderIndex}), 0) + 1` })
        .from(gameQuestions).where(eq(gameQuestions.gameId, game.id)).get();
      const question = db.insert(gameQuestions).values({
        ...values, gameId: game.id, orderIndex: order.value, questionType: q.questionType || 'multiple_choice', createdAt: now,
      }).returning().get();
      return NextResponse.json({ ok: true, question });
    }

    const screenVersion = sql`coalesce(${screenSettings.version}, 0) + 1`;
    const quizScene = { activeSceneId: 'quiz', updatedAt: now };
    const manualQuizScene = settings?.autoRotate ? { updatedAt: now } : quizScene;
    if (action === 'start-session') {
      if (!game) return NextResponse.json({ error: 'Quiz não encontrado.' }, { status: 404 });
      if (settings?.activeGameSessionId) return conflict('Já existe uma sala aberta. Encerra-a antes de iniciar outra.');
      const firstQuestion = db.select({ id: gameQuestions.id }).from(gameQuestions)
        .where(eq(gameQuestions.gameId, game.id)).get();
      if (!firstQuestion) return conflict('Adiciona pelo menos uma pergunta antes de abrir a sala.');

      const session = db.transaction(() => {
        const pin = generatePin();
        const opened = db.insert(gameSessions).values({
          gameId: game.id, eventId, pin, status: 'lobby', currentQuestionIndex: 0, version: 1, createdAt: now,
        }).returning().get();
        if (!settings?.autoRotate) rememberScreenCut(db, eventId, 'quiz');
        const screen = {
          ...manualQuizScene, activeGameId: game.id, activeGameSessionId: opened.id,
          ...(!settings?.autoRotate ? { sceneStartedAt: now } : {}),
        };
        db.insert(screenSettings).values({ eventId, ...screen }).onConflictDoUpdate({
          target: screenSettings.eventId, set: { ...screen, version: screenVersion },
        }).run();
        return opened;
      }, { behavior: 'immediate' });

      await logAuditAction({
        eventId, userId, userName: access.user.name, action: 'games:start_session',
        entity: 'game_sessions', details: { sessionId: session.id },
      });
      return NextResponse.json({ ok: true, session });
    }

    const session = body.sessionId && settings?.activeGameSessionId === body.sessionId
      ? db.select().from(gameSessions).where(and(eq(gameSessions.id, body.sessionId), eq(gameSessions.eventId, eventId))).get()
      : null;
    if (!session || session.status === 'concluded') {
      return NextResponse.json({ error: 'Esta sala já não está ativa.' }, { status: 404 });
    }

    if (action === 'start-question') {
      const index = body.questionIndex ?? 0;
      if (!Number.isSafeInteger(index) || index < 0) return NextResponse.json({ error: 'Pergunta inválida.' }, { status: 400 });
      if (session.status !== 'lobby' && session.status !== 'question_ended') {
        return conflict('Revela a resposta atual antes de lançar outra pergunta.');
      }
      const question = db.select({ id: gameQuestions.id }).from(gameQuestions).where(eq(gameQuestions.gameId, session.gameId))
        .orderBy(asc(gameQuestions.orderIndex), asc(gameQuestions.id)).limit(1).offset(index).get();
      if (!question) return NextResponse.json({ error: 'Pergunta não encontrada.' }, { status: 404 });
      const answered = db.select({ id: gameAnswers.id }).from(gameAnswers)
        .where(and(eq(gameAnswers.sessionId, session.id), eq(gameAnswers.questionId, question.id))).get();
      if (answered || (session.status === 'question_ended' && session.currentQuestionIndex === index)) {
        return conflict('Esta pergunta já foi lançada nesta partida.');
      }
      db.transaction(() => {
        db.update(gameSessions).set({ status: 'question_active', currentQuestionIndex: index,
          questionStartedAt: now, version: sql`${gameSessions.version} + 1` })
          .where(eq(gameSessions.id, session.id)).run();
        db.update(screenSettings).set({ ...manualQuizScene, version: screenVersion }).where(eq(screenSettings.eventId, eventId)).run();
      }, { behavior: 'immediate' });
      return NextResponse.json({ ok: true, status: 'question_active', questionIndex: index });
    }

    if (action === 'reveal-answer' || action === 'show-podium' || action === 'end-session') {
      if (action === 'reveal-answer' && session.status !== 'question_active') return conflict('Ainda não há uma pergunta em curso.');
      if (action === 'show-podium' && session.status === 'question_active') return conflict('Revela a resposta atual antes de mostrar o pódio.');
      const status = action === 'end-session' ? 'concluded' : action === 'show-podium' ? 'podium' : 'question_ended';
      const screen = status === 'concluded'
        ? {
            activeGameId: null, activeGameSessionId: null, updatedAt: now,
            ...(!settings?.autoRotate ? { activeSceneId: 'welcome', sceneStartedAt: now } : {}),
          }
        : manualQuizScene;
      db.transaction(() => {
        db.update(gameSessions).set({ status, version: sql`${gameSessions.version} + 1` })
          .where(eq(gameSessions.id, session.id)).run();
        db.update(screenSettings).set({ ...screen, version: screenVersion }).where(eq(screenSettings.eventId, eventId)).run();
      }, { behavior: 'immediate' });
      return NextResponse.json({ ok: true, status });
    }

    // 8. Rehearsal Mode: Simulate 10 participants with scores
    if (action === 'simulate-players') {
      if (session.status !== 'lobby' || db.select({ id: gameParticipants.id }).from(gameParticipants)
        .where(eq(gameParticipants.sessionId, session.id)).get()) {
        return conflict('A simulação está disponível numa sala de ensaio sem participantes.');
      }
      const simulatedNames = [
        { name: 'Dr. João Machel', table: '1', avatar: '👨‍⚕️', score: 2850 },
        { name: 'Dra. Maria Lurdes', table: '2', avatar: '👩‍⚕️', score: 2600 },
        { name: 'Eng. Américo', table: '1', avatar: '🎓', score: 2450 },
        { name: 'Prof. Bento Sitoe', table: '3', avatar: '📚', score: 2100 },
        { name: 'Tia Helena', table: '4', avatar: '✨', score: 1950 },
        { name: 'Marta Charles', table: '2', avatar: '🥂', score: 1800 },
        { name: 'Carlos Jr.', table: '4', avatar: '🎉', score: 1750 },
        { name: 'Dra. Vanessa', table: '3', avatar: '🌟', score: 1600 },
        { name: 'Paulo Silva', table: '5', avatar: '🏆', score: 1400 },
        { name: 'Isabel Cossa', table: '5', avatar: '👏', score: 1250 },
      ];

      for (const p of simulatedNames) {
        await db.insert(gameParticipants).values({
          sessionId: session.id,
          nickname: p.name,
          tableNumber: p.table,
          avatar: p.avatar,
          score: p.score,
          streak: Math.floor(p.score / 800),
          isConnected: true,
          lastActiveAt: now,
          createdAt: now,
        });
      }

      db.update(gameSessions).set({ version: sql`${gameSessions.version} + 1` })
        .where(eq(gameSessions.id, session.id)).run();

      return NextResponse.json({ ok: true, simulatedCount: simulatedNames.length });
    }

    return NextResponse.json({ error: 'Ação não suportada.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao processar comando do jogo.' },
      { status: 500 }
    );
  }
}
