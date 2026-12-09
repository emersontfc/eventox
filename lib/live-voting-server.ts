import 'server-only';
import { rememberScreenCut } from './screen-scene-server';
import { and, asc, count, desc, eq, inArray, sql, isNull } from 'drizzle-orm';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { getDb } from '../db';
import { guestInvitations, guests, guestTables, screenSettings, settings } from '../db/schema';
import { isGuestInvitationToken } from './guest-invitation-server';
import { clearActiveProjection } from './projection-server';
import type { GuestPoll, LivePoll, LivePollStatus, ManagedLivePoll, PollCommand, PollMode, TableBallot, TableGuestPoll, TableVotingAccess } from './live-voting';

const polls = sqliteTable('live_polls', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventId: integer('event_id').notNull(),
  title: text('title').notNull(),
  mode: text('mode').$type<PollMode>().notNull().default('individual'),
  status: text('status').$type<LivePollStatus>().notNull().default('draft'),
  active: integer('active', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

const pollOptions = sqliteTable('live_poll_options', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  pollId: integer('poll_id').notNull(),
  label: text('label').notNull(),
  position: integer('position').notNull(),
});

const pollVotes = sqliteTable('live_poll_votes', {
  pollId: integer('poll_id').notNull(),
  optionId: integer('option_id').notNull(),
  guestId: integer('guest_id').notNull(),
  votedAt: text('voted_at').notNull(),
}, table => [
  primaryKey({ columns: [table.pollId, table.guestId] }),
]);

const tableVotes = sqliteTable('live_poll_table_votes', {
  pollId: integer('poll_id').notNull(),
  optionId: integer('option_id').notNull(),
  tableId: integer('table_id').notNull(),
  votedAt: text('voted_at').notNull(),
}, table => [
  primaryKey({ columns: [table.pollId, table.tableId] }),
]);

const tableAccess = sqliteTable('live_poll_table_access', {
  tableId: integer('table_id').primaryKey(),
  code: text('code').notNull(),
});

type PollRow = typeof polls.$inferSelect;
type OptionRow = typeof pollOptions.$inferSelect;
type EligibleVoter = { member: number; id: number; name: string };

export class PollError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function activePoll(db: ReturnType<typeof getDb>, eventId: number): PollRow | undefined {
  return db.select().from(polls)
    .where(and(eq(polls.eventId, eventId), eq(polls.active, true))).get();
}

function optionsFor(db: ReturnType<typeof getDb>, pollId: number): OptionRow[] {
  return db.select().from(pollOptions).where(eq(pollOptions.pollId, pollId))
    .orderBy(asc(pollOptions.position)).all();
}

function toView(db: ReturnType<typeof getDb>, poll: PollRow, includeVotes: boolean): LivePoll {
  const options = optionsFor(db, poll.id);
  const totals = new Map<number, number>();
  if (includeVotes) {
    const source = poll.mode === 'tables' ? tableVotes : pollVotes;
    const rows: { optionId: number; quantity: number }[] = db.select({
      optionId: source.optionId, quantity: count(),
    }).from(source).where(eq(source.pollId, poll.id)).groupBy(source.optionId).all();
    for (const row of rows) totals.set(row.optionId, row.quantity);
  }

  return {
    id: poll.id, title: poll.title, mode: poll.mode, status: poll.status, active: poll.active,
    options: options.map(option => ({
      id: option.id, label: option.label, votes: includeVotes ? totals.get(option.id) ?? 0 : null,
    })),
    totalVotes: includeVotes ? [...totals.values()].reduce((sum, value) => sum + value, 0) : null,
  };
}

const projectedPollKey = (eventId: number) => `live-poll:projected:${eventId}`;

function eventPoll(db: ReturnType<typeof getDb>, eventId: number, id: number): PollRow | undefined {
  return db.select().from(polls).where(and(eq(polls.eventId, eventId), eq(polls.id, id))).get();
}

function screenPoll(db: ReturnType<typeof getDb>, eventId: number): PollRow | undefined {
  const selection = db.select({ value: settings.value }).from(settings)
    .where(eq(settings.key, projectedPollKey(eventId))).get();
  const selected = selection ? eventPoll(db, eventId, Number(selection.value)) : undefined;
  return selected ?? activePoll(db, eventId) ?? db.select().from(polls)
    .where(and(eq(polls.eventId, eventId), eq(polls.status, 'draft')))
    .orderBy(desc(polls.id)).get();
}

export function getScreenLivePoll(eventId: number): LivePoll | null {
  const db = getDb();
  const poll = screenPoll(db, eventId);
  return poll ? toView(db, poll, poll.status === 'revealed') : null;
}

export function getManagedLivePolls(eventId: number): ManagedLivePoll[] {
  const db = getDb();
  const rows: PollRow[] = db.select().from(polls).where(eq(polls.eventId, eventId))
    .orderBy(desc(polls.active), desc(polls.id)).all();
  return rows.map(row => ({
    ...toView(db, row, true),
    ...(row.mode === 'tables' && row.status === 'open' && row.active
      ? { tableBallots: tableBallots(db, eventId, row.id) } : {}),
  }));
}

export function getTableVotingAccess(eventId: number): TableVotingAccess[] {
  const db = getDb();
  db.run(sql`
    INSERT OR IGNORE INTO ${tableAccess} (table_id)
    SELECT ${guestTables.id} FROM ${guestTables}
    WHERE ${guestTables.eventId} = ${eventId}
      AND NOT EXISTS (SELECT 1 FROM ${tableAccess} WHERE ${tableAccess.tableId} = ${guestTables.id})
  `);
  return db.select({ id: guestTables.id, name: guestTables.name, code: tableAccess.code })
    .from(guestTables).innerJoin(tableAccess, eq(tableAccess.tableId, guestTables.id))
    .where(eq(guestTables.eventId, eventId)).orderBy(asc(guestTables.id)).all();
}

function tableForCode(db: ReturnType<typeof getDb>, eventId: number, code: string): { id: number; name: string } {
  const normalized = code.replace(/[ -]/g, '').toUpperCase();
  const table = /^[A-F0-9]{10}$/.test(normalized) && db.select({ id: guestTables.id, name: guestTables.name })
    .from(tableAccess).innerJoin(guestTables, eq(guestTables.id, tableAccess.tableId))
    .where(and(eq(guestTables.eventId, eventId), eq(tableAccess.code, normalized))).get();
  if (!table) throw new PollError(403, 'Código da mesa inválido. Confirma o código com a organização.');
  return table;
}

export function getTableGuestPoll(eventId: number, code: string | null): TableGuestPoll {
  const db = getDb();
  const table = code === null ? null : tableForCode(db, eventId, code);
  const active = activePoll(db, eventId);
  const poll = active?.mode === 'tables' ? active : null;
  const vote = poll && table ? db.select({ optionId: tableVotes.optionId }).from(tableVotes)
    .where(and(eq(tableVotes.pollId, poll.id), eq(tableVotes.tableId, table.id))).get() : null;
  return {
    poll: poll ? toView(db, poll, poll.status === 'revealed') : null,
    table: table ? { name: table.name, optionId: vote?.optionId ?? null } : null,
  };
}

function tableBallots(db: ReturnType<typeof getDb>, eventId: number, pollId: number): TableBallot[] {
  return db.select({ id: guestTables.id, name: guestTables.name, optionId: tableVotes.optionId })
    .from(guestTables)
    .leftJoin(tableVotes, and(eq(tableVotes.tableId, guestTables.id), eq(tableVotes.pollId, pollId)))
    .where(eq(guestTables.eventId, eventId))
    .orderBy(asc(guestTables.id)).all();
}

function invitationVoters(db: ReturnType<typeof getDb>, eventId: number, token: unknown): EligibleVoter[] {
  if (!isGuestInvitationToken(token)) return [];
  const invitation: typeof guestInvitations.$inferSelect | undefined = db.select().from(guestInvitations)
    .where(and(eq(guestInvitations.eventId, eventId), eq(guestInvitations.token, token))).get();
  if (!invitation) return [];
  const ids = invitation.companionId === null ? [invitation.guestId] : [invitation.guestId, invitation.companionId];
  const members: { id: number; name: string }[] = db.select({ id: guests.id, name: guests.name })
    .from(guests).where(and(eq(guests.eventId, eventId), isNull(guests.deletedAt), inArray(guests.id, ids))).all();
  return ids.flatMap((id, member) => {
    const match = members.find(person => person.id === id);
    return match ? [{ ...match, member }] : [];
  });
}

export function getGuestPoll(eventId: number, token: unknown): GuestPoll {
  const db = getDb();
  const poll = activePoll(db, eventId);
  if (!poll) return { poll: null, voters: [] };

  const eligible = poll.mode === 'individual' ? invitationVoters(db, eventId, token) : [];
  const votesByGuest = new Map<number, number>();
  if (eligible.length) {
    const responses: { guestId: number; optionId: number }[] = db.select({
      guestId: pollVotes.guestId, optionId: pollVotes.optionId,
    }).from(pollVotes).where(and(eq(pollVotes.pollId, poll.id),
      inArray(pollVotes.guestId, eligible.map(voter => voter.id)),
    )).all();
    for (const response of responses) votesByGuest.set(response.guestId, response.optionId);
  }

  return {
    poll: toView(db, poll, poll.status === 'revealed'),
    voters: eligible.map(voter => ({ member: voter.member, name: voter.name, optionId: votesByGuest.get(voter.id) ?? null })),
  };
}

function bumpScreen(db: ReturnType<typeof getDb>, eventId: number, scene?: 'poll' | 'welcome') {
  const now = new Date().toISOString();
  if (scene === 'poll') rememberScreenCut(db, eventId, scene);
  const scenePatch = scene ? {
    activeSceneId: scene, sceneStartedAt: now, autoRotate: false, isPaused: false, holdScene: false, stageStatus: 'no_ar',
  } : {};
  db.insert(screenSettings).values({ eventId, autoRotate: false, updatedAt: now, ...scenePatch })
    .onConflictDoUpdate({
      target: screenSettings.eventId,
      set: { version: sql`${screenSettings.version} + 1`, updatedAt: now, ...scenePatch },
    }).run();
}

export function createLivePoll(eventId: number, title: string, labels: string[], mode: PollMode) {
  const db = getDb();
  db.transaction(() => {
    const row = db.insert(polls).values({ eventId, title, mode, createdAt: new Date().toISOString() })
      .returning({ id: polls.id }).get();
    db.insert(pollOptions).values(labels.map((label, position) => ({ pollId: row.id, label, position }))).run();
    bumpScreen(db, eventId);
  }, { behavior: 'immediate' });
}

export function updateLivePoll(eventId: number, id: number, title: string, labels: string[], resetVotes: boolean, mode?: PollMode) {
  const db = getDb();
  db.transaction(() => {
    const row = eventPoll(db, eventId, id);
    if (!row) throw new PollError(404, 'Votação não encontrada.');

    const previousOptions = optionsFor(db, id);
    const optionsChanged = previousOptions.length !== labels.length ||
      previousOptions.some((option, index) => option.label !== labels[index]);
    const nextMode = mode ?? row.mode;
    if (row.title === title && !optionsChanged && row.mode === nextMode) return;

    const source = row.mode === 'tables' ? tableVotes : pollVotes;
    const hasVotes = !!db.select({ option: source.optionId }).from(source)
      .where(eq(source.pollId, id)).limit(1).get();
    if (hasVotes && !resetVotes) {
      throw new PollError(409, 'Esta votação já tem votos. Confirma a reposição dos votos para guardar as alterações.');
    }

    if (hasVotes) db.delete(source).where(eq(source.pollId, id)).run();
    db.update(polls).set({ title, mode: nextMode, ...(hasVotes ? { status: 'draft', active: false } : {}) })
      .where(eq(polls.id, id)).run();
    // New option IDs prevent an already loaded ballot from casting a vote on the edited question.
    db.delete(pollOptions).where(eq(pollOptions.pollId, id)).run();
    db.insert(pollOptions).values(labels.map((label, position) => ({ pollId: id, label, position }))).run();
    bumpScreen(db, eventId);
  }, { behavior: 'immediate' });
}

function openDraftPoll(db: ReturnType<typeof getDb>, eventId: number, id: number) {
  if (activePoll(db, eventId)?.status === 'open') {
    throw new PollError(409, 'Encerra a votação atual antes de abrir outra.');
  }
  db.update(polls).set({ active: false }).where(and(eq(polls.eventId, eventId), eq(polls.active, true))).run();
  db.update(polls).set({ status: 'open', active: true }).where(eq(polls.id, id)).run();
}

function projectPoll(db: ReturnType<typeof getDb>, eventId: number, id: number) {
  const value = String(id);
  db.insert(settings).values({ key: projectedPollKey(eventId), value })
    .onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  clearActiveProjection(db, eventId);
  bumpScreen(db, eventId, 'poll');
}

export function rundownPolls(db: ReturnType<typeof getDb>, eventId: number) {
  const rows: PollRow[] = db.select().from(polls).where(eq(polls.eventId, eventId)).orderBy(desc(polls.id)).all();
  return rows.map(row => ({
    id: row.id, title: row.title, status: row.status,
    options: optionsFor(db, row.id).map(option => option.label),
  }));
}

export function takeRundownPoll(db: ReturnType<typeof getDb>, eventId: number, id: number) {
  const poll = eventPoll(db, eventId, id);
  if (!poll) throw new PollError(404, 'A votação associada já não existe.');
  if (poll.status === 'draft') openDraftPoll(db, eventId, id);
  projectPoll(db, eventId, id);
}

export function manageLivePoll(eventId: number, id: number, command: PollCommand) {
  const db = getDb();
  db.transaction(() => {
    const row = eventPoll(db, eventId, id);
    if (!row) throw new PollError(404, 'Votação não encontrada.');

    switch (command) {
      case 'open':
        if (row.status !== 'draft') throw new PollError(409, 'Só podes abrir uma votação em rascunho.');
        openDraftPoll(db, eventId, id);
        break;
      case 'close':
        if (!row.active || row.status !== 'open') throw new PollError(409, 'A votação já não está aberta.');
        db.update(polls).set({ status: 'closed' }).where(eq(polls.id, id)).run();
        break;
      case 'reveal':
        if (!row.active || row.status !== 'closed') throw new PollError(409, 'Encerra a votação ativa antes de publicar os resultados.');
        db.update(polls).set({ status: 'revealed' }).where(eq(polls.id, id)).run();
        break;
      case 'project':
        projectPoll(db, eventId, id);
        return;
      case 'delete': {
        const onAir = screenPoll(db, eventId)?.id === id && !!db.select({ scene: screenSettings.activeSceneId })
          .from(screenSettings)
          .where(and(eq(screenSettings.eventId, eventId), eq(screenSettings.activeSceneId, 'poll'))).get();
        db.delete(settings).where(and(eq(settings.key, projectedPollKey(eventId)), eq(settings.value, String(id)))).run();
        db.delete(polls).where(eq(polls.id, id)).run();
        bumpScreen(db, eventId, onAir ? 'welcome' : undefined);
        return;
      }
    }
    bumpScreen(db, eventId);
  }, { behavior: 'immediate' });
}

export function recordPollVote(eventId: number, token: unknown, pollId: number, optionId: number, member: number) {
  const db = getDb();
  db.transaction(() => {
    const voter = invitationVoters(db, eventId, token).find(candidate => candidate.member === member);
    if (!voter) throw new PollError(403, 'Abre o teu convite pessoal para votar.');
    const poll = activePoll(db, eventId);
    if (poll?.id !== pollId || poll.status !== 'open') throw new PollError(409, 'Esta votação já não está aberta.');
    if (poll.mode !== 'individual') throw new PollError(409, 'Usa a página Votar para enviar um voto por mesa.');

    const option = db.select({ id: pollOptions.id }).from(pollOptions)
      .where(and(eq(pollOptions.pollId, pollId), eq(pollOptions.id, optionId))).get();
    if (!option) throw new PollError(400, 'Opção inválida para esta votação.');

    const existing: { optionId: number } | undefined = db.select({ optionId: pollVotes.optionId }).from(pollVotes)
      .where(and(eq(pollVotes.pollId, pollId), eq(pollVotes.guestId, voter.id))).get();
    if (existing) {
      if (existing.optionId !== optionId) throw new PollError(409, 'O voto deste convidado já está registado.');
      return;
    }

    db.insert(pollVotes).values({ pollId, optionId, guestId: voter.id, votedAt: new Date().toISOString() }).run();
    bumpScreen(db, eventId);
  }, { behavior: 'immediate' });
}

export function recordTableVote(
  eventId: number,
  pollId: number,
  optionId: number,
  voter: { tableId: number } | { code: string },
) {
  const db = getDb();
  db.transaction(() => {
    const poll = activePoll(db, eventId);
    if (poll?.id !== pollId || poll.mode !== 'tables' || poll.status !== 'open') {
      throw new PollError(409, 'Esta votação por mesas já não está aberta.');
    }
    const guest = 'code' in voter;
    const table = guest ? tableForCode(db, eventId, voter.code) : db.select({ id: guestTables.id }).from(guestTables)
      .where(and(eq(guestTables.eventId, eventId), eq(guestTables.id, voter.tableId))).get();
    if (!table) throw new PollError(404, 'Mesa não encontrada.');
    const option = db.select({ id: pollOptions.id }).from(pollOptions)
      .where(and(eq(pollOptions.pollId, pollId), eq(pollOptions.id, optionId))).get();
    if (!option) throw new PollError(400, 'Opção inválida para esta votação.');

    if (guest) {
      const previous = db.select({ optionId: tableVotes.optionId }).from(tableVotes)
        .where(and(eq(tableVotes.pollId, pollId), eq(tableVotes.tableId, table.id))).get();
      if (previous?.optionId === optionId) return;
      if (previous) throw new PollError(409, 'Esta mesa já votou. Pede à organização se precisares de corrigir.');
    }

    const votedAt = new Date().toISOString();
    db.insert(tableVotes).values({ pollId, tableId: table.id, optionId, votedAt })
      .onConflictDoUpdate({ target: [tableVotes.pollId, tableVotes.tableId], set: { optionId, votedAt } }).run();
    bumpScreen(db, eventId);
  }, { behavior: 'immediate' });
}
