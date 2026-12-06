import { useEffect } from 'react';

const refreshInterval = 3000;

export function useLiveRefresh(
  enabled: boolean,
  refresh: (signal: AbortSignal) => Promise<void>,
  includeHidden = false,
) {
  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    let refreshing = false;
    const canRefresh = () => !controller.signal.aborted && (includeHidden || !document.hidden);

    async function update() {
      clearTimeout(timer);
      if (refreshing || !canRefresh()) return;

      refreshing = true;
      try {
        await refresh(controller.signal);
      } catch {
        // Keep the last successful data and retry on the next refresh.
      } finally {
        refreshing = false;
        if (canRefresh()) {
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
  }, [enabled, refresh, includeHidden]);
}
