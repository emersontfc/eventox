import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { events, gameSessions, gameParticipants, gameQuestions, gameAnswers, screenSettings } from '@/db/schema';
import { and, asc, eq, sql } from 'drizzle-orm';
import { signToken, verifyToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ slug: string }> };
type Db = ReturnType<typeof getDb>;
type Session = typeof gameSessions.$inferSelect;
type Player = typeof gameParticipants.$inferSelect;
type QuizToken = { purpose: 'quiz-player'; sessionId: number; participantId: number; exp: number };

const isId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});
const fail = (error: string, status = 400) => reply({ error }, status);

function findEvent(db: Db, slug: string) {
  return db.select({ id: events.id }).from(events).where(eq(events.slug, slug.toLowerCase().trim())).get();
}

function activeSessionId(db: Db, eventId: number): number | null {
  return db.select({ id: screenSettings.activeGameSessionId }).from(screenSettings)
    .where(eq(screenSettings.eventId, eventId)).get()?.id ?? null;
}

function findSession(db: Db, eventId: number, sessionId: number): Session | undefined {
  return db.select().from(gameSessions)
    .where(and(eq(gameSessions.eventId, eventId), eq(gameSessions.id, sessionId))).get();
}

function questionsFor(db: Db, session: Session): (typeof gameQuestions.$inferSelect)[] {
  return db.select().from(gameQuestions).where(eq(gameQuestions.gameId, session.gameId))
    .orderBy(asc(gameQuestions.orderIndex), asc(gameQuestions.id)).all();
}

function readPlayerToken(request: Request): QuizToken | null {
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') && header.length < 1024
    ? verifyToken<QuizToken>(header.slice(7)) : null;
  return token?.purpose === 'quiz-player' && isId(token.sessionId) && isId(token.participantId) ? token : null;
}

function findPlayer(db: Db, token: QuizToken): Player | undefined {
  return db.select().from(gameParticipants).where(and(
    eq(gameParticipants.sessionId, token.sessionId), eq(gameParticipants.id, token.participantId),
  )).get();
}

function optionsFor(serialized: string): string[] {
  try {
    const options: unknown = JSON.parse(serialized);
    return Array.isArray(options) && options.every(option => typeof option === 'string') ? options : [];
  } catch {
    return [];
  }
}

