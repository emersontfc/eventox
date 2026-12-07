export type LivePollStatus = 'draft' | 'open' | 'closed' | 'revealed';
export type PollMode = 'individual' | 'tables';

export type LivePoll = {
  id: number;
  title: string;
  mode: PollMode;
  status: LivePollStatus;
  active: boolean;
  options: { id: number; label: string; votes: number | null }[];
  totalVotes: number | null;
};

export type TableVotingAccess = { id: number; name: string; code: string };
export type TableGuestPoll = { poll: LivePoll | null; table: { name: string; optionId: number | null } | null };

export function tableVotePath(slug: string) {
  return `/${encodeURIComponent(slug)}/votar`;
}

export type TableBallot = { id: number; name: string; optionId: number | null };
export type ManagedLivePoll = LivePoll & { tableBallots?: TableBallot[] };

export const pollOptionLetter = (index: number) => String.fromCharCode(65 + index);

export type GuestPoll = {
  poll: LivePoll | null;
  voters: { member: number; name: string; optionId: number | null }[];
};

export type PollCommand = 'open' | 'close' | 'reveal' | 'project' | 'delete';

export const pollStatusLabels: Record<LivePollStatus, string> = {
  draft: 'Rascunho',
  open: 'Aberta',
  closed: 'Encerrada',
  revealed: 'Resultados publicados',
};
