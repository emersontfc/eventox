'use client';

import { useEffect, useRef, useState } from 'react';
import { rehearsalSpeed, scheduleMinute, scheduledPlayback, type ProjectorRundown } from '@/lib/projector-rundown';

export function useProjectorRundown({
  plan, serverTime, offline, automatic, rehearsal, emergency,
}: {
  plan?: ProjectorRundown | null;
  serverTime?: number;
  offline: boolean;
  automatic: boolean;
  rehearsal: string;
  emergency: boolean;
}) {
  const liveOrigin = useRef(0);
  const [liveClock, setLiveClock] = useState(0);
  const [rehearsalElapsed, setRehearsalElapsed] = useState(0);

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
    setRehearsalElapsed(0);
    if (!rehearsal) return;
    const start = performance.now();
    const timer = window.setInterval(() => setRehearsalElapsed((performance.now() - start) * rehearsalSpeed), 100);
    return () => window.clearInterval(timer);
  }, [rehearsal]);

  if (!plan || emergency || (!rehearsal && (!offline || !automatic))) return null;
  const now = rehearsal
    ? plan.dayStart + scheduleMinute(rehearsal) * 60_000 + rehearsalElapsed
    : liveClock;
  return { now, playback: scheduledPlayback(plan, now, Boolean(rehearsal)) };
}
