import type { ProgramItem } from './event-program';
import type { PublicLiveProgram } from './live-program';

export const MC_BRIEF_LIMIT = 8000;

export type McBrief = { instructions: string; activities: string; revision: number };
export type McPanelData = {
  eventName: string;
  programme: { items: ProgramItem[]; live: PublicLiveProgram } | null;
  brief: McBrief | null;
  canEdit: boolean;
};
