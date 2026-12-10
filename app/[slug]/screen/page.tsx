'use client';
import { useProjectorWakeLock } from '@/hooks/use-projector-wake-lock';
import { useProjectorImages } from '@/hooks/use-projector-images';
import { useProjectorRundown } from '@/hooks/use-projector-rundown';
import { parseProjectorRehearsal, projectorClockNow, rehearsalSpeed, scheduleMinute, type ProjectorRehearsal, type ProjectorRundown } from '@/lib/projector-rundown';
import { invitationStart, INVITE_TIME_ZONE } from '@/lib/guest-invitation';
import { useLocalProjectorVideo } from '@/hooks/use-local-projector-video';
import type { ProgramItem } from '../../../lib/event-program';
import type { ActiveProjection } from '@/lib/projection';
import type { PublicLiveProgram } from '@/lib/live-program';
import { pollOptionLetter, tableVotePath, type LivePoll } from '@/lib/live-voting';
import { projectorFrame, PROJECTOR_HEARTBEAT_MS } from '@/lib/projector-status';
import ProjectionPreview from '@/components/ProjectionPreview';
import { CinemaPlayback } from '@/components/CinemaSlide';
import { slidePhotoUrl, type LiveSlides } from '@/lib/studio-slides';
import CameraLiveViewer from '@/components/CameraLiveViewer';
import { liveCameraScene } from '@/lib/live-camera';
import { tableSpotlightScene, type TableSpotlight } from '@/lib/table-spotlight';
import TableSpotlightStage from '@/components/TableSpotlightStage';
import GalaStageScene from '@/components/GalaStageScene';
import { getGalaScene, type GalaScene } from '@/lib/gala-scenes';
import { CustomCountdownStage, CustomStageCanvas } from '@/components/CustomScenesRenderer';
import {
  customCountdownScene,
  customStageScene,
  type CustomCountdownConfig,
  type CustomStageConfig,
} from '@/lib/studio-custom-scenes';
import { wordCloudJoinPath } from '@/lib/word-cloud';
import sceneStyles from '@/components/screen-scene.module.css';

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  Sparkles, Maximize2, Minimize2, Calendar, MapPin, Clock,
  Award, Users, QrCode as QrCodeIcon, AlertTriangle,
  ChevronLeft, ChevronRight, RefreshCw, Volume2, VolumeX,
  Trophy, Flame, CheckCircle, BarChart3, Cloud, MessageSquare
} from 'lucide-react';
import QRCode from 'qrcode';

