'use client';

import { useEffect, useRef, useState } from 'react';

export function useProjectorImages(urls: string[]) {
  const cache = useRef(new Map<string, string>());
  const [ready, setReady] = useState<Record<string, string>>({});
  const key = JSON.stringify(Array.from(new Set(urls)).sort());

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const sources: string[] = JSON.parse(key);
    const wanted = new Set(sources);
    for (const [url, blob] of cache.current) {
      if (wanted.has(url)) continue;
      URL.revokeObjectURL(blob);
      cache.current.delete(url);
    }
    setReady(Object.fromEntries(cache.current));

    async function loadImages() {
      const missing = sources.filter(url => !cache.current.has(url));
      // Limit parallel requests when a slide sequence contains many photographs.
      for (let offset = 0; offset < missing.length && !signal.aborted; offset += 4) {
        await Promise.all(missing.slice(offset, offset + 4).map(async url => {
          try {
            const response = await fetch(url, { signal });
            if (!response.ok) return;
            const media = await response.blob();
            if (signal.aborted || !media.type.startsWith('image/') || cache.current.has(url)) return;
            cache.current.set(url, URL.createObjectURL(media));
          } catch {
            // If this asset is unreachable, keep the original URL as a fallback.
          }
        }));
        if (!signal.aborted) setReady(Object.fromEntries(cache.current));
      }
    }
    void loadImages();
    const retry = () => void loadImages();
    window.addEventListener('online', retry);
    return () => {
      controller.abort();
      window.removeEventListener('online', retry);
    };
  }, [key]);

  useEffect(() => () => {
    for (const url of cache.current.values()) URL.revokeObjectURL(url);
    cache.current.clear();
  }, []);

  return ready;
}
