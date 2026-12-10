import type { RundownAssets, RundownCue } from './studio-rundown';
import type { ProgramItem } from './event-program';

export type PublicLiveProgram = {
  status: 'ready' | 'live' | 'complete';
  current: ProgramItem | null;
  next: ProgramItem | null;
  startedAt: string | null;
};

export type GuestProgram = { programVisible: boolean; program: ProgramItem[]; liveProgram: PublicLiveProgram };

export type OperatorLiveProgram = PublicLiveProgram & {
  program: ProgramItem[];
  currentIndex: number | null;
  needsSelection: boolean;
  cueError: string | null;
  revision: string;
  cues: (RundownCue | null)[];
};

export type LiveProgramPanelState = OperatorLiveProgram & {
  serverNow: number;
  canProject: boolean;
  canLaunchPolls: boolean;
  assets: RundownAssets;
};