const WORDS_PER_PAGE = 6;
const rehearsalClock = new Intl.DateTimeFormat('pt-PT', {
  timeZone: INVITE_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function countdownUntil(target: number, now: number) {
  const remaining = Math.max(0, Math.ceil((target - now) / 1000));
  return {
    days: Math.floor(remaining / 86_400),
    hours: Math.floor(remaining / 3600) % 24,
    minutes: Math.floor(remaining / 60) % 60,
    seconds: remaining % 60,
    isPast: remaining === 0,
  };
}

interface ScreenData {
  rundown?: ProjectorRundown | null;
  tableSpotlight?: TableSpotlight | null;
  liveSlides?: LiveSlides | null;
  customCountdown?: CustomCountdownConfig | null;
  customStage?: CustomStageConfig | null;
  projection?: ActiveProjection | null;
  liveProgram?: PublicLiveProgram | null;
  livePoll?: LivePoll | null;
  event: {
    id: number;
    slug: string;
    title: string;
    hostName: string;
    eventDate: string;
    venue: string;
    description: string;
    photoAlbumUrl?: string | null;
  };
  settings: {
    activeSceneId: string;
    autoRotate: boolean;
    rotateInterval: number;
    theme: string;
    backgroundStyle: string;
    holdScene: boolean;
    emergencyMode: boolean;
    emergencyMessage?: string | null;
    customLogoUrl?: string | null;
    customHeadline?: string | null;
    fontFamily: string;
    stageStatus?: string;
    version?: number;
    sceneStartedAt?: string | null;
    sceneDurationSeconds?: number;
    isPaused?: boolean;
    activeGameSessionId?: number | null;
    broadcastTicker?: string | null;
    broadcastTickerSender?: string | null;
    broadcastTickerAt?: string | null;
  };
  scenes: Array<{
    id: number;
    sceneType: string;
    title: string;
    subtitle?: string | null;
    content: Record<string, any>;
    duration: number;
    position: number;
    isActive: boolean;
  }>;
  activeMessage?: {
    id: number;
    category: string;
    text: string;
    status: string;
    createdAt: string;
    displayedAt?: string | null;
  } | null;
  program?: ProgramItem[];
  photos: Array<{
    id: number;
    key: string;
    mime: string;
    uploader?: string | null;
  }>;
  quotes: Array<{
    id: number;
    quote: string;
    author?: string | null;
    category: string;
  }>;
  recentArrivals: Array<{
    id: number;
    name: string;
    seat?: number;
    tableId?: number;
    tableName?: string | null;
  }>;
  activeGameSession?: {
    id: number;
    pin: string;
    status: string;
    currentQuestionIndex: number;
    questionStartedAt?: string;
    participantCount: number;
    currentQuestion?: {
      id: number;
      orderIndex: number;
      totalQuestions: number;
      currentIndex: number;
      questionType: string;
      title: string;
      mediaUrl?: string | null;
      options: string[];
      correctAnswer?: string;
      timeLimit: number;
      points: number;
      explanation?: string;
    } | null;
    topPlayers?: Array<{ id: number; nickname: string; score: number; avatar?: string; tableNumber?: string }>;
    tableRankings?: Array<{ table: string; score: number }>;
  } | null;
  interactions?: {
    wordCloud?: Array<{ word: string; count: number }>;
    polls?: Array<{ option: string; votes: number }>;
    qa?: Array<{ id: number; question: string; sender: string; votes: number }>;
  };
  timestamp: number;
}

export default function EventScreenPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState<string>('');
  const [serverScreen, setScreenData] = useState<ScreenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const screenRequest = useRef<AbortController | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [tableVoteQr, setTableVoteQr] = useState('');
  const [wordCloudQr, setWordCloudQr] = useState('');
  const [qrJoinDataUrl, setQrJoinDataUrl] = useState<string>('');
  const [liveQuoteIndex, setLiveQuoteIndex] = useState(0);
  const [contentPage, setContentPage] = useState(0);
  const [previewMode, setPreviewMode] = useState(false);
  const [previewScene, setPreviewScene] = useState<string | null>(null);
  const [localVideoSession, setLocalVideoSession] = useState('');
  const [projectorToken, setProjectorToken] = useState('');
  const [rehearsalFragment, setRehearsalFragment] = useState('');
  const rehearsal = useMemo<ProjectorRehearsal | null>(() => {
    const parsed = parseProjectorRehearsal(rehearsalFragment);
    if (parsed) return parsed;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rehearsalFragment)) return null;
    return { offsetMs: scheduleMinute(rehearsalFragment) * 60_000, startedAt: projectorClockNow(), rate: rehearsalSpeed };
  }, [rehearsalFragment]);
  const [offline, setOffline] = useState(false);
  const [welcomeOverlayGuest, setWelcomeOverlayGuest] = useState<ScreenData['recentArrivals'][number] | null>(null);
  const knownArrivalIdsRef = useRef<Set<number> | null>(null);
  const welcomeTimerRef = useRef<number | null>(null);
  const plan = serverScreen?.rundown;
  const automatic = Boolean(serverScreen?.settings.autoRotate && !serverScreen.settings.holdScene && !serverScreen.settings.isPaused);
  const local = useProjectorRundown({
    plan, serverTime: serverScreen?.timestamp, offline: offline && !previewMode, automatic,
    rehearsal, emergency: Boolean(serverScreen?.settings.emergencyMode),
  });
  useProjectorWakeLock(Boolean(plan && !previewMode && (automatic || rehearsal)));
  const playback = local?.playback;
  const visual = playback?.visual;
  const screenData = serverScreen && local && (playback || rehearsal) ? {
    ...serverScreen,
    timestamp: rehearsal ? local.now : serverScreen.timestamp,
    settings: {
      ...serverScreen.settings,
      activeSceneId: visual?.scene ?? (rehearsal ? 'welcome' : serverScreen.settings.activeSceneId),
      sceneStartedAt: playback?.visualStartedAt != null
        ? new Date(playback.visualStartedAt).toISOString() : serverScreen.settings.sceneStartedAt,
    },
    projection: visual || rehearsal ? null : serverScreen.projection,
    customCountdown: visual ? visual.countdown ?? null : serverScreen.customCountdown,
    customStage: visual ? visual.stage ?? null : serverScreen.customStage,
    liveSlides: visual ? (visual.slides ? {
      slides: visual.slides.items, auto: visual.slides.auto, index: 0,
      startedAt: playback?.visualStartedAt ?? local.now, returnScene: 'welcome',
    } : null) : serverScreen.liveSlides,
    livePoll: visual || rehearsal ? null : serverScreen.livePoll,
    program: plan?.slots.map(slot => slot.item) ?? serverScreen.program,
    liveProgram: playback ? {
      status: 'live' as const, current: playback.slot.item, next: playback.next,
      startedAt: new Date(playback.startedAt).toISOString(),
    } : null,
  } : serverScreen;
  const imageSources = plan?.slots.flatMap(({ visual }) => [
    ...(visual?.stage?.imageUrl ? [visual.stage.imageUrl] : []),
    ...(visual?.slides?.items.flatMap(slide => slide.photos.map(id => slidePhotoUrl(slug, id))) ?? []),
  ]) ?? [];
  if (plan?.slots.some(({ visual }) => visual?.scene === 'gallery_mural')) {
    imageSources.push(...(serverScreen?.photos ?? []).filter(photo => photo.mime.startsWith('image/'))
      .map(photo => `/api/gallery/media/${photo.id}`));
  }
  const cachedImages = useProjectorImages(imageSources);
  const activeScene = previewScene ?? screenData?.settings.activeSceneId;

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get('preview') === '1') {
      setPreviewMode(true);
      setPreviewScene(query.get('scene') || null);
      return;
    }

    const readProjectorLink = () => {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      setProjectorToken(fragment.get('projector') ?? '');
      setRehearsalFragment(fragment.get('ensaio') ?? '');
      const local = fragment.get('video-local') ?? '';
      setLocalVideoSession(/^[0-9a-f-]{36}$/i.test(local) ? local : '');
    };
    readProjectorLink();
    window.addEventListener('hashchange', readProjectorLink);
    return () => window.removeEventListener('hashchange', readProjectorLink);
  }, []);

  useEffect(() => {
    setContentPage(0);
    if (activeScene !== 'schedule' && activeScene !== 'gallery_mural' && activeScene !== 'wordcloud') return;
    if (screenData?.settings.isPaused || screenData?.settings.holdScene) return;
    const timer = window.setInterval(() => setContentPage(page => page + 1), activeScene === 'wordcloud' ? 8500 : 6500);
    return () => window.clearInterval(timer);
  }, [activeScene, screenData?.settings.isPaused, screenData?.settings.holdScene]);

  // Question countdown state
  const [questionSecondsRemaining, setQuestionSecondsRemaining] = useState<number>(20);

  // General countdown timer state
  const [liveTimeLeft, setTimeLeft] = useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    isPast: boolean;
  }>({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: false });

  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const previousCue = useRef<string | null>(null);
  const previousSpotlight = useRef<string | null>(null);

  // Unwrap params
  useEffect(() => {
    params.then((p) => setSlug(p.slug.toLowerCase().trim()));
  }, [params]);

  // Synthesized Web Audio Sound Generator (No external MP3 files needed)
  const playChime = useCallback((type: 'tick' | 'spotlight' | GalaScene['sound']) => {
    const ctx = audioContextRef.current;
    if (ctx?.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'tick') {
        osc.frequency.setValueAtTime(600, now);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
      } else if (type === 'reveal') {
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.1);
        osc.frequency.setValueAtTime(659.25, now + 0.2);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === 'fanfare') {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.15);
        osc.frequency.setValueAtTime(783.99, now + 0.3);
        osc.frequency.setValueAtTime(1046.50, now + 0.45);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
        osc.start(now);
        osc.stop(now + 0.8);
      } else {
        const notes = {
          spotlight: [392, 587.33, 783.99, 987.77],
          service: [659.25, 523.25],
          photo: [784, 1046.5, 1318.5],
          gifts: [659.25, 783.99, 987.77],
          outdoors: [523.25, 622.25, 783.99, 1046.5],
          return: [587.33, 493.88, 392],
        }[type];
        notes.forEach((note, index) => osc.frequency.setValueAtTime(note, now + index * 0.12));
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.start(now);
        osc.stop(now + 0.48);
      }
    } catch {
      // Audio not permitted yet
    }
  }, []);

  async function toggleAudio() {
    if (audioEnabled) {
      setAudioEnabled(false);
      return;
    }
    try {
      audioContextRef.current ??= new (window.AudioContext || (window as any).webkitAudioContext)();
      await audioContextRef.current.resume();
      setAudioEnabled(true);
      playChime('tick');
    } catch {
      setAudioEnabled(false);
    }
  }

  const cutAt = screenData?.settings.sceneStartedAt;
  const liveScene = screenData?.settings.activeSceneId;
  const projectionVisible = !!screenData?.projection;
  const emergency = !!screenData?.settings.emergencyMode;
  const localVideo = useLocalProjectorVideo(slug, screenData ? localVideoSession : '', emergency);
  const projectedClip = localVideo.clip;
  const localOnAir = localVideo.playing && !emergency;
  const spotlightId = screenData?.tableSpotlight?.id;
  useEffect(() => {
    if (!liveScene || !cutAt || previewMode) return;
    const cue = `${liveScene}:${cutAt}`;
    const previous = previousCue.current;
    if (previous && projectionVisible && !emergency) return;
    previousCue.current = cue;
    if (liveScene === tableSpotlightScene) {
      if (!spotlightId || previousSpotlight.current === spotlightId) return;
      previousSpotlight.current = spotlightId;
      if (previous && audioEnabled && !emergency && !localOnAir) playChime('spotlight');
      return;
    }
    if (!previous || previous === cue || !audioEnabled || emergency || localOnAir) return;
    const scene = getGalaScene(liveScene);
    if (scene) playChime(scene.sound);
  }, [audioEnabled, cutAt, emergency, liveScene, localOnAir, playChime, previewMode, projectionVisible, spotlightId]);

  useEffect(() => {
    if (!slug || activeScene !== 'wordcloud') return;
    let current = true;
    QRCode.toDataURL(new URL(wordCloudJoinPath(slug), window.location.origin).href, { width: 500, margin: 4 })
      .then(url => { if (current) setWordCloudQr(url); }).catch(() => {});
    return () => { current = false; setWordCloudQr(''); };
  }, [activeScene, slug]);

  const showTableVoting = activeScene === 'poll' && screenData?.livePoll?.status === 'open' &&
    screenData.livePoll.mode === 'tables';

  useEffect(() => {
    if (!slug || !showTableVoting) return;
    let current = true;
    QRCode.toDataURL(new URL(tableVotePath(slug), window.location.origin).href, { width: 500, margin: 4 })
      .then(url => { if (current) setTableVoteQr(url); }).catch(() => {});
    return () => { current = false; setTableVoteQr(''); };
  }, [slug, showTableVoting]);

  const fetchScreenData = useCallback(async (currentSlug: string, stagedScene: string | null = null) => {
    if (!currentSlug) return;
    screenRequest.current?.abort();
    const controller = new AbortController();
    screenRequest.current = controller;
    try {
      const query = stagedScene ? new URLSearchParams({ preview: '1', scene: stagedScene }) : new URLSearchParams({ rundown: '1' });
      if (rehearsal) query.set('rehearsal', '1');
      const res = await fetch(`/api/screen/${encodeURIComponent(currentSlug)}?${query}`, {
        cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]),
        headers: projectorToken ? { Authorization: `Bearer ${projectorToken}` } : undefined,
      });
      if (!res.ok) throw new Error('Falha ao carregar ecrã');
      const data: ScreenData = await res.json();
      if (controller.signal.aborted) return;

      // Detect newly approved gate arrivals in real time (skip initial page load)
      const arrivals = data.recentArrivals || [];
      if (knownArrivalIdsRef.current === null) {
        knownArrivalIdsRef.current = new Set(arrivals.map((g) => g.id));
      } else {
        const newlyArrived = arrivals.find((g) => !knownArrivalIdsRef.current!.has(g.id));
        for (const g of arrivals) knownArrivalIdsRef.current.add(g.id);
        if (newlyArrived) {
          setWelcomeOverlayGuest(newlyArrived);
          if (welcomeTimerRef.current) window.clearTimeout(welcomeTimerRef.current);
          welcomeTimerRef.current = window.setTimeout(() => {
            setWelcomeOverlayGuest(null);
            welcomeTimerRef.current = null;
          }, 6000);
        }
      }

      setScreenData(data);
      setOffline(false);
      setError(null);
    } catch {
      if (controller.signal.aborted) return;
      setOffline(true);
      setError('A carregar transmissão do evento…');
    } finally {
      if (screenRequest.current === controller) {
        screenRequest.current = null;
        setLoading(false);
      }
    }
  }, [projectorToken, rehearsal]);

  useEffect(() => {
    if (!slug) return;
    const refresh = () => void fetchScreenData(slug, previewScene);

    let eventSource: EventSource | null = null;
    let pollInterval: number | undefined;
    const startPolling = () => {
      if (pollInterval !== undefined) return;
      refresh();
      pollInterval = window.setInterval(refresh, 4500);
    };
    const stopPolling = () => {
      if (pollInterval !== undefined) window.clearInterval(pollInterval);
      pollInterval = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    const onOffline = () => setOffline(true);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) onOffline();

    if (previewScene || rehearsal) {
      startPolling();
      window.addEventListener('online', refresh);
      return () => {
        stopPolling();
        window.removeEventListener('online', refresh);
        window.removeEventListener('offline', onOffline);
        screenRequest.current?.abort();
      };
    }

    if (localVideoSession || projectorToken) startPolling();
    else refresh();
    try {
      eventSource = new EventSource(`/api/screen/${encodeURIComponent(slug)}/stream`);
      eventSource.onopen = () => {
        if (!localVideoSession && !projectorToken) stopPolling();
        refresh();
      };
      eventSource.addEventListener('update', refresh);
      eventSource.onerror = startPolling;
    } catch {
      startPolling();
    }

    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      eventSource?.close();
      stopPolling();
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      screenRequest.current?.abort();
      screenRequest.current = null;
    };
  }, [slug, fetchScreenData, previewScene, localVideoSession, projectorToken, rehearsal]);

  const projectionExpiry = screenData?.projection?.expiresAt ?? 0;
  const projectionId = screenData?.projection?.id;
  const projectionServerTime = screenData?.timestamp ?? 0;
  useEffect(() => {
    if (!projectionExpiry) return;
    const timeout = window.setTimeout(() => {
      setScreenData(previous => previous?.projection?.id === projectionId &&
        previous?.projection?.expiresAt === projectionExpiry ? { ...previous, projection: null } : previous);
    }, Math.max(0, projectionExpiry - projectionServerTime));
    return () => window.clearTimeout(timeout);
  }, [projectionExpiry, projectionId, projectionServerTime]);

  const renderedFrame = screenData && projectorToken && !rehearsal
    ? JSON.stringify(localOnAir && localVideo.clip
      ? { sceneId: 'local_video', sceneStartedAt: localVideo.clip.startedAt, projectionId: null, emergency: false }
      : projectorFrame(screenData.settings, screenData.projection))
    : null;

  useEffect(() => {
    if (!slug || !projectorToken || !renderedFrame) return;

    const controller = new AbortController();
    let paint = 0;
    let sending = false;
    const send = async () => {
      if (sending || document.hidden || controller.signal.aborted) return;
      sending = true;
      try {
        await fetch(`/api/screen/${encodeURIComponent(slug)}/projector`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${projectorToken}`, 'Content-Type': 'application/json' },
          body: renderedFrame,
          signal: controller.signal,
        });
      } catch {
        // Retry with the next report when the connection returns.
      } finally {
        sending = false;
      }
    };
    const reportAfterPaint = () => {
      window.cancelAnimationFrame(paint);
      paint = window.requestAnimationFrame(() => {
        paint = window.requestAnimationFrame(() => void send());
      });
    };

    reportAfterPaint();
    const timer = window.setInterval(reportAfterPaint, PROJECTOR_HEARTBEAT_MS);
    document.addEventListener('visibilitychange', reportAfterPaint);
    window.addEventListener('online', reportAfterPaint);
    return () => {
      controller.abort();
      window.cancelAnimationFrame(paint);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', reportAfterPaint);
      window.removeEventListener('online', reportAfterPaint);
    };
  }, [slug, projectorToken, renderedFrame]);

  const quizPin = screenData?.activeGameSession?.pin;
  useEffect(() => {
    let current = true;
    if (slug && quizPin) {
      const targetUrl = `${window.location.origin}/${encodeURIComponent(slug)}/join?pin=${encodeURIComponent(quizPin)}`;
      QRCode.toDataURL(targetUrl, {
        width: 600,
        margin: 2,
        color: {
          dark: '#050508',
          light: '#ffffff',
        },
      }).then(url => { if (current) setQrJoinDataUrl(url); }).catch(() => {});
    } else {
      setQrJoinDataUrl('');
    }
    return () => { current = false; };
  }, [slug, quizPin]);

  const eventDate = screenData?.event.eventDate;
  const eventStart = eventDate ? invitationStart(eventDate).getTime() : NaN;
  const timeLeft = rehearsal && local && Number.isFinite(eventStart)
    ? countdownUntil(eventStart, local.now) : liveTimeLeft;
  useEffect(() => {
    if (!Number.isFinite(eventStart) || rehearsal) return;
    const tick = () => setTimeLeft(countdownUntil(eventStart, Date.now()));
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [eventStart, rehearsal]);

  // Auto-rotate quotes
  useEffect(() => {
    if (!screenData?.quotes?.length) return;
    const quoteInterval = setInterval(() => {
      setLiveQuoteIndex((prev) => (prev + 1) % screenData.quotes.length);
    }, 12000);
    return () => clearInterval(quoteInterval);
  }, [screenData?.quotes]);

  // Server-Authoritative Question Timer
  useEffect(() => {
    const session = screenData?.activeGameSession;
    if (!session || session.status !== 'question_active' || !session.questionStartedAt) {
      return;
    }

    const timeLimit = session.currentQuestion?.timeLimit || 20;
    const startedAt = new Date(session.questionStartedAt).getTime();

    const updateTimer = () => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const remaining = Math.max(0, timeLimit - elapsed);
      setQuestionSecondsRemaining(remaining);
      if (remaining <= 3 && remaining > 0) {
        if (audioEnabled && !localOnAir) playChime('tick');
      }
    };

    updateTimer();
    const timerInterval = setInterval(updateTimer, 500);
    return () => clearInterval(timerInterval);
  }, [screenData?.activeGameSession, audioEnabled, localOnAir, playChime]);

  // Fullscreen toggle
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (containerRef.current?.requestFullscreen) {
          await containerRef.current.requestFullscreen();
          setIsFullscreen(true);
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
          setIsFullscreen(false);
        }
      }
    } catch {}
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Keyboard navigation
  useEffect(() => {
    if (previewMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewMode]);

  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 4000);
  };

  if (loading && !screenData) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-amber-100 font-sans">
        <div className="flex flex-col items-center gap-4">
          <RefreshCw className="h-12 w-12 animate-spin text-amber-400" />
          <h2 className="text-xl font-light tracking-widest uppercase">A sintonizar Estúdio Live 16:9...</h2>
        </div>
      </div>
    );
  }

  if (error && !screenData) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-rose-300 font-sans p-6">
        <div className="rounded-2xl border border-rose-900/50 bg-rose-950/40 p-8 text-center max-w-lg">
          <AlertTriangle className="mx-auto h-12 w-12 text-rose-400 mb-4" />
          <p className="text-lg">{error}</p>
          <button
            onClick={() => fetchScreenData(slug, previewScene)}
            className="mt-6 rounded-xl bg-amber-500 px-6 py-2.5 text-slate-950 font-bold hover:bg-amber-400 transition"
          >
            Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  const { event, settings, activeMessage, quotes = [], photos = [], program = [], recentArrivals = [], activeGameSession, interactions,
    projection, liveProgram, livePoll } = screenData!;
  const rawSceneId = activeScene || 'welcome';
  const currentSceneType = rawSceneId === 'qr_code' ? 'welcome' : rawSceneId;
  const galaScene = getGalaScene(currentSceneType);
  const currentQuote = quotes.length > 0 ? quotes[liveQuoteIndex % quotes.length] : null;
  const showTicker = settings.broadcastTicker && (!activeMessage ||
    (settings.broadcastTickerAt ?? '') >= (activeMessage.displayedAt ?? activeMessage.createdAt));
  const announcement = showTicker ? settings.broadcastTicker : activeMessage?.text;
  const programPage = (contentPage % Math.max(1, Math.ceil(program.length / 4))) * 4;
  const galleryItem = photos[contentPage % photos.length];
  const words = interactions?.wordCloud ?? [];
  const wordPages = Math.max(1, Math.ceil(words.length / WORDS_PER_PAGE));
  const wordPage = (contentPage % wordPages) * WORDS_PER_PAGE;

  // Cinematic themes
  const themeClass =
    settings.theme === 'royal_wine'
      ? 'from-[#190610] via-[#2a0c1d] to-[#12040b] text-rose-50'
      : settings.theme === 'cinematic_dark'
      ? 'from-[#02050b] via-[#080d1a] to-[#010307] text-slate-100'
      : 'from-[#08080b] via-[#141318] to-[#050507] text-amber-50'; // midnight_gold

  const accentColor =
    settings.theme === 'royal_wine' ? 'text-rose-400' : settings.theme === 'cinematic_dark' ? 'text-sky-400' : 'text-amber-400';

  const accentBorder =
    settings.theme === 'royal_wine' ? 'border-rose-400/40' : settings.theme === 'cinematic_dark' ? 'border-sky-400/40' : 'border-amber-400/40';

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className={`event-stage relative h-screen w-screen overflow-hidden bg-black flex items-center justify-center select-none font-sans ${previewMode ? 'event-stage-preview' : ''}`}
    >
      {rehearsal && (
        <div className="pointer-events-none absolute left-4 top-4 z-50 rounded-lg bg-black/85 px-3 py-2 text-sm text-amber-200">
          <strong>{local ? `Ensaio · ${rehearsalClock.format(local.now)} · ${rehearsal.rate === 1 ? 'Tempo real' : 'Acelerado'}` : 'Ensaio · roteiro indisponível'}</strong>
          {local && <p>
            {playback?.next
              ? `A seguir ${playback.next.time} · ${playback.next.title}`
              : !playback && plan?.slots[0]
                ? `Primeiro momento ${plan.slots[0].item.time} · ${plan.slots[0].item.title}`
                : 'Último momento do roteiro'}
          </p>}
        </div>
      )}
      {/* OBS Studio Clean Feed Canvas (Full bleed, adapts to all screen dimensions) */}
      <div
        className={`${sceneStyles.palette} event-stage-canvas relative w-full h-full min-h-screen flex flex-col items-center justify-center p-4 sm:p-8 md:p-12 overflow-hidden bg-gradient-to-br ${themeClass}`}
        data-scene={currentSceneType}
        data-theme={settings.theme}
      >
        {!galaScene && currentSceneType !== liveCameraScene && currentSceneType !== tableSpotlightScene && currentSceneType !== 'slides' && currentSceneType !== customCountdownScene && currentSceneType !== customStageScene && (
          <div key={`backdrop:${currentSceneType}`} className={sceneStyles.backdrop} data-scene={currentSceneType} aria-hidden="true">
            <div className={sceneStyles.motif} />
          </div>
        )}

        {galaScene && (
          <GalaStageScene key={galaScene.id} scene={galaScene} eventTitle={event.title} hostName={event.hostName} />
        )}

        {currentSceneType === customCountdownScene && screenData?.customCountdown && (
          <div className="absolute inset-0">
            <CustomCountdownStage config={screenData.customCountdown} />
          </div>
        )}

        {currentSceneType === customStageScene && screenData?.customStage && (
          <div className="absolute inset-0">
            <CustomStageCanvas key={settings.sceneStartedAt} config={{
              ...screenData.customStage,
              imageUrl: cachedImages[screenData.customStage.imageUrl] ?? screenData.customStage.imageUrl,
            }} />
          </div>
        )}

        {currentSceneType === tableSpotlightScene && (
          <TableSpotlightStage key={spotlightId} spotlight={screenData?.tableSpotlight ?? null} />
        )}

        {currentSceneType === 'slides' && screenData?.liveSlides && (
          <div className="absolute inset-0">
            <CinemaPlayback slug={slug} show={screenData.liveSlides} timestamp={local?.now ?? screenData.timestamp} images={cachedImages} />
          </div>
        )}

        {currentSceneType === liveCameraScene && !settings.emergencyMode && (
          projectorToken || previewMode
            ? <CameraLiveViewer slug={slug} token={projectorToken || undefined} />
            : <div className="absolute inset-0 grid place-items-center bg-slate-950 text-lg text-white">Câmara em direto no salão</div>
        )}

        {/* Floating Top Controls (auto-hides on idle) */}
        <div
          className={`event-stage-controls absolute top-4 right-4 z-50 flex items-center gap-3 transition-opacity duration-500 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            onClick={toggleAudio}
            aria-pressed={audioEnabled}
            className={`flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold backdrop-blur-md transition shadow-lg ${
              audioEnabled
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-white/10 bg-black/60 text-white/80 hover:bg-black/80'
            }`}
          >
            {audioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            {audioEnabled ? 'Som Ativo' : 'Ativar Efeitos Sonoros'}
          </button>

          <button
            onClick={toggleFullscreen}
            className="rounded-full border border-white/10 bg-black/60 p-2.5 text-white hover:bg-white/20 transition shadow-lg backdrop-blur-md"
            title={isFullscreen ? 'Sair de Ecrã Inteiro (F)' : 'Ecrã Inteiro (F)'}
          >
            {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>

        {projection && !previewScene && (
          <div className="projection-scene">
            <ProjectionPreview key={projection.id} item={projection} live />
          </div>
        )}

        {/* Emergency Mode Alert Banner */}
        {settings.emergencyMode && !previewScene && (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-red-950/98 p-12 text-center backdrop-blur-xl animate-pulse">
            <AlertTriangle className="h-24 w-24 text-red-400 mb-6 animate-bounce" />
            <h1 className="text-4xl md:text-7xl font-black uppercase tracking-widest text-white mb-4">
              Aviso de Emergência
            </h1>
            <p className="max-w-4xl text-2xl md:text-4xl font-semibold text-red-100 leading-relaxed">
              {settings.emergencyMessage || 'Atenção a todos os presentes: por favor aguardem instruções da organização.'}
            </p>
          </div>
        )}

        {/* Central Stage (Clean OBS Canvas with 100% space allocation) */}
        <section key={`content:${currentSceneType}`} data-scene={currentSceneType}
          className={`${sceneStyles.content} relative z-10 w-full h-full flex-1 flex items-center justify-center py-2 overflow-hidden`}>
          {/* 1. SCENE: WELCOME */}
          {currentSceneType === 'welcome' && (
            <div className="flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-700 w-full max-w-5xl mx-auto px-4">
              <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/10 px-6 py-2 text-xs sm:text-sm font-bold text-amber-300 tracking-widest uppercase shadow-lg backdrop-blur-md">
                <Sparkles size={16} /> Celebração Oficial
              </span>
              <h1 className="font-serif text-5xl sm:text-7xl md:text-8xl font-black tracking-tight text-white leading-tight drop-shadow-2xl">
                {event.title}
              </h1>
              {event.hostName && (
                <p className={`mt-5 text-xl sm:text-3xl md:text-4xl font-extrabold tracking-widest uppercase ${accentColor}`}>
                  {event.hostName}
                </p>
              )}
              <p className="mt-5 text-xl sm:text-2xl md:text-3xl font-light text-amber-100/90 tracking-wide leading-relaxed max-w-3xl">
                {event.description || 'Uma noite inesquecível de celebração, amizade e alegria.'}
              </p>
              {(event.eventDate || event.venue) && (
                <div className="mt-8 flex flex-wrap items-center justify-center gap-6 text-sm sm:text-base text-white/70">
                  {event.eventDate && (
                    <span className="inline-flex items-center gap-2">
                      <Calendar size={18} className={accentColor} />
                      {new Date(event.eventDate).toLocaleDateString('pt-PT', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </span>
                  )}
                  {event.venue && (
                    <span className="inline-flex items-center gap-2">
                      <MapPin size={18} className={accentColor} />
                      <span>{event.venue}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 2. SCENE: COUNTDOWN */}
          {currentSceneType === 'countdown' && (
            <div className="flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-700 w-full max-w-5xl mx-auto">
              <span className="mb-4 text-sm sm:text-base font-bold tracking-widest text-amber-300 uppercase">
                ✦ CONTAGEM REGRESSIVA OFICIAL ✦
              </span>
              <h2 className="text-3xl sm:text-5xl font-serif font-black text-white mb-8">
                O Grande Momento Aproxima-se
              </h2>
              <div className="grid grid-cols-4 gap-2 sm:gap-5 w-full max-w-3xl">
                {[
                  { label: 'DIAS', val: timeLeft.days },
                  { label: 'HORAS', val: timeLeft.hours },
                  { label: 'MINUTOS', val: timeLeft.minutes },
                  { label: 'SEGUNDOS', val: timeLeft.seconds },
                ].map((item, i) => (
                  <div
                    key={i}
                    data-countdown-unit
                    className="flex min-w-0 flex-col items-center justify-center"
                  >
                    <strong className="font-mono font-semibold text-white">
                      {String(item.val).padStart(2, '0')}
                    </strong>
                    <span className="mt-2 text-[9px] sm:text-xs font-bold sm:tracking-widest text-amber-200 uppercase">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. SCENE: QUIZ / LIVE COMPETITION (KAHOOT STYLE) */}
          {currentSceneType === 'quiz' && (
            <div className="w-full max-w-6xl mx-auto h-full flex flex-col justify-between py-2 animate-in fade-in duration-500">
              {/* State A: Lobby waiting room */}
              {(!activeGameSession || activeGameSession.status === 'lobby') && (
                <div data-scene-card className="flex flex-col md:flex-row items-center justify-between gap-8 my-auto p-8 rounded-3xl">
                  <div className="space-y-4 max-w-xl text-left">
                    <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-amber-500 text-slate-950 uppercase tracking-widest">
                      QUIZ LIVE INTERATIVO
                    </span>
                    <h2 className="text-4xl sm:text-6xl font-black text-white tracking-tight">
                      {quizPin ? 'Entra com o teu telemóvel!' : 'O quiz começa em breve'}
                    </h2>
                    {quizPin && (
                      <>
                        <p className="text-base sm:text-xl text-neutral-300">
                          Acede a <strong className="text-amber-400 underline">{slug}/join</strong> ou lê o QR Code ao lado.
                        </p>
                        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 inline-block">
                          <span className="text-xs text-amber-300 uppercase tracking-wider block font-semibold">PIN DA SALA</span>
                          <strong className="text-4xl sm:text-6xl font-mono font-black text-white tracking-widest">{quizPin}</strong>
                        </div>
                      </>
                    )}
                    <div className="text-xs text-neutral-400 flex items-center gap-2">
                      <Users size={16} className="text-emerald-400" />
                      <span>{activeGameSession?.participantCount || 0} convidados na sala</span>
                    </div>
                  </div>

                  {quizPin && qrJoinDataUrl && (
                    <div className="p-4 rounded-3xl bg-white shadow-2xl flex flex-col items-center">
                      <img src={qrJoinDataUrl} alt="QR Code" className="w-48 h-48 sm:w-60 sm:h-60" />
                      <span className="text-[11px] font-bold text-slate-900 mt-2 uppercase tracking-wider">
                        Ler para Participar
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* State B: Question active */}
              {activeGameSession && activeGameSession.status === 'question_active' && activeGameSession.currentQuestion && (
                <div className="space-y-6 my-auto text-center w-full">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      Pergunta {activeGameSession.currentQuestion.currentIndex} de {activeGameSession.currentQuestion.totalQuestions}
                    </span>
                    <div className="flex items-center gap-2 text-white font-mono text-2xl font-bold">
                      <Clock size={20} className={questionSecondsRemaining <= 5 ? 'text-rose-500 animate-pulse' : 'text-amber-400'} />
                      <span>{questionSecondsRemaining}s</span>
                    </div>
                  </div>

                  <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight max-w-4xl mx-auto leading-tight">
                    {activeGameSession.currentQuestion.title}
                  </h2>

                  {/* 4 Colored Kahoot Answer Choices */}
                  <div className="grid grid-cols-2 gap-4 sm:gap-6 max-w-4xl mx-auto pt-4">
                    {activeGameSession.currentQuestion.options.map((opt, idx) => {
                      const colors = [
                        'bg-red-600/90 border-red-500 text-white',
                        'bg-blue-600/90 border-blue-500 text-white',
                        'bg-amber-500/90 border-amber-400 text-slate-950',
                        'bg-emerald-600/90 border-emerald-500 text-white',
                      ];
                      const symbols = ['▲', '◆', '●', '■'];
                      return (
                        <div
                          key={idx}
                          className={`p-5 sm:p-7 rounded-2xl border-2 font-bold text-xl sm:text-2xl flex items-center gap-4 shadow-xl text-left ${colors[idx % 4]}`}
                        >
                          <span className="text-2xl sm:text-3xl">{symbols[idx % 4]}</span>
                          <span className="min-w-0 break-words">{opt}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* State C: Question ended & Reveal */}
              {activeGameSession && activeGameSession.status === 'question_ended' && activeGameSession.currentQuestion && (
                <div className="space-y-6 my-auto text-center w-full animate-in zoom-in-95">
                  <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-emerald-500 text-slate-950 uppercase">
                    RESPOSTA CORRETA
                  </span>
                  <h2 className="text-3xl sm:text-5xl font-black text-white max-w-4xl mx-auto">
                    {activeGameSession.currentQuestion.title}
                  </h2>

                  <div className="p-6 rounded-2xl bg-emerald-500/20 border-2 border-emerald-500 max-w-2xl mx-auto text-left">
                    <span className="text-xs text-emerald-300 uppercase font-bold block mb-1">A Opção Correta é:</span>
                    <p className="text-2xl sm:text-3xl font-black text-white">
                      {activeGameSession.currentQuestion.options[Number(activeGameSession.currentQuestion.correctAnswer)] || 'Opção Correta'}
                    </p>
                    {activeGameSession.currentQuestion.explanation && (
                      <p className="text-sm text-neutral-200 mt-2 italic">
                        💡 {activeGameSession.currentQuestion.explanation}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* State D: Podium & Table Battle */}
              {activeGameSession && activeGameSession.status === 'podium' && (
                <div className="space-y-6 my-auto text-center w-full animate-in fade-in zoom-in-95">
                  <span className="text-xs font-bold tracking-widest text-amber-400 uppercase">
                    ✦ PÓDIO DE CAMPEÕES & CLASSIFICAÇÃO ✦
                  </span>
                  <h2 className="text-4xl sm:text-6xl font-black text-white">
                    Grandes Vencedores da Noite
                  </h2>

                  <div className="flex items-end justify-center gap-4 sm:gap-6 pt-6 max-w-3xl mx-auto">
                    {/* 2nd Place */}
                    {activeGameSession.topPlayers?.[1] && (
                      <div className="flex flex-col items-center">
                        <span className="text-2xl mb-1">{activeGameSession.topPlayers[1].avatar || '🥈'}</span>
                        <strong className="text-sm sm:text-base text-white truncate max-w-[120px]">
                          {activeGameSession.topPlayers[1].nickname}
                        </strong>
                        <span className="text-xs text-amber-300 font-bold mb-2">
                          {activeGameSession.topPlayers[1].score} pts
                        </span>
                        <div className="w-24 sm:w-32 h-28 sm:h-36 rounded-t-2xl bg-gradient-to-t from-slate-700 to-slate-500 border border-white/20 flex items-center justify-center font-black text-3xl text-white shadow-xl">
                          2º
                        </div>
                      </div>
                    )}

                    {/* 1st Place */}
                    {activeGameSession.topPlayers?.[0] && (
                      <div className="flex flex-col items-center">
                        <span className="text-4xl mb-1 animate-bounce">{activeGameSession.topPlayers[0].avatar || '👑'}</span>
                        <strong className="text-base sm:text-lg text-amber-300 font-bold truncate max-w-[150px]">
                          {activeGameSession.topPlayers[0].nickname}
                        </strong>
                        <span className="text-sm text-amber-400 font-black mb-2">
                          {activeGameSession.topPlayers[0].score} pts
                        </span>
                        <div className="w-28 sm:w-40 h-40 sm:h-52 rounded-t-2xl bg-gradient-to-t from-amber-600 to-amber-400 border border-amber-300 flex items-center justify-center font-black text-4xl text-slate-950 shadow-2xl">
                          1º
                        </div>
                      </div>
                    )}

                    {/* 3rd Place */}
                    {activeGameSession.topPlayers?.[2] && (
                      <div className="flex flex-col items-center">
                        <span className="text-2xl mb-1">{activeGameSession.topPlayers[2].avatar || '🥉'}</span>
                        <strong className="text-sm sm:text-base text-white truncate max-w-[120px]">
                          {activeGameSession.topPlayers[2].nickname}
                        </strong>
                        <span className="text-xs text-amber-300 font-bold mb-2">
                          {activeGameSession.topPlayers[2].score} pts
                        </span>
                        <div className="w-24 sm:w-32 h-20 sm:h-28 rounded-t-2xl bg-gradient-to-t from-amber-900 to-amber-700 border border-white/20 flex items-center justify-center font-black text-3xl text-white shadow-xl">
                          3º
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Table Battle ranking */}
                  {activeGameSession.tableRankings && activeGameSession.tableRankings.length > 0 && (
                    <div className="pt-4 max-w-xl mx-auto">
                      <span className="text-xs text-neutral-400 uppercase tracking-wider block mb-2">
                        🛡️ Batalha das Mesas (Classificação Geral)
                      </span>
                      <div className="flex justify-center gap-3">
                        {activeGameSession.tableRankings.slice(0, 3).map((t, idx) => (
                          <span
                            key={idx}
                            className="px-3 py-1 rounded-xl bg-white/10 border border-white/10 text-xs text-white"
                          >
                            <strong>{t.table}:</strong> <b className="text-amber-400">{t.score} pts</b>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 4. SCENE: LIVE POLLS */}
          {currentSceneType === 'poll' && livePoll && (
            <section className="screen-poll">
              <h2 className="screen-poll-title">{livePoll.title}</h2>
              <p className="screen-poll-instruction">
                {livePoll.status === 'draft' ? 'A votação vai abrir em breve' :
                  livePoll.status === 'open' ? (livePoll.mode === 'tables'
                    ? 'Uma pessoa por mesa vota pelo QR.'
                    : 'Vota no teu convite digital') :
                    livePoll.status === 'closed' ? 'Votação encerrada' : 'Resultados da votação'}
              </p>
              <div className="screen-poll-ballot" data-qr={showTableVoting}>
                <ol className="screen-poll-options">
                  {livePoll.options.map((option, index) => (
                    <li key={option.id} data-poll-result={livePoll.status === 'revealed' ? '' : undefined}>
                      <span className="screen-poll-letter" aria-label={`Opção ${pollOptionLetter(index)}`}>{pollOptionLetter(index)}</span>
                      <div className="screen-poll-answer">
                        <strong>{option.label}</strong>
                        {option.votes !== null && <span data-vote-count className="screen-poll-count">
                          {option.votes} {livePoll.mode === 'tables' ? (option.votes === 1 ? 'mesa' : 'mesas') : (option.votes === 1 ? 'voto' : 'votos')}
                        </span>}
                      </div>
                    </li>
                  ))}
                </ol>
                {showTableVoting && (
                  <aside className="screen-poll-qr">
                    {tableVoteQr && <img src={tableVoteQr} alt="QR para votar pela mesa" />}
                    <a href={tableVotePath(slug)}>Abrir página de votação</a>
                  </aside>
                )}
              </div>
            </section>
          )}
          {currentSceneType === 'poll' && !livePoll && (
            <div className="w-full max-w-4xl mx-auto text-center space-y-6 animate-in fade-in">
              <span className="text-xs font-bold tracking-widest text-amber-400 uppercase">
                ✦ VOTAÇÃO EM DIRETO DAS MESAS ✦
              </span>
              <h2 className="text-3xl sm:text-5xl font-black text-white">
                O que dizem os nossos convidados?
              </h2>

              <div className="space-y-4 pt-4">
                {interactions?.polls && interactions.polls.length > 0 ? (
                  interactions.polls.map((p, idx) => {
                    const totalVotes = interactions.polls?.reduce((acc, curr) => acc + curr.votes, 0) || 1;
                    const pct = Math.round((p.votes / totalVotes) * 100);
                    return (
                      <div key={idx} data-poll-result className="p-3 sm:p-4 rounded-2xl bg-[#110c29] border border-white/25 text-left space-y-2">
                        <div className="flex items-baseline justify-between gap-3 font-bold text-white">
                          <span>{p.option}</span>
                          <span data-vote-count className="shrink-0">{pct}% ({p.votes} votos)</span>
                        </div>
                        <div className="w-full h-4 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className={`${sceneStyles.voteBar} h-full transition-all duration-700`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-neutral-400 italic">A aguardar uma votação do Estúdio Live.</p>
                )}
              </div>
            </div>
          )}

          {currentSceneType === 'wordcloud' && (
            <div className={sceneStyles.wordCloudStage}>
              <div className={sceneStyles.wordCloudMain}>
                <h2>Nuvem de Palavras</h2>
                <p>Como descreves esta noite?</p>
                <div className={sceneStyles.wordCloudWords}>
                  {words.slice(wordPage, wordPage + WORDS_PER_PAGE).map(word => (
                    <span key={word.word} data-word data-popular={word.count > 1}>{word.word}</span>
                  ))}
                  {!words.length && <p>O que gostarias de partilhar?</p>}
                </div>
              </div>
              <aside className={sceneStyles.wordCloudJoin}>
                {wordCloudQr && <img src={wordCloudQr} alt="QR para enviar uma frase à Nuvem de Palavras" />}
                <a href={wordCloudJoinPath(slug)} target="_blank" rel="noreferrer">Envia a tua frase</a>
              </aside>
            </div>
          )}

          {/* 6. SCENE: ARRIVALS */}
          {currentSceneType === 'arrivals' && (
            <div className="w-full max-w-5xl mx-auto text-center space-y-6 animate-in fade-in duration-500 px-4">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-6 py-2 text-xs sm:text-sm font-bold text-emerald-300 tracking-widest uppercase shadow-lg backdrop-blur-md">
                <Sparkles size={16} /> Receção &amp; Portão Principal
              </span>

              {recentArrivals.length > 0 ? (
                <>
                  {/* Hero Welcome Card for Latest Gate Approval */}
                  <div key={recentArrivals[0].id} data-scene-card className="p-6 sm:p-10 rounded-3xl max-w-3xl mx-auto space-y-4">
                    <span className="text-xs sm:text-sm font-bold uppercase tracking-[0.25em] text-amber-300 block">
                      ✨ Bem-vindo(a) à nossa celebração
                    </span>
                    <h2 className="text-4xl sm:text-6xl font-serif font-black text-white tracking-tight drop-shadow-xl leading-tight">
                      {recentArrivals[0].name}
                    </h2>
                    <div className="inline-flex flex-wrap items-center justify-center gap-3 px-5 py-2.5 rounded-2xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-sm sm:text-lg font-bold">
                      <span>🪑 {recentArrivals[0].tableName || 'Mesa Reservada'}</span>
                      {recentArrivals[0].seat ? (
                        <span className="text-xs sm:text-sm text-amber-300/90 font-semibold border-l border-amber-400/30 pl-3">
                          Lugar #{recentArrivals[0].seat}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {recentArrivals.length > 1 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 pt-2 max-w-4xl mx-auto">
                      {recentArrivals.slice(1, 5).map((g) => (
                        <div
                          key={g.id}
                          className="p-4 rounded-2xl bg-black/55 border border-amber-400/25 text-center space-y-1.5 shadow-xl backdrop-blur-md"
                        >
                          <span className="text-[10px] text-emerald-300 uppercase tracking-widest font-bold block">
                            Bem-vindo(a)
                          </span>
                          <strong className="text-sm sm:text-base font-bold text-white block truncate">{g.name}</strong>
                          <span className="text-[11px] text-amber-300 font-semibold block truncate">
                            🪑 {g.tableName || 'Mesa Reservada'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="py-12 space-y-4">
                  <h2 className="text-4xl sm:text-6xl font-serif font-black text-white tracking-tight drop-shadow-xl">
                    Sejam Bem-vindos!
                  </h2>
                  <p className="text-neutral-300 text-lg italic">
                    A aguardar registo de entrada dos convidados no portão...
                  </p>
                </div>
              )}
            </div>
          )}
          {currentSceneType === 'schedule' && (() => {
            const isLive = liveProgram?.status === 'live' && Boolean(liveProgram.current || liveProgram.next);
            const activeMoment = isLive
              ? (liveProgram?.current || liveProgram?.next || null)
              : (liveProgram?.status === 'ready' ? program[programPage % Math.max(1, program.length)] ?? null : null);

            return (
              <div className="w-full max-w-4xl mx-auto space-y-6 animate-in fade-in duration-500 px-4 text-center">
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/10 px-5 py-1.5 text-xs font-bold text-amber-300 tracking-widest uppercase">
                    <span className={`w-2 h-2 rounded-full ${isLive ? 'bg-emerald-400 animate-ping' : 'bg-amber-400'}`} />
                    {isLive ? 'Programa em Direto' : 'Programa Oficial do Evento'}
                  </span>
                  <h2 className="text-3xl sm:text-5xl font-serif font-black text-white tracking-tight">
                    Alinhamento da Noite
                  </h2>
                </div>

                {liveProgram?.status === 'complete' ? (
                  <div className="p-8 rounded-3xl bg-black/55 border border-amber-400/30 text-center space-y-2 max-w-2xl mx-auto">
                    <strong className="text-2xl font-serif text-amber-300 block">Programa Oficial Concluído</strong>
                    <p className="text-sm text-neutral-300">Obrigado por celebrarem connosco esta noite inesquecível!</p>
                  </div>
                ) : activeMoment ? (
                  <div key={`${activeMoment.time}:${activeMoment.title}`} data-scene-card
                    className="p-6 sm:p-10 rounded-3xl max-w-3xl mx-auto text-center space-y-4">
                    <div className="flex items-center justify-center gap-3">
                      <span className="px-3.5 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-widest">
                        {isLive ? '● Agora' : 'Momento do Programa'}
                      </span>
                      <time dateTime={activeMoment.time} className="text-base font-mono font-bold text-amber-300">
                        {activeMoment.time}
                      </time>
                    </div>
                    <h3 className="text-3xl sm:text-5xl font-serif font-bold text-white leading-tight">
                      {activeMoment.title}
                    </h3>
                    {activeMoment.description && (
                      <p className="text-sm sm:text-base text-neutral-200 leading-relaxed max-w-2xl mx-auto">
                        {activeMoment.description}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-center text-neutral-400 italic">O programa ficará disponível à hora de início indicada no convite.</p>
                )}
              </div>
            );
          })()}

          {currentSceneType === 'gallery_mural' && (
            <div className="screen-gallery">
              <h2>Galeria do evento</h2>
              {galleryItem ? (
                galleryItem.mime.startsWith('video/') ? (
                  <video key={galleryItem.id} src={`/api/gallery/media/${galleryItem.id}`} muted autoPlay loop playsInline />
                ) : (
                  <img key={galleryItem.id} src={cachedImages[`/api/gallery/media/${galleryItem.id}`] ?? `/api/gallery/media/${galleryItem.id}`} alt={`Fotografia de ${galleryItem.uploader || 'convidado'}`} />
                )
              ) : <p>As fotos aprovadas aparecem aqui.</p>}
            </div>
          )}

          {currentSceneType === 'tribute' && (
            <div className="w-full max-w-4xl mx-auto text-center space-y-5 px-4">
              <h2 className="font-serif text-3xl sm:text-5xl text-white">Avisos da organização</h2>
              <div data-scene-card key={announcement ?? 'empty'} className="rounded-3xl px-6 py-8 sm:p-12">
                <p className="text-xl sm:text-4xl leading-snug text-white">
                  {announcement || 'Acompanha as indicações da organização.'}
                </p>
              </div>
            </div>
          )}

          {currentSceneType === 'fun_quote' && (
            <div className="w-full max-w-4xl mx-auto text-center space-y-5 px-4">
              <h2 className="font-serif text-3xl sm:text-5xl text-white">Palavras para esta noite</h2>
              <figure data-scene-card key={currentQuote?.id ?? 'empty'} className="rounded-3xl px-6 py-8 sm:p-12">
                <blockquote className="font-serif text-xl sm:text-4xl leading-snug text-white">
                  {currentQuote?.quote || 'Que bom podermos partilhar este momento.'}
                </blockquote>
                {currentQuote?.author && <figcaption className="mt-4 text-base sm:text-xl text-amber-200">{currentQuote.author}</figcaption>}
              </figure>
            </div>
          )}

          {currentSceneType === 'gratitude' && (
            <div className="w-full max-w-5xl mx-auto text-center space-y-5 px-4">
              <p className="text-sm sm:text-lg font-semibold tracking-widest uppercase text-amber-200">{event.title}</p>
              <h2 className="font-serif text-4xl sm:text-7xl text-white">Obrigado pela vossa presença</h2>
              <p className="text-base sm:text-2xl text-amber-100">Foi um prazer partilhar esta noite convosco.</p>
            </div>
          )}
        </section>

        {/* Instant 6s Gate Arrival Welcome Overlay (visible on any scene except arrivals) */}
        {welcomeOverlayGuest && !galaScene && currentSceneType !== liveCameraScene && currentSceneType !== tableSpotlightScene && currentSceneType !== 'slides' && currentSceneType !== 'arrivals' && !previewMode && (
          <aside
            key={welcomeOverlayGuest.id}
            className="fixed bottom-6 right-6 z-40 max-w-sm w-[calc(100%-3rem)] rounded-2xl bg-slate-950/90 border border-amber-400/60 shadow-2xl backdrop-blur-xl p-4 sm:p-5 text-left animate-in slide-in-from-right-8 fade-in duration-300"
            aria-live="polite"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-xl shrink-0">
                ✨
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300 block">
                  Bem-vindo(a) à Gala
                </span>
                <strong className="text-lg sm:text-xl font-serif font-bold text-white block truncate">
                  {welcomeOverlayGuest.name}
                </strong>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  🪑 {welcomeOverlayGuest.tableName || 'Mesa Reservada'}
                  {welcomeOverlayGuest.seat ? ` · Lugar #${welcomeOverlayGuest.seat}` : ''}
                </span>
              </div>
            </div>
          </aside>
        )}
      </div>
      {projectedClip && !emergency && (
        <div className="absolute inset-0 z-[60]" style={{ pointerEvents: localVideo.blocked ? 'auto' : 'none' }}>
          <video ref={localVideo.video} src={projectedClip.url} playsInline
            aria-label="Vídeo local no projetor"
            className="absolute inset-0 h-full w-full bg-black object-contain"
            style={{ visibility: localOnAir ? 'visible' : 'hidden' }}
            onPlaying={() => localVideo.onPlaying(projectedClip)}
            onEnded={() => localVideo.onEnded(projectedClip)}
            onError={() => localVideo.onError(projectedClip)} />
          {localVideo.blocked && (
            <div className="absolute inset-0 grid place-items-center bg-black/50">
              <button className="rounded-xl bg-white px-6 py-4 font-bold text-slate-900" type="button"
                onClick={() => void localVideo.play()}>Reproduzir com som</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
