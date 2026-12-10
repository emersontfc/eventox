'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Monitor, Play, Pause, AlertTriangle, ExternalLink, RefreshCw,
  CheckCircle2, Clock, Send, Palette, Sparkles, Volume2, Shield,
  Eye, X, Check, Users, MessageSquare, Radio, Maximize2,
  Trophy, HelpCircle, BarChart3, CalendarDays, Cloud, Flame, Plus, ChevronRight,
  ChevronLeft, Award, ThumbsUp, ArrowRight, Music, AlertCircle, Copy, Film, Video, Undo2
} from 'lucide-react';
import QRCode from 'qrcode';
import LocalVideoStudio, { type LocalVideoStudioHandle } from './LocalVideoStudio';
import ProjectionQueue from './ProjectionQueue';
import LiveProgramControl from './LiveProgramControl';
import CameraStudioPanel from './CameraStudioPanel';
import { liveCameraScene } from '@/lib/live-camera';
import { tableSpotlightScene } from '@/lib/table-spotlight';
import TableSpotlightPanel from './TableSpotlightPanel';
import StudioSlidesPanel from './StudioSlidesPanel';
import CustomSceneStudioPanel from './CustomSceneStudioPanel';
import PollOperatorPanel from './PollOperatorPanel';
import QuizQuestionEditor from './QuizQuestionEditor';
import { useLiveRefresh } from '@/hooks/use-live-refresh';
import { projectorFrame, PROJECTOR_TIMEOUT_MS, type ProjectorReport } from '@/lib/projector-status';
import { wordCloudJoinPath } from '@/lib/word-cloud';
import { galaScenes, isManualScreenScene } from '@/lib/gala-scenes';

type WordCloudEntry = { id: number; content: string; votes: number; status: string };

interface Scene {
  id: number;
  sceneType: string;
  title: string;
  subtitle?: string | null;
  duration: number;
  position: number;
  isActive: boolean;
}

interface Question {
  id: number;
  orderIndex: number;
  questionType: string;
  title: string;
  options: string[];
  correctAnswer: string;
  timeLimit: number;
  points: number;
  explanation?: string;
}

interface Game {
  id: number;
  title: string;
  description?: string;
  gameType: string;
  questionCount: number;
  questions: Question[];
}

interface GameSession {
  id: number;
  gameId: number;
  pin: string;
  status: string;
  currentQuestionIndex: number;
  questionStartedAt?: string;
  participantCount: number;
  topPlayers?: Array<{ nickname: string; score: number; avatar?: string; tableNumber?: string }>;
}

const sceneLibrary = [
  ...galaScenes,
  { id: 'drama_countdown', title: 'Contagem Drama / Palco', desc: 'Cronómetro personalizável para estreia', duration: 180, icon: '⏱️' },
  { id: 'custom_stage', title: 'Cena Personalizável', desc: 'Textos, imagem, cores e animações', duration: 20, icon: '🎨' },
  { id: 'welcome', title: 'Boas-vindas', desc: 'Abertura oficial e anfitrião', duration: 15, icon: '✦' },
  { id: 'countdown', title: 'Contagem Regressiva', desc: 'Cronómetro oficial da noite', duration: 15, icon: '⏳' },
  { id: 'arrivals', title: 'Chegadas Recentes', desc: 'Acolhimento aos convidados', duration: 15, icon: '✨' },
  { id: 'schedule', title: 'Programa do Evento', desc: 'Momentos publicados no convite', duration: 15, icon: '📋' },
  { id: 'gallery_mural', title: 'Galeria Live', desc: 'Fotos e vídeos aprovados', duration: 15, icon: '📷' },
  { id: 'quiz', title: 'Quiz Live Interativo', desc: 'Competição Kahoot com PIN e pódio', duration: 20, icon: '🎮' },
  { id: 'poll', title: 'Votação', desc: 'Pergunta, opções e resultados', duration: 15, icon: '📊' },
  { id: 'wordcloud', title: 'Nuvem de Palavras', desc: 'Palavras enviadas pelo público', duration: 15, icon: '☁️' },
  { id: 'tribute', title: 'Avisos da organização', desc: 'Informações para os convidados', duration: 15, icon: '📣' },
  { id: 'gratitude', title: 'Agradecimento e encerramento', desc: 'Mensagem de despedida aos convidados', duration: 15, icon: '✦' },
];

function sceneTitle(id: string) {
  if (id === 'local_video') return 'Vídeo local';
  if (id === liveCameraScene) return 'Câmara Live';
  if (id === tableSpotlightScene) return 'Mesa no Ar';
  if (id === 'slides') return 'Slides';
  return sceneLibrary.find(scene => scene.id === id)?.title || id.replaceAll('_', ' ');
}

async function studioRequest(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(data?.error || 'A operação falhou. Tenta novamente.');
  }
  return response;
}

function StudioMonitor({ slug, title, sceneId }: { slug: string; title: string; sceneId?: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const frame = viewport.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / 1280));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const query = new URLSearchParams({ preview: '1' });
  if (sceneId) query.set('scene', sceneId);
  return (
    <div className="studio-preview-frame" ref={viewport}>
      <iframe title={title} tabIndex={-1} src={`/${encodeURIComponent(slug)}/screen?${query}`}
        width={1280} height={720} style={{ transform: `scale(${scale})` }} />
    </div>
  );
}