export async function GET(request: Request, { params }: Context) {
  try {
    const db = getDb();
    const event = findEvent(db, (await params).slug);
    if (!event) return fail('Evento não encontrado.', 404);

    const token = readPlayerToken(request);
    if (!token && request.headers.has('Authorization')) return fail('Volta a entrar na sala do quiz.', 401);
    const sessionId = token?.sessionId ?? activeSessionId(db, event.id);
    const session = sessionId ? findSession(db, event.id, sessionId) : undefined;
    if (!session) return reply({ hasActiveSession: false });

    const player = token ? findPlayer(db, token) : null;
    if (token && !player) return fail('Volta a entrar na sala do quiz.', 401);

    const questions = questionsFor(db, session);
    const question = player && session.questionStartedAt ? questions[session.currentQuestionIndex] : undefined;
    const answer = question && player && db.select().from(gameAnswers).where(and(
      eq(gameAnswers.sessionId, session.id), eq(gameAnswers.participantId, player.id), eq(gameAnswers.questionId, question.id),
    )).get();
    const reveal = session.status !== 'question_active';

    return reply({
      hasActiveSession: session.status !== 'concluded',
      session: { id: session.id, pin: session.pin, status: session.status, questionStartedAt: session.questionStartedAt },
      participant: player && answer && !reveal ? { ...player, score: player.score - answer.points, streak: 0 } : player,
      currentQuestion: question ? {
        id: question.id, orderIndex: session.currentQuestionIndex + 1, totalQuestions: questions.length,
        title: question.title, options: optionsFor(question.options), timeLimit: question.timeLimit, points: question.points,
      } : null,
      hasAnsweredCurrent: Boolean(answer),
      lastAnswerResult: answer ? {
        answer: answer.answer, ...(reveal ? { isCorrect: answer.isCorrect, pointsEarned: answer.points } : {}),
      } : null,
      timestamp: Date.now(),
    });
  } catch {
    return fail('Erro ao obter dados do jogo.', 500);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const db = getDb();
    const event = findEvent(db, (await params).slug);
    if (!event) return fail('Evento não encontrado.', 404);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return fail('Pedido inválido.');

    if (body.action === 'join') {
      const pin = typeof body.pin === 'string' ? body.pin.replace(/\s/g, '') : '';
      const nickname = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 30) : '';
      const tableNumber = typeof body.tableNumber === 'string' ? body.tableNumber.trim().slice(0, 10) : '';
      const avatar = typeof body.avatar === 'string' ? body.avatar.slice(0, 16) : '🎉';
      if (!/^\d{6}$/.test(pin) || !nickname) return fail('Indica o PIN de seis dígitos e o teu nome.');

      return db.transaction(() => {
        const id = activeSessionId(db, event.id);
        const session = id ? findSession(db, event.id, id) : undefined;
        if (!session || session.pin !== pin || session.status === 'concluded') return fail('PIN inválido ou sala encerrada.', 404);
        const token = readPlayerToken(request);
        const player = token?.sessionId === session.id ? findPlayer(db, token) : undefined;
        if (player) return reply({ ok: true, participant: player, sessionId: session.id, playerToken: request.headers.get('Authorization')?.slice(7) });
        if (session.status === 'podium') return fail('Este quiz já terminou.', 409);

        const duplicate = db.select({ id: gameParticipants.id }).from(gameParticipants).where(and(
          eq(gameParticipants.sessionId, session.id), sql`lower(${gameParticipants.nickname}) = lower(${nickname})`,
        )).get();
        if (duplicate) return fail('Esse nome já está em uso nesta sala. Escolhe outro nome.', 409);

        const now = new Date().toISOString();
        const participant = db.insert(gameParticipants).values({
          sessionId: session.id, nickname, tableNumber: tableNumber || null, avatar, lastActiveAt: now, createdAt: now,
        }).returning().get();
        db.update(gameSessions).set({ version: sql`${gameSessions.version} + 1` }).where(eq(gameSessions.id, session.id)).run();
        const playerToken = signToken<QuizToken>({
          purpose: 'quiz-player', sessionId: session.id, participantId: participant.id,
          exp: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
        });
        return reply({ ok: true, participant, sessionId: session.id, playerToken });
      }, { behavior: 'immediate' });
    }

    if (body.action !== 'submit-answer') return fail('Ação não suportada.');
    const token = readPlayerToken(request);
    if (!token) return fail('Volta a entrar na sala antes de responder.', 401);
    if (!isId(body.questionId) || typeof body.answer !== 'string' || !/^\d{1,2}$/.test(body.answer)) {
      return fail('Seleciona uma opção válida.');
    }
    const choice = body.answer;

    return db.transaction(() => {
      const session = findSession(db, event.id, token.sessionId);
      const player = findPlayer(db, token);
      if (!session || !player) return fail('Sessão ou participante não encontrado.', 404);
      const question = questionsFor(db, session)[session.currentQuestionIndex];
      if (!question || question.id !== body.questionId) return fail('A pergunta mudou. Aguarda a atualização.', 409);
      const previous = db.select({ answer: gameAnswers.answer }).from(gameAnswers).where(and(
        eq(gameAnswers.sessionId, session.id), eq(gameAnswers.participantId, player.id), eq(gameAnswers.questionId, question.id),
      )).get();
      if (previous) {
        return previous.answer === choice
          ? reply({ ok: true, answer: previous.answer }) : fail('Já respondeste a esta pergunta.', 409);
      }
      if (session.status !== 'question_active' || !session.questionStartedAt) return fail('Esta pergunta já está fechada.', 409);
      const options = optionsFor(question.options);
      if (Number(choice) >= options.length) return fail('Seleciona uma opção válida.');

      const responseMs = Math.max(100, Date.now() - new Date(session.questionStartedAt).getTime());
      const limitMs = question.timeLimit * 1000;
      if (responseMs > limitMs + 2000) return fail('O tempo para responder terminou.', 409);
      const correct = question.correctAnswer.trim().toLowerCase();
      const isCorrect = /^\d{1,2}$/.test(correct) && Number(correct) < options.length
        ? Number(correct) === Number(choice)
        : correct === options[Number(choice)].trim().toLowerCase();
      const points = isCorrect ? Math.round(question.points * (1 - Math.min(1, responseMs / limitMs) * 0.5)) : 0;
      const now = new Date().toISOString();
      db.insert(gameAnswers).values({ sessionId: session.id, participantId: player.id, questionId: question.id,
        answer: choice, isCorrect, points, responseMs, createdAt: now }).run();
      db.update(gameParticipants).set({ score: player.score + points, streak: isCorrect ? player.streak + 1 : 0, lastActiveAt: now })
        .where(eq(gameParticipants.id, player.id)).run();
      db.update(gameSessions).set({ version: sql`${gameSessions.version} + 1` }).where(eq(gameSessions.id, session.id)).run();
      return reply({ ok: true, answer: choice });
    }, { behavior: 'immediate' });
  } catch {
    return fail('Erro ao processar o pedido do quiz.', 500);
  }
}
