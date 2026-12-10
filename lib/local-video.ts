export type LocalVideoCommand = { type: 'play'; id: string; file: File } | { type: 'stop'; id: string };

export type LocalVideoReport = { type: 'ready' | 'offline' } | {
  type: 'playing' | 'blocked' | 'ended' | 'stopped' | 'error';
  id: string;
  message?: string;
};

export function localVideoChannel(slug: string, session: string) {
  return new BroadcastChannel(`eventox:local-video:${slug}:${session}`);
}