export default function LiveStudioDashboard({ slug }: { slug: string }) {
  const [cameraTable, setCameraTable] = useState<{ name: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'monitor' | 'custom-scenes' | 'projection' | 'local-video' | 'program' | 'polls' | 'slides' | 'camera' | 'tables-live' | 'games' | 'interactions' | 'messages'>('monitor');
  const [wordEntries, setWordEntries] = useState<WordCloudEntry[] | null>(null);
  const [wordCloudError, setWordCloudError] = useState('');
  const [moderatingWord, setModeratingWord] = useState<number | null>(null);

  const [screenData, setScreenData] = useState<any>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [activeSession, setActiveSession] = useState<GameSession | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Staging
  const [stagedSceneId, setStagedSceneId] = useState('');
  const [rotationBusy, setRotationBusy] = useState(false);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [syncInterrupted, setSyncInterrupted] = useState(false);
  const [syncMode, setSyncMode] = useState<'connecting' | 'live' | 'polling'>('connecting');
  const studioRequestRef = useRef<AbortController | null>(null);
  const localVideoStudio = useRef<LocalVideoStudioHandle>(null);
  const [tickerInput, setTickerInput] = useState('');
  const [emergencyText, setEmergencyText] = useState('Atenção a todos os presentes: por favor aguardem instruções da organização.');
  const [nowTime, setNowTime] = useState(Date.now());
  const [projector, setProjector] = useState<(ProjectorReport & { loadedAt: number }) | null>(null);
  const [projectorUnavailable, setProjectorUnavailable] = useState(false);

  const loadProjector = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/screen/${encodeURIComponent(slug)}/projector`, {
        signal,
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Estado do projetor indisponível.');
      const report = await response.json() as ProjectorReport;
      if (signal.aborted) return;
      setProjector({ ...report, loadedAt: Date.now() });
      setProjectorUnavailable(false);
    } catch {
      if (!signal.aborted) setProjectorUnavailable(true);
    }
  }, [slug]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProjector(controller.signal);
    return () => controller.abort();
  }, [loadProjector]);

  useLiveRefresh(true, loadProjector);

  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Game creation modal / form
  const [newGameTitle, setNewGameTitle] = useState('');
  const [isCreatingGame, setIsCreatingGame] = useState(false);
  const [quizEditor, setQuizEditor] = useState<{ gameId: number; question?: Question } | null>(null);

  // Direct Broadcast
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastCategory, setBroadcastCategory] = useState('personalizado');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Synthesized Web Audio Test
  const playSoundEffect = (type: 'beep' | 'success' | 'fanfare') => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (type === 'beep') {
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'success') {
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.1); // E5
        osc.frequency.setValueAtTime(783.99, now + 0.2); // G5
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.start(now);
        osc.stop(now + 0.45);
      } else if (type === 'fanfare') {
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.setValueAtTime(880, now + 0.15); // A5
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        osc.start(now);
        osc.stop(now + 0.6);
      }
      showToast('🔊 Efeito sonoro emitido com sucesso!');
    } catch {
      showToast('Áudio não suportado neste navegador.');
    }
  };

  // Load screen state, games and messages
  const loadStudioState = useCallback(async () => {
    studioRequestRef.current?.abort();
    const controller = new AbortController();
    studioRequestRef.current = controller;
    const { signal } = controller;
    try {
      const [screenRes, gamesRes, msgRes, wordsRes] = await Promise.all([
        fetch(`/api/screen/${slug}?studio=1`, { cache: 'no-store', signal }),
        fetch(`/api/games/${slug}`, { cache: 'no-store', signal }),
        fetch(`/api/screen/${slug}/messages`, { cache: 'no-store', signal }),
        activeTab === 'interactions'
          ? fetch(`/api/games/${slug}/interactions?type=wordcloud&manage=1`, { cache: 'no-store', signal })
          : null,
      ]);

      if (screenRes.ok) {
        const sData = (await screenRes.json()) as any;
        if (signal.aborted) return;
        setScreenData(sData);
        setStagedSceneId(sData.settings?.stagedSceneId || '');
      }

      if (gamesRes.ok) {
        const gData = (await gamesRes.json()) as any;
        if (signal.aborted) return;
        setGames(gData.games || []);
        setActiveSession(gData.activeSession || null);
      }

      if (msgRes.ok) {
        const mData = (await msgRes.json()) as any;
        if (signal.aborted) return;
        setMessages(mData.messages || []);
      }

      if (wordsRes) {
        const data = await wordsRes.json() as { items?: WordCloudEntry[]; error?: string };
        if (signal.aborted) return;
        if (wordsRes.ok) setWordEntries(data.items ?? []);
        setWordCloudError(wordsRes.ok ? '' : data.error || 'Não foi possível carregar as frases.');
      }

      if (!screenRes.ok) throw new Error('Não foi possível sincronizar o ecrã.');
      setSyncInterrupted(false);
    } catch {
      if (!signal.aborted) setSyncInterrupted(true);
    } finally {
      if (studioRequestRef.current === controller) studioRequestRef.current = null;
      if (!signal.aborted) setLoading(false);
    }
  }, [slug, activeTab]);

  // Connect SSE stream for instant updates
  useEffect(() => {
    loadStudioState();

    let eventSource: EventSource | null = null;
    let fallbackInterval: NodeJS.Timeout | null = null;

    try {
      eventSource = new EventSource(`/api/screen/${slug}/stream`);
      eventSource.onopen = () => {
        setSyncMode('live');
        if (fallbackInterval) clearInterval(fallbackInterval);
        fallbackInterval = null;
      };
      eventSource.addEventListener('update', () => {
        loadStudioState();
      });

      eventSource.onerror = () => {
        setSyncMode('polling');
        if (!fallbackInterval) {
          fallbackInterval = setInterval(loadStudioState, 4000);
        }
      };
    } catch {
      setSyncMode('polling');
      fallbackInterval = setInterval(loadStudioState, 4000);
    }

    window.addEventListener('online', loadStudioState);
    return () => {
      window.removeEventListener('online', loadStudioState);
      if (eventSource) eventSource.close();
      if (fallbackInterval) clearInterval(fallbackInterval);
      studioRequestRef.current?.abort();
    };
  }, [slug, loadStudioState]);

  async function changeScene(action: 'set-scene' | 'stage-scene' | 'publish-staged' | 'discard-staged' | 'restore-previous-scene', sceneId?: string) {
    setSceneBusy(true);
    setError(null);
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, sceneId }),
      });
      if (action === 'stage-scene') {
        setStagedSceneId(sceneId ?? '');
        showToast(`${sceneTitle(sceneId ?? '')} preparada.`);
      } else if (action === 'discard-staged') {
        setStagedSceneId('');
        showToast('Prévia descartada.');
      } else if (action === 'restore-previous-scene') {
        setStagedSceneId('');
        showToast('Cena anterior reposta.');
      } else {
        if (action === 'publish-staged') setStagedSceneId('');
        showToast(`${sceneTitle(sceneId ?? stagedSceneId)} enviada para o ecrã.`);
      }
      await loadStudioState();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar a cena.');
      if (action === 'discard-staged') await loadStudioState();
    } finally {
      setSceneBusy(false);
    }
  }

  const handleStageScene = (id: string) => changeScene('stage-scene', id);
  const handlePublishScene = (id: string) => changeScene('set-scene', id);
  const handlePublishStaged = () => changeScene('publish-staged');

  const handleToggleRotation = async () => {
    const autoRotate = !rotationEnabled;
    setRotationBusy(true);
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle-auto-rotate', autoRotate }),
      });
      showToast(autoRotate ? 'Rotação automática ativada.' : 'Avanço manual ativado.');
      await loadStudioState();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível alterar a rotação.');
    } finally {
      setRotationBusy(false);
    }
  };

  const handleNextScene = async () => {
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'next-scene' }),
      });
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handlePrevScene = async () => {
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'prev-scene' }),
      });
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  // 2. Broadcast Marquee Ticker
  const handleSendTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tickerInput.trim()) return;

    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'broadcast-ticker',
          tickerText: tickerInput.trim(),
          tickerSender: 'Organização',
        }),
      });
      showToast('✨ Mensagem projetada na tela do evento!');
      setTickerInput('');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleClearTicker = async () => {
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear-ticker' }),
      });
      showToast('Mensagem removida da tela.');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  // 3. Emergency Mode
  const handleToggleEmergency = async (active: boolean) => {
    if (active && !window.confirm('Mostrar o alerta de emergência em todos os ecrãs do evento?')) return;
    try {
      await studioRequest(`/api/screen/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle-emergency',
          emergencyMode: active,
          emergencyMessage: emergencyText,
        }),
      });
      showToast(active ? '🚨 MODO DE EMERGÊNCIA ATIVADO NA TV!' : 'Modo de emergência desativado');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  // 4. Live Quiz Engine Handlers
  const handleCreateGame = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isCreatingGame || !newGameTitle.trim()) return;
    setError(null);
    setIsCreatingGame(true);
    try {
      await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-game',
          title: newGameTitle.trim(),
          gameType: 'quiz',
        }),
      });
      showToast('Quiz criado. Adiciona as tuas perguntas.');
      setNewGameTitle('');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setIsCreatingGame(false);
    }
  };

  const handleStartSession = async (gameId: number) => {
    try {
      const res = await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start-session', gameId }),
      });
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || 'Falha ao iniciar sala');
      showToast(`🎯 Sala de Quiz aberta com PIN ${data.session.pin}! A TV agora está em Modo Lobby.`);
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleStartQuestion = async (sessionId: number, qIdx: number) => {
    try {
      await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start-question', sessionId, questionIndex: qIdx }),
      });
      showToast(`⏱️ Pergunta ${qIdx + 1} iniciada! Os convidados já podem responder no telemóvel.`);
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleRevealAnswer = async (sessionId: number) => {
    try {
      await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reveal-answer', sessionId }),
      });
      showToast('📊 Resposta correta revelada no ecrã com estatísticas!');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleShowPodium = async (sessionId: number) => {
    try {
      await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'show-podium', sessionId }),
      });
      showToast('🏆 Pódio de Campeões e Batalha das Mesas projetados no ecrã!');
      playSoundEffect('fanfare');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleEndSession = async (sessionId: number) => {
    try {
      await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'end-session', sessionId }),
      });
      showToast('Jogo concluído. O ecrã regressou à rotação normal.');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleSimulatePlayers = async (sessionId: number) => {
    try {
      const res = await studioRequest(`/api/games/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'simulate-players', sessionId }),
      });
      const data = (await res.json()) as any;
      showToast(`🧪 ${data.simulatedCount} convidados virtuais adicionados para ensaio!`);
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleModerateInteraction = async (id: number, status: 'aprovado' | 'rejeitado') => {
    setModeratingWord(id);
    try {
      await studioRequest(`/api/games/${slug}/interactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'moderate', id, status }),
      });
      showToast(status === 'aprovado' ? 'Frase aprovada para projeção.' : 'Frase removida da nuvem.');
      await loadStudioState();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar a frase.');
    } finally {
      setModeratingWord(null);
    }
  };

  // 6. Direct Message Moderation
  const handleModerateMessage = async (messageId: number, status: 'aprovado' | 'exibido' | 'cancelado') => {
    try {
      await studioRequest(`/api/screen/${slug}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'moderate', messageId, status }),
      });
      showToast(`Mensagem ${status === 'exibido' ? 'projetada no ecrã' : status}!`);
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleSendDirectAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) return;

    try {
      await studioRequest(`/api/screen/${slug}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          text: broadcastText.trim(),
          category: broadcastCategory,
          status: 'exibido',
        }),
      });
      showToast('Mensagem enviada para o ecrã.');
      setBroadcastText('');
      loadStudioState();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const currentScene = screenData?.settings?.activeSceneId || 'welcome';
  const currentSceneName = screenData?.customStageName || sceneTitle(currentScene);
  const previousScene = screenData?.previousScene;
  const manualScene = isManualScreenScene(currentScene);
  const projectorPath = projector
    ? `/${encodeURIComponent(slug)}/screen#projector=${encodeURIComponent(projector.token)}`
    : null;
  const lastReport = projector?.lastReport ?? null;
  const reportAge = projector && lastReport
    ? Math.max(0, projector.checkedAt - lastReport.receivedAt + nowTime - projector.loadedAt)
    : null;
  const projectorOnline = reportAge !== null && reportAge < PROJECTOR_TIMEOUT_MS;
  const frame = lastReport?.frame;
  const localVideoOnAir = projectorOnline && !screenData?.settings?.emergencyMode && frame?.sceneId === 'local_video';
  const expectedFrame = screenData?.settings ? projectorFrame(screenData.settings, screenData.projection) : null;
  const frameMatches = Boolean(expectedFrame && frame &&
    expectedFrame.emergency === frame.emergency &&
    (expectedFrame.emergency ||
      (expectedFrame.projectionId !== null
        ? expectedFrame.projectionId === frame.projectionId
        : frame.projectionId === null && expectedFrame.sceneId === frame.sceneId &&
          expectedFrame.sceneStartedAt === frame.sceneStartedAt)));
  const reportedScene = frame
    ? frame.emergency ? 'Aviso de emergência' : frame.projectionId ? 'Projeção especial' : sceneTitle(frame.sceneId)
    : null;

  async function copyProjectorLink() {
    if (!projectorPath) return;
    try {
      await navigator.clipboard.writeText(new URL(projectorPath, window.location.origin).href);
      showToast('Link do projetor copiado.');
    } catch {
      setError('Não foi possível copiar. Clica com o botão direito em «Abrir projetor» para copiar o endereço.');
    }
  }
  const isPaused = Boolean(screenData?.settings?.isPaused || screenData?.settings?.holdScene);
  const rotationEnabled = screenData?.settings?.autoRotate === true && !isPaused;
  const isEmergency = Boolean(screenData?.settings?.emergencyMode);
  const tickerText = screenData?.settings?.broadcastTicker;

  const sceneStartedAtMs = screenData?.settings?.sceneStartedAt ? new Date(screenData.settings.sceneStartedAt).getTime() : 0;
  const sceneDuration = screenData?.settings?.sceneDurationSeconds || screenData?.settings?.rotateInterval || 15;
  const elapsedSeconds = sceneStartedAtMs ? Math.max(0, Math.floor((nowTime - sceneStartedAtMs) / 1000)) : 0;
  const secondsRemaining = Math.max(0, sceneDuration - elapsedSeconds);
  const progressPercent = Math.min(100, Math.round((elapsedSeconds / sceneDuration) * 100));

  return (
    <div className="studio-workspace space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div className="studio-toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
        </div>
      )}

      <header className="studio-header">
        <div className="studio-heading">
          <span className="studio-heading-icon"><Monitor size={23} aria-hidden="true" /></span>
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <h1>Estúdio Live — OBS Feed</h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-300 mt-1">
              <strong className="text-amber-400 font-bold uppercase">{screenData?.event?.title || 'Gala de Graduação'}</strong>
              {screenData?.event?.hostName && (
                <>
                  <span className="text-neutral-500">•</span>
                  <span>Anfitrião: <b className="text-white">{screenData.event.hostName}</b></span>
                </>
              )}
              {screenData?.event?.venue && (
                <>
                  <span className="text-neutral-500">•</span>
                  <span>Local: {screenData.event.venue}</span>
                </>
              )}
              {screenData?.event?.eventDate && (
                <>
                  <span className="text-neutral-500">•</span>
                  <span>Data: {new Date(screenData.event.eventDate).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="studio-header-actions">
          <button type="button" className="studio-control" onClick={() => { setError(null); void loadStudioState(); }}>
            <RefreshCw size={16} /> Atualizar
          </button>
          {projectorPath && (
            <button type="button" className="studio-control" onClick={copyProjectorLink}>
              <Copy size={16} /> Copiar link do projetor
            </button>
          )}
          <a className="studio-control studio-accent" href={projectorPath ?? `/${encodeURIComponent(slug)}/screen`} target="_blank" rel="noopener noreferrer"
            onClick={event => {
              if (!localVideoStudio.current || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (!localVideoStudio.current.openScreen()) {
                setError('O navegador bloqueou a janela do projetor. Autoriza janelas deste site e tenta novamente.');
              }
            }}>
            <ExternalLink size={17} /> Abrir projetor
          </a>
        </div>
      </header>
      <div className="studio-status-row">
        <span className="studio-sync" data-connected={syncMode === 'live' && !syncInterrupted} aria-live="polite">
          {loading ? 'A ligar…' : syncInterrupted ? 'Sincronização interrompida · vídeo local disponível' : !screenData ? 'Ecrã indisponível' : syncMode === 'live' ? 'Ligação em direto' : 'Atualização periódica'}
        </span>
        {screenData && <span>No ar <strong>{localVideoOnAir ? 'Vídeo local' : screenData.projection ? 'Projeção' : currentSceneName}</strong></span>}
        {screenData && <span>{manualScene || !rotationEnabled ? 'Avanço manual' : 'Rotação automática ativa'}</span>}
        {isEmergency && <strong className="studio-alert-state">Alerta ativo</strong>}
      </div>
      <div className="studio-status-row">
        <strong className="studio-sync" data-connected={projectorOnline} aria-live="polite">
          {projectorUnavailable ? 'Estado do projetor indisponível'
            : !projector ? 'A consultar projetor…'
              : projectorOnline ? 'Projetor ligado' : lastReport ? 'Projetor sem sinal' : 'À espera do projetor'}
        </strong>
        {reportedScene && <span>Última cena confirmada <strong>{reportedScene}</strong></span>}
        {reportAge !== null && <span>Último sinal há {Math.floor(reportAge / 1000)} s</span>}
        {projectorOnline && expectedFrame && !frameMatches && !localVideoOnAir && <span>A aguardar confirmação da cena atual</span>}
      </div>
      {error && (
        <div role="alert" className="studio-error">
          <AlertTriangle size={18} /><span>{error}</span>
          <button type="button" aria-label="Fechar erro" onClick={() => setError(null)}><X size={18} /></button>
        </div>
      )}
      {/* MASTER BROADCAST SWITCHER (A/B PROGRAM & PREVIEW DECK + RUNDOWN) */}
      <section className="rounded-3xl bg-slate-950 border border-slate-800 p-4 md:p-6 shadow-2xl space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: PROGRAM (NO AR / RED TALLY) */}
          <div className="lg:col-span-6 min-w-0 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <span className="flex h-3 w-3 rounded-full bg-rose-500 animate-pulse" />
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-rose-400">
                  PROGRAM · NO AR NO ECRÃ
                </h3>
              </div>
              <span className="text-xs font-bold text-amber-300">
                {localVideoOnAir ? 'Vídeo local no projetor' : screenData?.projection ? 'Projeção Especial' : currentSceneName}
              </span>
            </div>

            {localVideoOnAir && <p className="text-xs text-slate-300">O monitor abaixo mostra a cena online.</p>}
            {/* Video mirror frame */}
            <div className="relative rounded-2xl overflow-hidden border-2 border-rose-500/40 shadow-2xl bg-black">
              <StudioMonitor slug={slug} title="Ecrã no ar" />
            </div>

            {/* Playback Controls & Timeline Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 border border-white/10">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={handlePrevScene}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white cursor-pointer"
                  title="Cena Anterior"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  onClick={handleToggleRotation}
                  disabled={rotationBusy || sceneBusy || (manualScene && !rotationEnabled)}
                  aria-pressed={rotationEnabled}
                  className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                    rotationEnabled ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  {rotationEnabled ? <Pause size={14} /> : <Play size={14} />}
                  {rotationEnabled ? 'Usar avanço manual' : 'Ativar rotação automática'}
                </button>
                <button type="button" className="studio-control" disabled={sceneBusy || !previousScene || isEmergency}
                  onClick={() => void changeScene('restore-previous-scene')}
                  title={previousScene ? previousScene.name || sceneTitle(previousScene.id) : 'Ainda sem cena anterior'}>
                  <Undo2 size={16} aria-hidden="true" /> Voltar à cena anterior
                </button>
                <button
                  onClick={handleNextScene}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white cursor-pointer"
                  title="Próxima Cena"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              {/* Countdown / Progress info */}
              {rotationEnabled && !manualScene && (
                <div className="text-xs text-neutral-400 flex items-center gap-2">
                  <span>⏱️ Próxima cena em {secondsRemaining}s</span>
                  <div className="w-24 h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: PREVIEW & MASTER RUNDOWN */}
          <div className="lg:col-span-6 min-w-0 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-full ${stagedSceneId ? 'bg-emerald-400' : 'bg-neutral-600'}`} />
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-300">
                  Em preparação
                </h3>
              </div>
              {stagedSceneId && (
                <button
                  type="button"
                  disabled={sceneBusy}
                  onClick={() => void changeScene('discard-staged', stagedSceneId)}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Descartar
                </button>
              )}
            </div>

            <div className="relative rounded-2xl overflow-hidden border-2 border-emerald-500/40 bg-black">
              {stagedSceneId ? (
                <StudioMonitor slug={slug} title={`Prévia de ${sceneTitle(stagedSceneId)}`} sceneId={stagedSceneId} />
              ) : (
                <div className="studio-preview-frame grid place-items-center px-4 text-center text-sm text-neutral-400">
                  Seleciona «Prévia» numa cena para a ver aqui.
                </div>
              )}
            </div>

            {stagedSceneId && (
              <div className="p-4 rounded-2xl border bg-emerald-950/40 border-emerald-500/60">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-base sm:text-lg font-bold text-white truncate">
                      {sceneTitle(stagedSceneId)}
                    </h4>
                    <p className="text-xs text-neutral-400 truncate">
                      {sceneLibrary.find(s => s.id === stagedSceneId)?.desc}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={sceneBusy}
                    onClick={handlePublishStaged}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 font-black text-xs uppercase tracking-widest shadow-xl shadow-emerald-500/25 transition cursor-pointer flex items-center justify-center gap-2 shrink-0"
                  >
                    <Radio size={14} /> Enviar para o ar
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-slate-900 border border-white/10 p-3 space-y-2">
              <div className="space-y-1.5 max-h-[320px] overflow-y-auto pr-1">
                {sceneLibrary.map((s, index) => {
                  const isCurrent = currentScene === s.id && !screenData?.projection;
                  const isStaged = stagedSceneId === s.id;

                  return (
                    <React.Fragment key={s.id}>
                      {index === 0 && <h4 className="px-2 pt-1 text-xs font-semibold text-amber-300">Momentos da gala · avanço manual</h4>}
                      {index === galaScenes.length && <h4 className="px-2 pt-3 text-xs font-semibold text-neutral-300">Outras cenas</h4>}
                      <div
                        className={`flex items-center justify-between p-2.5 rounded-xl border transition ${
                          isCurrent
                            ? 'bg-rose-500/15 border-rose-500/50 text-white shadow-md'
                            : isStaged
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-neutral-200'
                            : 'bg-white/5 border-white/5 text-neutral-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-base shrink-0">{s.icon}</span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <strong className="text-xs text-white truncate block">{s.title}</strong>
                              {isCurrent && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-rose-500 text-white animate-pulse">
                                  NO AR
                                </span>
                              )}
                              {isStaged && !isCurrent && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500 text-slate-950">
                                  PRÉVIA
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-neutral-400 truncate block">{s.desc}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          <button
                            disabled={sceneBusy || isStaged}
                            onClick={() => handleStageScene(s.id)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-bold text-neutral-200 cursor-pointer"
                            title="Carregar para a Prévia"
                          >
                            Prévia
                          </button>
                          <button
                            disabled={sceneBusy || isCurrent}
                            onClick={() => handlePublishScene(s.id)}
                            className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer ${
                              isCurrent
                                ? 'bg-white/5 text-neutral-500 cursor-default'
                                : 'bg-rose-600 hover:bg-rose-500 text-white shadow'
                            }`}
                            title="Cortar imediatamente para o ar"
                          >
                            CUT
                          </button>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SPECIALIZED ENGINES DOCK (ALWAYS UNDER MASTER MONITOR) */}
      <nav className="studio-tabs" aria-label="Secções do Estúdio Live">
        {([
          { id: 'monitor', label: 'Avisos & Som', icon: Monitor },
          { id: 'custom-scenes', label: 'Cenas Criativas', icon: Sparkles },
          { id: 'projection', label: 'Projeção', icon: Eye },
          { id: 'local-video', label: 'Vídeo local', icon: Film },
          { id: 'program', label: 'Roteiro de palco', icon: CalendarDays },
          { id: 'slides', label: 'Slides', icon: Film },
          { id: 'camera', label: 'Câmara Live', icon: Video },
          { id: 'tables-live', label: 'Mesa no Ar', icon: Radio },
          { id: 'polls', label: 'Votações', icon: BarChart3 },
          { id: 'games', label: 'Quiz Live', icon: Trophy, count: activeSession ? 'Ativo' : '' },
          { id: 'interactions', label: 'Nuvem de Palavras', icon: Cloud },
          { id: 'messages', label: 'Mensagens', icon: MessageSquare, count: messages.filter(m => m.status === 'pendente').length || '' },
        ] as const).map(({ id, label, icon: Icon, ...meta }) => (
          <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}>
            <Icon size={17} aria-hidden="true" />{label}
            {'count' in meta && meta.count && <b>{meta.count}</b>}
          </button>
        ))}
      </nav>

      {/* QUICK ANNOUNCEMENT & SOUND TOOLS DOCK */}
      {activeTab === 'monitor' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-7 rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-3">
            <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider flex items-center justify-between">
              <span>Projetar Mensagem / Aviso no Palco</span>
              {tickerText && (
                <button
                  onClick={handleClearTicker}
                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                >
                  Limpar Mensagem Atual
                </button>
              )}
            </h4>
            <p className="text-xs text-neutral-400">
              Esta mensagem aparece na cena Avisos da organização.
            </p>
            <form onSubmit={handleSendTicker} className="studio-inline-form">
              <input
                type="text"
                aria-label="Mensagem no ecrã"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value)}
                placeholder="Ex.: A sessão de fotografias começa em cinco minutos"
                className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-4 py-2.5 text-xs text-white placeholder-neutral-500"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase cursor-pointer"
              >
                Projetar no Palco
              </button>
            </form>
          </div>

          <div className="md:col-span-5 rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-3">
            <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider">
              Efeitos Sonoros & Emergência
            </h4>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => playSoundEffect('beep')}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-neutral-200 font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <Volume2 size={15} /> Sino / Tick
              </button>
              <button
                type="button"
                onClick={() => playSoundEffect('fanfare')}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-amber-300 font-semibold cursor-pointer flex items-center gap-1.5"
              >
                🎺 Fanfarra
              </button>
              <button
                type="button"
                onClick={() => playSoundEffect('success')}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-emerald-300 font-semibold cursor-pointer flex items-center gap-1.5"
              >
                ✅ Vitória
              </button>
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => handleToggleEmergency(!isEmergency)}
                className={`w-full py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                  isEmergency
                    ? 'bg-red-600 text-white border-red-500 animate-pulse'
                    : 'bg-red-950/40 text-red-300 border-red-900/50 hover:bg-red-950/70'
                }`}
              >
                <AlertTriangle size={15} /> {isEmergency ? 'Desativar Aviso de Emergência' : '🚨 Ativar Modo de Emergência'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'custom-scenes' && (
        <CustomSceneStudioPanel
          slug={slug}
          activeSceneId={screenData?.settings?.activeSceneId}
          onUpdated={() => void loadStudioState()}
        />
      )}
      {activeTab === 'projection' && <ProjectionQueue slug={slug} />}
      <div hidden={activeTab !== 'local-video'}>
        <LocalVideoStudio key={slug} ref={localVideoStudio} slug={slug} projectorPath={projectorPath} emergency={isEmergency} />
      </div>
      {activeTab === 'program' && <LiveProgramControl slug={slug} />}
      <div hidden={activeTab !== 'camera'}><CameraStudioPanel slug={slug} captionTable={cameraTable} /></div>
      {activeTab === 'tables-live' && (
        <TableSpotlightPanel slug={slug} live={screenData?.tableSpotlight ?? null} emergency={isEmergency}
          onUpdate={loadStudioState} onCamera={name => { setCameraTable({ name }); setActiveTab('camera'); }} />
      )}
      {activeTab === 'slides' && <StudioSlidesPanel slug={slug} />}
      {activeTab === 'polls' && <PollOperatorPanel slug={slug} />}

      {/* TAB 2: LIVE QUIZ & KAHOOT ENGINE */}
      {activeTab === 'games' && (
        <div className="space-y-6">
          {/* Active Session Controller Banner */}
          {activeSession ? (
            <div className="p-6 rounded-2xl bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 border border-amber-500/30 text-white shadow-xl">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500 text-slate-950 animate-pulse">
                      SALA DE JOGO ATIVA
                    </span>
                    <span className="text-xs text-neutral-400">Status: {activeSession.status.toUpperCase()}</span>
                  </div>
                  <h3 className="text-3xl font-black tracking-tight text-white mt-1">
                    PIN DE ACESSO: <span className="text-amber-400 font-mono tracking-widest">{activeSession.pin}</span>
                  </h3>
                  <p className="text-xs text-neutral-300 mt-1">
                    Convidados entram através de <strong className="text-white underline">/{slug}/join</strong> ou apontando a câmara para o QR Code da TV.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={activeSession.status !== 'lobby' || activeSession.participantCount > 0}
                    onClick={() => handleSimulatePlayers(activeSession.id)}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-neutral-200 font-semibold cursor-pointer"
                    title="Simular 10 jogadores virtuais para testar pódio e resposta"
                  >
                    🧪 Simular 10 Participantes
                  </button>
                  <button
                    disabled={activeSession.status === 'question_active'}
                    onClick={() => handleShowPodium(activeSession.id)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-bold text-xs uppercase tracking-wide cursor-pointer shadow-lg shadow-amber-500/20"
                  >
                    🏆 Exibir Pódio & Batalha de Mesas
                  </button>
                  <button
                    onClick={() => handleEndSession(activeSession.id)}
                    className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer"
                  >
                    Encerrar Sala
                  </button>
                </div>
              </div>

              {/* Connected Players Bar */}
              <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
                    <Users size={14} className="text-emerald-400" />
                    Jogadores Conectados ({activeSession.participantCount})
                  </span>
                  <span className="text-[11px] text-neutral-400">Classificação atualizada pelo servidor</span>
                </div>

                {activeSession.topPlayers && activeSession.topPlayers.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {activeSession.topPlayers.map((p, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-white"
                      >
                        <span>{p.avatar || '🎉'}</span>
                        <strong>{p.nickname}</strong>
                        {p.tableNumber && <small className="text-neutral-400">Mesa {p.tableNumber}</small>}
                        <b className="text-amber-400">{p.score} pts</b>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400 italic">
                    A aguardar primeiros jogadores entrarem com o PIN... Clica em "Simular 10 Participantes" para testar agora!
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-slate-900 border border-white/10 flex flex-col md:flex-row items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Trophy size={20} className="text-amber-400" />
                  Pronto para Iniciar o Quiz Live?
                </h3>
                <p className="text-xs text-neutral-400 mt-1">
                  Ao abrir a sala, o ecrã 16:9 mostra o PIN grande e o QR Code de entrada instantânea.
                </p>
              </div>

              <form onSubmit={handleCreateGame} className="flex flex-wrap items-end gap-2">
                <label className="block text-sm text-white">Nome do quiz
                  <input className="mt-1 block rounded-lg border border-white/20 bg-slate-950 px-3 py-2"
                    required maxLength={120} value={newGameTitle}
                    onChange={event => setNewGameTitle(event.target.value)} />
                </label>
                <button className="studio-control studio-accent" type="submit" disabled={isCreatingGame}>Criar quiz</button>
              </form>
            </div>
          )}

          {/* Questions Controller */}
          {games.map((g) => (
            <div key={g.id} className="rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <h4 className="text-base font-bold text-white">{g.title}</h4>
                  <p className="text-xs text-neutral-400">{g.description} · {g.questions.length} Perguntas</p>
                </div>
                {!activeSession && (
                  <button
                    disabled={!g.questions.length}
                    onClick={() => handleStartSession(g.id)}
                    className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs uppercase cursor-pointer"
                  >
                    Iniciar com Este Jogo
                  </button>
                )}
              </div>

              {activeSession?.gameId !== g.id && (
                <button type="button" className="studio-control"
                  onClick={() => setQuizEditor({ gameId: g.id })}>Adicionar pergunta</button>
              )}
              {quizEditor?.gameId === g.id && activeSession?.gameId !== g.id && (
                <QuizQuestionEditor key={quizEditor.question?.id ?? 'new'} slug={slug} gameId={g.id}
                  question={quizEditor.question} onCancel={() => setQuizEditor(null)}
                  onSaved={() => { setQuizEditor(null); void loadStudioState(); }} />
              )}

              {/* Question list */}
              <div className="space-y-3">
                {g.questions.map((q, idx) => {
                  const isCurrentActive =
                    activeSession?.gameId === g.id &&
                    activeSession.currentQuestionIndex === idx &&
                    activeSession.status === 'question_active';
                  const isCurrentEnded =
                    activeSession?.gameId === g.id &&
                    activeSession.currentQuestionIndex === idx &&
                    activeSession.status === 'question_ended';

                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-xl border transition ${
                        isCurrentActive
                          ? 'bg-amber-500/15 border-amber-500 text-white'
                          : isCurrentEnded
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-white'
                          : 'bg-white/5 border-white/5 text-neutral-300'
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-amber-400">
                              {idx + 1}
                            </span>
                            <strong className="text-sm font-semibold">{q.title}</strong>
                            {isCurrentActive && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-500 text-white font-bold animate-pulse">
                                A DECORRER NO ECRÃ
                              </span>
                            )}
                            {isCurrentEnded && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500 text-slate-950 font-bold">
                                RESPOSTA REVELADA
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs text-neutral-400 ml-8">
                            {q.options.map((opt, oIdx) => (
                              <span
                                key={oIdx}
                                className={`px-2 py-0.5 rounded ${
                                  String(oIdx) === String(q.correctAnswer)
                                    ? 'bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30'
                                    : 'bg-white/5'
                                }`}
                              >
                                {oIdx === 0 && '🔴 '}
                                {oIdx === 1 && '🔷 '}
                                {oIdx === 2 && '🟡 '}
                                {oIdx === 3 && '🟩 '}
                                {opt}
                              </span>
                            ))}
                          </div>
                        </div>

                        {activeSession?.gameId !== g.id && (
                          <button type="button" className="studio-control"
                            onClick={() => setQuizEditor({ gameId: g.id, question: q })}>Editar pergunta</button>
                        )}
                        {activeSession?.gameId === g.id && (
                          <div className="flex items-center gap-2 self-end md:self-auto">
                            <button
                              disabled={activeSession.status === 'question_active' || activeSession.status === 'podium' || Boolean(isCurrentEnded)}
                              onClick={() => handleStartQuestion(activeSession.id, idx)}
                              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase cursor-pointer"
                            >
                              ▶️ Lançar Pergunta
                            </button>
                            <button
                              disabled={!isCurrentActive}
                              onClick={() => handleRevealAnswer(activeSession.id)}
                              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-neutral-200 cursor-pointer"
                            >
                              👁️ Revelar Resposta
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'interactions' && (
        <section className="space-y-4 rounded-2xl border border-white/10 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 font-bold text-white">
              <Cloud size={20} className="text-cyan-300" /> Nuvem de Palavras
            </h3>
            <button type="button" disabled={sceneBusy} onClick={() => handlePublishScene('wordcloud')}
              className="min-h-10 rounded-xl bg-cyan-300 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
              Projetar nuvem
            </button>
          </div>
          <p className="text-sm text-slate-300">Partilha o link ou projeta o QR. Aprova as frases à medida que chegam.</p>
          <div className="flex flex-wrap gap-2">
            <a href={wordCloudJoinPath(slug)} target="_blank" rel="noreferrer" className="studio-control">
              <ExternalLink size={15} /> Abrir formulário
            </a>
            <button type="button" className="studio-control" onClick={async () => {
              try {
                await navigator.clipboard.writeText(new URL(wordCloudJoinPath(slug), window.location.origin).href);
                showToast('Link copiado.');
              } catch {
                setError('Não foi possível copiar. Abre o formulário para copiar o endereço.');
              }
            }}>
              <Copy size={15} /> Copiar link
            </button>
          </div>

          {wordCloudError && <p role="alert" className="text-sm text-rose-300">{wordCloudError}</p>}
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {wordEntries?.map(item => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-white">{item.content}</p>
                  <p className={item.status === 'pendente' ? 'text-xs text-amber-300' : 'text-xs text-cyan-200'}>
                    {item.status === 'pendente' ? 'A aguardar aprovação' : 'Na nuvem'} · {item.votes} {item.votes === 1 ? 'envio' : 'envios'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.status === 'pendente' && <button type="button" disabled={moderatingWord !== null}
                    onClick={() => handleModerateInteraction(item.id, 'aprovado')}
                    className="min-h-10 rounded-lg bg-cyan-300 px-3 text-xs font-bold text-slate-950 disabled:opacity-50">
                    Aprovar
                  </button>}
                  <button type="button" disabled={moderatingWord !== null}
                    onClick={() => handleModerateInteraction(item.id, 'rejeitado')}
                    className="min-h-10 rounded-lg border border-white/20 px-3 text-xs font-semibold text-white disabled:opacity-50">
                    {item.status === 'pendente' ? 'Rejeitar' : 'Retirar'}
                  </button>
                </div>
              </div>
            ))}
            {!wordCloudError && !wordEntries?.length && <p className="p-4 text-center text-sm text-slate-400">
              {wordEntries ? 'Ainda não chegaram frases.' : 'A carregar frases…'}
            </p>}
          </div>
        </section>
      )}

      {/* TAB 4: GUESTBOOK MESSAGES & ANNOUNCEMENTS */}
      {activeTab === 'messages' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Direct Announcement Form */}
          <div className="md:col-span-5 rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Send size={16} className="text-amber-400" />
              Mensagem aos convidados
            </h3>
            <p className="text-xs text-neutral-400">
              Envia uma mensagem para a cena Avisos da organização.
            </p>

            <form onSubmit={handleSendDirectAnnouncement} className="space-y-3">
              <div>
                <label className="text-xs text-neutral-300 block mb-1">Categoria da mensagem</label>
                <select
                  value={broadcastCategory}
                  onChange={(e) => setBroadcastCategory(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
                >
                  <option value="personalizado">Aviso geral</option>
                  <option value="casal">Mensagem ao casal</option>
                  <option value="familia">Mensagem da Família</option>
                  <option value="equipa">Agradecimento à Equipa</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-neutral-300 block mb-1">Texto da Mensagem</label>
                <textarea
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                  rows={4}
                  placeholder="Ex: Em nome de toda a comissão, parabéns ao nosso anfitrião por esta conquista extraordinária!"
                  className="w-full rounded-xl bg-slate-950 border border-white/15 p-3 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wide cursor-pointer"
              >
                Projetar no Ecrã Agora
              </button>
            </form>
          </div>

          {/* Messages Queue */}
          <div className="md:col-span-7 rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center justify-between">
              <span>Mensagens dos convidados</span>
              <span className="text-xs text-neutral-400 font-normal">
                {messages.length} mensagens registadas
              </span>
            </h3>

            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {messages.length > 0 ? (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-start justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/20 text-amber-300">
                          {m.category}
                        </span>
                        <span className="text-[10px] text-neutral-400">
                          Status: <strong>{m.status}</strong>
                        </span>
                      </div>
                      <p className="text-white text-xs leading-relaxed">"{m.text}"</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.status !== 'exibido' && (
                        <button
                          onClick={() => handleModerateMessage(m.id, 'exibido')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold text-[10px] cursor-pointer"
                        >
                          Exibir
                        </button>
                      )}
                      {m.status === 'pendente' && (
                        <button
                          onClick={() => handleModerateMessage(m.id, 'cancelado')}
                          className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[10px] cursor-pointer"
                        >
                          Rejeitar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-neutral-500 italic text-center p-6">
                  Nenhuma mensagem na fila.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
