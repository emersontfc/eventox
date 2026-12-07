import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getSessionSecret } from '@/lib/auth';

const dayInSeconds = 24 * 60 * 60;
const issued = new Map<string, { token: string; expires: number }>();

function signature(slug: string, eventId: number, expires: number) {
  return createHmac('sha256', getSessionSecret())
    .update(JSON.stringify(['eventox:projector-status', slug, eventId, expires]))
    .digest();
}

export function issueProjectorToken(slug: string, eventId: number, now: number) {
  const expires = (Math.floor(now / 1000 / dayInSeconds) + 2) * dayInSeconds;
  const base = `${eventId}.${expires}.${signature(slug, eventId, expires).toString('base64url')}`;
  for (const [key, entry] of issued) if (entry.expires <= now / 1000) issued.delete(key);
  const token = issued.get(base)?.token ?? `${base}.${randomBytes(24).toString('base64url')}`;
  issued.set(base, { token, expires });
  return token;
}

export function verifyProjector(slug: string, token: string) {
  const match = /^(\d{1,15})\.(\d{10})\.([\w-]{43})(?:\.[\w-]{32})?$/.exec(token);
  if (!match) return null;
  const eventId = Number(match[1]);
  const expires = Number(match[2]);
  if (expires <= Date.now() / 1000 || eventId < 1) return null;
  const provided = Buffer.from(match[3], 'base64url');
  const expected = signature(slug, eventId, expires);
  return provided.length === expected.length && timingSafeEqual(provided, expected) ? eventId : null;
}

export function verifyIssuedProjector(slug: string, token: string) {
  const eventId = verifyProjector(slug, token);
  return eventId !== null && issued.get(token.slice(0, token.lastIndexOf('.')))?.token === token ? eventId : null;
}
