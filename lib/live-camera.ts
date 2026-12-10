export const liveCameraScene = 'camera_live';

export type CameraCaption = { id: string; name: string; description: string; expiresAt: number };
export type CameraDescription = { type: 'offer' | 'answer'; sdp: string };
export type CameraSignal = { viewer: string; version: string; offer: CameraDescription };
export type CameraState = {
  session: string | null;
  now: number;
  caption: CameraCaption | null;
  answer?: CameraDescription;
  viewers?: CameraSignal[];
  relay?: boolean;
  lan?: boolean;
};

export class CameraRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function cameraEndpoint(slug: string) {
  return `/api/screen/${encodeURIComponent(slug)}/camera`;
}

export async function cameraRequest(
  slug: string, body: object, options: { token?: string; signal?: AbortSignal; keepalive?: boolean } = {},
): Promise<CameraState> {
  const { token, signal, keepalive } = options;
  const response = await fetch(cameraEndpoint(slug), {
    method: 'POST', signal, keepalive, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await response.json() as CameraState & { error?: string };
  if (!response.ok) throw new CameraRequestError(data.error || 'Não foi possível ligar a câmara ao projetor.', response.status);
  return data;
}

export function cameraRtcConfig(lan: boolean): RTCConfiguration {
  return { iceServers: lan ? [] : [{ urls: 'stun:stun.l.google.com:19302' }] };
}

export async function prepareCameraDescription(peer: RTCPeerConnection, type: CameraDescription['type']): Promise<CameraDescription> {
  await peer.setLocalDescription(await (type === 'offer' ? peer.createOffer() : peer.createAnswer()));
  if (peer.iceGatheringState !== 'complete') {
    await new Promise<void>(resolve => {
      function finish() {
        window.clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
      function onState() { if (peer.iceGatheringState === 'complete') finish(); }
      const timer = window.setTimeout(finish, 2200);
      peer.addEventListener('icegatheringstatechange', onState);
      onState();
    });
  }
  const sdp = peer.localDescription?.sdp;
  if (!sdp || peer.signalingState === 'closed') throw new Error('Ligação de vídeo interrompida.');
  return { type, sdp };
}
