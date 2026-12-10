'use client';

import { useEffect } from 'react';

export function useProjectorWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;

    let lock: WakeLockSentinel | null = null;
    let requesting = false;
    let disposed = false;
    async function keepAwake() {
      if (document.hidden || requesting || (lock && !lock.released)) return;
      requesting = true;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (disposed) await next.release();
        else lock = next;
      } catch {
        // Some browsers and operating systems restrict screen wake locks.
      } finally {
        requesting = false;
      }
    }

    void keepAwake();
    document.addEventListener('visibilitychange', keepAwake);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', keepAwake);
      if (lock && !lock.released) void lock.release().catch(() => {});
    };
  }, [active]);
}
