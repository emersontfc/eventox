'use client';

import { useEffect, useRef, useState } from 'react';
import { projectorClockNow, scheduledPlayback, type ProjectorRehearsal, type ProjectorRundown } from '@/lib/projector-rundown';

export function useProjectorRundown({
  plan, serverTime, offline, automatic, rehearsal, emergency,
}: {
  plan?: ProjectorRundown | null;
  serverTime?: number;
  offline: boolean;
  automatic: boolean;
  rehearsal: ProjectorRehearsal | null;
  emergency: boolean;
}) {
  const liveOrigin = useRef(0);
  const [liveClock, setLiveClock] = useState(0);
  const [rehearsalClock, setRehearsalClock] = useState(0);

  useEffect(() => {
    liveOrigin.current = performance.now();
    setLiveClock(serverTime ?? 0);
  }, [serverTime]);

  useEffect(() => {
    if (!serverTime) return;
    const tick = () => setLiveClock(serverTime + performance.now() - liveOrigin.current);
    tick();
    if (!offline || !automatic || rehearsal) return;
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [serverTime, offline, automatic, rehearsal]);

  useEffect(() => {
    if (!rehearsal) return;
    const tick = () => setRehearsalClock(projectorClockNow());
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [rehearsal]);

  if (!plan || emergency || (!rehearsal && (!offline || !automatic))) return null;
  const now = rehearsal
    ? plan.dayStart + rehearsal.offsetMs + Math.max(0, rehearsalClock - rehearsal.startedAt) * rehearsal.rate
    : liveClock;
  return { now, playback: scheduledPlayback(plan, now, Boolean(rehearsal)) };
}
