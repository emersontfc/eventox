'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { liveSlideIndex, slidePhotoUrl, type LiveSlides, type StudioSlide } from '@/lib/studio-slides';
import styles from './cinema-slide.module.css';

export function CinemaSlide({ slug, slide }: { slug: string; slide: StudioSlide }) {
  const hasCopy = !!(slide.title || slide.caption);
  return (
    <article className={styles.slide} data-layout={slide.layout} data-palette={slide.palette}
      data-transition={slide.transition} data-fit={slide.fit} data-compact={slide.title.length > 42 || slide.caption.length > 105} data-has-copy={hasCopy} data-has-photos={!!slide.photos.length}>
      <div className={styles.compose}>
        {!!slide.photos.length && (
          <div className={styles.frames} data-count={slide.photos.length}>
            {slide.photos.map((id, index) => (
              <figure key={id} className={styles.frame}>
                <img src={slidePhotoUrl(slug, id)} alt={`Fotografia ${index + 1}`} draggable={false} />
              </figure>
            ))}
          </div>
        )}
        {hasCopy && (
          <div className={styles.copy}>
            {slide.title && <h2>{slide.title}</h2>}
            {slide.caption && <p>{slide.caption}</p>}
          </div>
        )}
      </div>
    </article>
  );
}

export function CinemaPlayback({ slug, show, timestamp }: { slug: string; show: LiveSlides; timestamp: number }) {
  const [clock, setClock] = useState(timestamp);
  useEffect(() => {
    const origin = performance.now();
    const tick = () => setClock(timestamp + (performance.now() - origin));
    tick();
    if (!show.auto) return;
    const timer = window.setInterval(tick, 180);
    return () => window.clearInterval(timer);
  }, [show.auto, timestamp]);
  const index = liveSlideIndex(show, Math.max(timestamp, clock));
  const key = `${show.startedAt}:${index}`;
  const slide = show.slides[index];
  const [visible, setVisible] = useState({ key, slide });
  const [outgoing, setOutgoing] = useState<StudioSlide | null>(null);

  useLayoutEffect(() => {
    if (key === visible.key) return;
    setOutgoing(visible.slide);
    setVisible({ key, slide });
  }, [key, slide, visible]);

  useEffect(() => {
    if (!outgoing) return;
    const timer = window.setTimeout(() => setOutgoing(null), 800);
    return () => window.clearTimeout(timer);
  }, [key, outgoing]);

  return (
    <div className={styles.canvas}>
      <CinemaSlide key={key} slug={slug} slide={slide} />
      {outgoing && (
        <div key={`out:${key}`} className={styles.outgoing} aria-hidden="true">
          <CinemaSlide slug={slug} slide={outgoing} />
        </div>
      )}
      {show.slides[index + 1]?.photos.map(id => (
        <link key={id} rel="preload" as="image" href={slidePhotoUrl(slug, id)} />
      ))}
    </div>
  );
}
