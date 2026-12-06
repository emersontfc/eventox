export const PROJECTOR_HEARTBEAT_MS = 4000;
export const PROJECTOR_TIMEOUT_MS = 13000;

export type ProjectorFrame = {
  sceneId: string;
  sceneStartedAt: string | null;
  projectionId: number | null;
  emergency: boolean;
};

export type ProjectorStatus = {
  frame: ProjectorFrame;
  receivedAt: number;
};

export type ProjectorReport = {
  token: string;
  lastReport: ProjectorStatus | null;
  checkedAt: number;
};

export function projectorFrame(
  settings: { activeSceneId?: string; sceneStartedAt?: string | null; emergencyMode?: boolean },
  projection?: { id: number } | null,
): ProjectorFrame {
  return {
    sceneId: settings.activeSceneId || 'welcome',
    sceneStartedAt: settings.sceneStartedAt ?? null,
    emergency: Boolean(settings.emergencyMode),
    projectionId: settings.emergencyMode ? null : projection?.id ?? null,
  };
}
