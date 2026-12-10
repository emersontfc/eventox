'use client';

import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import { liveSlideIndex, slidePhotoUrl, slideTransitions, type LiveSlides, type StudioSlide } from '@/lib/studio-slides';
import styles from './cinema-slide.module.css';
import motion from './cinema-transitions.module.css';

export function CinemaSlide({ slug, slide, still = false, images }: { slug: string; slide: StudioSlide; still?: boolean; images?: Record<string, string> }) {
  const hasCopy = !!(slide.title || slide.caption);
  return (
    <article className={still ? styles.slide : `${styles.slide} ${motion.enter}`}
      style={{ '--enter-duration': `${slideTransitions[slide.transition].ms}ms` } as CSSProperties}
      data-layout={slide.layout} data-palette={slide.palette} data-frame={slide.frame ?? 'classic'}
      data-transition={slide.transition} data-fit={slide.fit} data-compact={slide.title.length > 42 || slide.caption.length > 105}
      data-has-copy={hasCopy} data-has-photos={!!slide.photos.length}>
      <div className={styles.compose}>
        {!!slide.photos.length && (
          <div className={styles.frames} data-count={slide.photos.length}>
            {slide.photos.map((id, index) => (
              <figure key={id} className={styles.frame}>
                <img src={images?.[slidePhotoUrl(slug, id)] ?? slidePhotoUrl(slug, id)} alt={`Fotografia ${index + 1}`} draggable={false} />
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

export function CinemaPlayback({ slug, show, timestamp, images }: { slug: string; show: LiveSlides; timestamp: number; images?: Record<string, string> }) {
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
  const duration = slideTransitions[slide.transition].ms;
  const [visible, setVisible] = useState({ key, slide });
  const [outgoing, setOutgoing] = useState<StudioSlide | null>(null);

  useLayoutEffect(() => {
    if (key === visible.key) return;
    setOutgoing(visible.slide);
    setVisible({ key, slide });
  }, [key, slide, visible]);

  useEffect(() => {
    if (!outgoing) return;
    const timer = window.setTimeout(() => setOutgoing(null), duration);
    return () => window.clearTimeout(timer);
  }, [key, outgoing, duration]);

  return (
    <div className={styles.canvas}>
      {outgoing && (
        <div key={`out:${key}`} className={styles.outgoing} aria-hidden="true">
          <CinemaSlide slug={slug} slide={outgoing} images={images} still />
        </div>
      )}
      <CinemaSlide key={key} slug={slug} slide={slide} images={images} />
      {show.slides[index + 1]?.photos.map(id => (
        <link key={id} rel="preload" as="image" href={images?.[slidePhotoUrl(slug, id)] ?? slidePhotoUrl(slug, id)} />
      ))}
    </div>
  );
}
