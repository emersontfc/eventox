import 'server-only';

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { screenSettings, settings } from '@/db/schema';
import { publishScreenScene } from '@/lib/screen-scene-server';
import { liveCameraScene, type CameraCaption, type CameraDescription, type CameraSignal, type CameraState } from '@/lib/live-camera';

type Viewer = { viewer: string; version: string; offer?: CameraDescription; updatedAt: number; answer?: CameraDescription; relay?: boolean };
type RelayFrame = { sequence: number; bytes: Uint8Array<ArrayBuffer>; receivedAt: number };
type Broadcast = {
  session: string;
  until: number;
  lan: boolean;
  caption: CameraCaption | null;
  viewers: Map<string, Viewer>;
  frame?: RelayFrame;
};
const live = new Map<number, Broadcast>();
const lease = 12000;
const viewerLease = 14000;
const maxViewers = 5;
const keyFor = (eventId: number) => `camera:return:${eventId}`;

export class CameraError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

function readScreenState(eventId: number) {
  return getDb().select().from(screenSettings).where(eq(screenSettings.eventId, eventId)).get() as
    typeof screenSettings.$inferSelect | undefined;
}

export function recoverCameraScene(state: typeof screenSettings.$inferSelect): typeof screenSettings.$inferSelect {
  if (state.activeSceneId !== liveCameraScene || (live.get(state.eventId)?.until ?? 0) > Date.now()) return state;
  const db = getDb();
  return db.transaction((tx: typeof db) => {
    const current = tx.select().from(screenSettings).where(eq(screenSettings.eventId, state.eventId)).get();
    if (!current || current.activeSceneId !== liveCameraScene || (live.get(state.eventId)?.until ?? 0) > Date.now()) {
      return current ?? state;
    }

    const key = keyFor(state.eventId);
    const previous = tx.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
    const scene = previous && previous !== liveCameraScene ? previous : 'welcome';
    publishScreenScene(tx, state.eventId, scene, new Date().toISOString());
    tx.delete(settings).where(eq(settings.key, key)).run();
    live.delete(state.eventId);
    return tx.select().from(screenSettings).where(eq(screenSettings.eventId, state.eventId)).get() ?? current;
  }, { behavior: 'immediate' });
}

function currentBroadcast(eventId: number) {
  const state = readScreenState(eventId);
  if (!state || state.activeSceneId !== liveCameraScene) {
    live.delete(eventId);
    return null;
  }

  const channel = live.get(eventId);
  if (!channel || channel.until <= Date.now()) {
    recoverCameraScene(state);
    return null;
  }

  const now = Date.now();
  for (const [id, viewer] of channel.viewers) {
    if (now - viewer.updatedAt > viewerLease) channel.viewers.delete(id);
  }
  return channel;
}

export function startCamera(eventId: number, lan = true): CameraState {
  if (currentBroadcast(eventId)) throw new CameraError('Já há uma câmara no ar neste evento.');
  if (readScreenState(eventId)?.emergencyMode) throw new CameraError('A câmara fica disponível depois de encerrares o aviso ativo.');
  const db = getDb();
  const now = Date.now();
  const channel: Broadcast = { session: randomUUID(), until: now + lease, lan, caption: null, viewers: new Map() };
  db.transaction((tx: typeof db) => {
    const previous = tx.select({ scene: screenSettings.activeSceneId }).from(screenSettings)
      .where(eq(screenSettings.eventId, eventId)).get()?.scene;
    const key = keyFor(eventId);
    const value = previous && previous !== liveCameraScene ? previous : 'welcome';
    tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
    publishScreenScene(tx, eventId, liveCameraScene, new Date(now).toISOString());
  }, { behavior: 'immediate' });
  live.set(eventId, channel);
  return { session: channel.session, now, caption: null, lan };
}

function ownerBroadcast(eventId: number, session: string) {
  const channel = currentBroadcast(eventId);
  if (!channel || channel.session !== session) throw new CameraError('A transmissão da câmara terminou.');
  return channel;
}

export function stopCamera(eventId: number, session: string) {
  const channel = currentBroadcast(eventId);
  if (channel?.session !== session) return;
  live.delete(eventId);
  const state = readScreenState(eventId);
  if (state) recoverCameraScene(state);
}

export function pollCamera(eventId: number, session: string): CameraState {
  const channel = ownerBroadcast(eventId, session);
  const now = Date.now();
  channel.until = now + lease;
  const viewers = Array.from(channel.viewers.values());
  return { session, now, caption: null, lan: channel.lan, relay: !channel.lan && viewers.some(viewer => viewer.relay === true),
    viewers: viewers.flatMap(({ viewer, version, offer }) => offer ? [{ viewer, version, offer }] satisfies CameraSignal[] : []) };

}

export function cameraCaption(eventId: number, session: string, name: string, description: string): CameraState {
  const channel = ownerBroadcast(eventId, session);
  const now = Date.now();
  channel.caption = name ? { id: randomUUID(), name, description, expiresAt: now + 10000 } : null;
  return { session, now, caption: channel.caption };
}

export function cameraAnswer(eventId: number, session: string, viewerId: string, version: string, answer: CameraDescription) {
  const viewer = ownerBroadcast(eventId, session).viewers.get(viewerId);
  if (viewer?.version === version) viewer.answer = answer;
}

export function cameraViewer(eventId: number, viewerId: string, offer?: CameraDescription, session?: string, relay?: boolean): CameraState {
  const channel = currentBroadcast(eventId);
  const now = Date.now();
  if (!channel) return { session: null, now, caption: null };
  if (channel.lan) relay = false;
  let viewer = channel.viewers.get(viewerId);
  if ((offer || relay) && session === channel.session && (!viewer || offer || !viewer.relay)) {
    if (!viewer && channel.viewers.size >= maxViewers) throw new CameraError('Há demasiados ecrãs ligados à câmara.');
    viewer = { viewer: viewerId, version: randomUUID(), offer, relay, updatedAt: now };
    channel.viewers.set(viewerId, viewer);
  }
  if (viewer) viewer.updatedAt = now;
  const caption = channel.caption && channel.caption.expiresAt > now ? channel.caption : null;
  return { session: channel.session, now, caption, lan: channel.lan, ...(viewer?.answer ? { answer: viewer.answer } : {}) };
}

export function putCameraFrame(eventId: number, session: string, bytes: Uint8Array<ArrayBuffer>) {
  const channel = ownerBroadcast(eventId, session);
  if (channel.lan) throw new CameraError('O modo LAN só aceita vídeo direto.', 403);
  const now = Date.now();
  if (channel.frame && now - channel.frame.receivedAt < 65) return;
  channel.frame = { sequence: (channel.frame?.sequence ?? 0) + 1, bytes, receivedAt: now };
}

export function getCameraFrame(eventId: number, session: string, after: number): RelayFrame | null {
  const channel = currentBroadcast(eventId);
  const frame = channel?.session === session ? channel.frame : null;
  return frame && frame.sequence > after && Date.now() - frame.receivedAt <= 3000 ? frame : null;
}
