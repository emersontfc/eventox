import { useEffect } from 'react';

const refreshInterval = 3000;

export function useLiveRefresh(enabled: boolean, refresh: (signal: AbortSignal) => Promise<void>) {
  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    let refreshing = false;

    async function update() {
      clearTimeout(timer);
      if (document.hidden || refreshing || controller.signal.aborted) return;

      refreshing = true;
      try {
        await refresh(controller.signal);
      } catch {
        // Keep the last successful data and retry on the next refresh.
      } finally {
        refreshing = false;
        if (!controller.signal.aborted && !document.hidden) {
          timer = setTimeout(update, refreshInterval);
        }
      }
    }

    timer = setTimeout(update, refreshInterval);
    document.addEventListener('visibilitychange', update);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [enabled, refresh]);
}
