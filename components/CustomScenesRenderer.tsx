'use client';

import React, { useEffect, useState } from 'react';
import {
  computeCountdownRemaining,
  type CustomCountdownConfig,
  type CustomStageConfig,
} from '@/lib/studio-custom-scenes';
import styles from './custom-scenes.module.css';

export function CustomCountdownStage({ config }: { config: CustomCountdownConfig }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (config.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [config.status, config.startedAt, config.durationSeconds]);

  const { remaining, finished } = computeCountdownRemaining(config, nowMs);
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const minsStr = String(mins).padStart(2, '0');
  const secsStr = String(secs).padStart(2, '0');
  const formatted = `${minsStr}:${secsStr}`;
  const total = Math.max(1, config.durationSeconds);
  const progress = Math.max(0, Math.min(1, remaining / total));
  const radius = 128;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const isUrgent = !finished && config.status === 'running' && remaining <= 10;
  const activeAccent = isUrgent ? '#f43f5e' : config.accentColor;

  return (
    <div
      className={styles.stageRoot}
      style={{
        background: `radial-gradient(circle at 50% 35%, ${config.accentColor}26 0%, ${config.bgColor} 74%)`,
        color: config.textColor,
      }}
    >
      <div className={styles.particles}>
        <div className={styles.orbOne} style={{ background: config.accentColor }} />
        <div className={styles.orbTwo} style={{ background: config.accentColor }} />
      </div>

      <div className={`${styles.countdownCard} ${styles.anim_fade_zoom}`}>
        {config.badge && (
          <span
            className={styles.badge}
            style={{ color: config.accentColor, backgroundColor: `${config.accentColor}1a` }}
          >
            {config.badge}
          </span>
        )}

        <h2 className={styles.title} style={{ color: config.textColor }}>
          {finished ? config.finishedTitle : config.title}
        </h2>

        {finished ? (
          <div className={styles.finishedBanner} style={{ color: config.accentColor }}>
            <p className={styles.subtitle} style={{ color: config.textColor, margin: 0 }}>
              {config.finishedSubtitle}
            </p>
          </div>
        ) : (
          <>
            {config.style === 'minimal' ? (
              <div className={`${styles.digits} ${isUrgent ? styles.urgentPulse : ''}`} style={{ color: activeAccent }}>
                {formatted}
              </div>
            ) : config.style === 'flip_cards' ? (
              <div className={`${styles.flipRow} ${isUrgent ? styles.urgentPulse : ''}`}>
                <div className={styles.flipCard} style={{ color: activeAccent }}>
                  <span className={styles.digits} style={{ color: config.textColor }}>{minsStr}</span>
                  <span className={styles.flipLabel} style={{ color: activeAccent }}>Minutos</span>
                </div>
                <span className={styles.flipColon} style={{ color: activeAccent }}>:</span>
                <div className={styles.flipCard} style={{ color: activeAccent }}>
                  <span className={styles.digits} style={{ color: config.textColor }}>{secsStr}</span>
                  <span className={styles.flipLabel} style={{ color: activeAccent }}>Segundos</span>
                </div>
              </div>
            ) : config.style === 'neon_bar' ? (
              <div className={styles.neonBarWrap}>
                <div className={`${styles.digits} ${isUrgent ? styles.urgentPulse : ''}`} style={{ color: config.textColor }}>
                  {formatted}
                </div>
                <div className={styles.neonTrack}>
                  <div
                    className={styles.neonFill}
                    style={{
                      width: `${Math.round(progress * 100)}%`,
                      background: `linear-gradient(90deg, ${activeAccent}99 0%, ${activeAccent} 100%)`,
                      boxShadow: `0 0 18px ${activeAccent}`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className={`${styles.ringWrap} ${config.style === 'pulse' ? styles.anim_glow_pulse : ''}`}>
                <svg className={styles.ringSvg} viewBox="0 0 280 280" aria-hidden="true">
                  <circle
                    cx="140"
                    cy="140"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="140"
                    cy="140"
                    r={radius}
                    fill="none"
                    stroke={activeAccent}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    style={{ transition: 'stroke-dashoffset 0.3s linear' }}
                  />
                </svg>
                <div
                  className={`${styles.digits} ${isUrgent ? styles.urgentPulse : ''}`}
                  style={{ color: isUrgent ? '#fda4af' : config.textColor }}
                >
                  {formatted}
                </div>
              </div>
            )}

            {config.subtitle && (
              <p className={styles.subtitle} style={{ color: config.textColor }}>
                {config.subtitle}
              </p>
            )}
            {config.status === 'paused' && (
              <span
                className={styles.badge}
                style={{ color: config.accentColor, backgroundColor: `${config.accentColor}1a` }}
              >
                PAUSADO
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function CustomStageCanvas({ config }: { config: CustomStageConfig }) {
  const animClass =
    config.animation === 'slide_up'
      ? styles.anim_slide_up
      : config.animation === 'glow_pulse'
      ? styles.anim_glow_pulse
      : config.animation === 'float_gentle'
      ? styles.anim_float_gentle
      : styles.anim_fade_zoom;

  const cardClass =
    config.cardStyle === 'luxury_frame'
      ? styles.card_luxury_frame
      : config.cardStyle === 'glass_card'
      ? styles.card_glass_card
      : config.cardStyle === 'spotlight_stage'
      ? styles.card_spotlight_stage
      : styles.card_clean;

  const isSplit = Boolean(config.imageUrl) && (config.layout === 'split_left' || config.layout === 'split_right');
  const isBackdrop = Boolean(config.imageUrl) && config.layout === 'backdrop_cinema';

  return (
    <div
      className={styles.stageRoot}
      style={{
        background: `linear-gradient(135deg, ${config.bgColor} 0%, ${config.bgSecondaryColor} 100%)`,
        color: config.textColor,
      }}
    >
      {config.showParticles && (
        <div className={styles.particles}>
          <div className={styles.orbOne} style={{ background: config.accentColor }} />
          <div className={styles.orbTwo} style={{ background: config.accentColor }} />
        </div>
      )}

      {isBackdrop && config.imageUrl && (
        <>
          <img
            src={config.imageUrl}
            alt={config.title}
            className={`${styles.backdropImage} ${config.animation === 'ken_burns' ? styles.kenBurnsImg : ''}`}
          />
          <div className={styles.backdropScrim} />
        </>
      )}

      <div
        className={`${styles.contentWrap} ${cardClass} ${animClass} ${
          isSplit
            ? `${styles.splitLayout} ${config.layout === 'split_right' ? styles.splitRight : styles.splitLeft}`
            : styles.centerLayout
        }`}
        style={config.cardStyle === 'luxury_frame' ? { borderColor: `${config.accentColor}99` } : undefined}
      >
        {isSplit && config.imageUrl && (
          <div className={styles.mediaFrame} style={{ borderColor: `${config.accentColor}77` }}>
            <img
              src={config.imageUrl}
              alt={config.title}
              className={`${styles.mediaImg} ${config.animation === 'ken_burns' ? styles.kenBurnsImg : ''}`}
            />
          </div>
        )}

        <div className={styles.textBlock}>
          {config.badge && (
            <span
              className={styles.badge}
              style={{ color: config.accentColor, backgroundColor: `${config.accentColor}1a` }}
            >
              {config.badge}
            </span>
          )}

          <h2 className={styles.title} style={{ color: config.textColor }}>
            {config.title}
          </h2>

          {!isSplit && !isBackdrop && config.imageUrl && (
            <div
              className={`${styles.mediaFrame} ${styles.centerMediaFrame}`}
              style={{ borderColor: `${config.accentColor}77`, margin: '4px auto' }}
            >
              <img
                src={config.imageUrl}
                alt={config.title}
                className={`${styles.mediaImg} ${config.animation === 'ken_burns' ? styles.kenBurnsImg : ''}`}
              />
            </div>
          )}

          {config.subtitle && (
            <p className={styles.subtitle} style={{ color: config.textColor }}>
              {config.subtitle}
            </p>
          )}

          {config.footer && (
            <div className={styles.footer} style={{ color: config.accentColor }}>
              {config.footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
