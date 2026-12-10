export type LocalVideoCommand =
  | { type: 'play'; id: string; files: File[] }
  | { type: 'stop' | 'skip'; id: string };

export type LocalVideoReport =
  | { type: 'ready' | 'offline' }
  | { type: 'loading' | 'playing' | 'blocked' | 'skipped' | 'ended' | 'stopped' | 'error'; id: string; index: number; message?: string };

export function localVideoChannel(slug: string, session: string) {
  return new BroadcastChannel(`eventox:local-video:${slug}:${session}`);
}
