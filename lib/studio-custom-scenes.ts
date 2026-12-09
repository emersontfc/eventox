export const customCountdownScene = 'drama_countdown' as const;
export const customStageScene = 'custom_stage' as const;

export type CountdownVisualStyle = 'cinema' | 'minimal' | 'pulse' | 'flip_cards' | 'neon_bar';
export type CustomStageLayout = 'hero_center' | 'split_left' | 'split_right' | 'backdrop_cinema';
export type CustomStageCardStyle = 'clean' | 'luxury_frame' | 'glass_card' | 'spotlight_stage';
export type CustomStageAnimation = 'fade_zoom' | 'slide_up' | 'ken_burns' | 'glow_pulse' | 'float_gentle';

export interface CustomCountdownConfig {
  badge: string;
  title: string;
  subtitle: string;
  finishedTitle: string;
  finishedSubtitle: string;
  durationSeconds: number;
  accentColor: string;
  bgColor: string;
  textColor: string;
  style: CountdownVisualStyle;
  status: 'idle' | 'running' | 'paused' | 'finished';
  startedAt: string | null;
  remainingWhenPaused: number | null;
}

export interface CustomStageConfig {
  badge: string;
  title: string;
  subtitle: string;
  footer: string;
  imageUrl: string;
  layout: CustomStageLayout;
  cardStyle: CustomStageCardStyle;
  animation: CustomStageAnimation;
  bgColor: string;
  bgSecondaryColor: string;
  accentColor: string;
  textColor: string;
  showParticles: boolean;
}

export const DEFAULT_CUSTOM_COUNTDOWN: CustomCountdownConfig = {
  badge: '✦ ESTREIA EM DIRETO ✦',
  title: 'Transmissão do Drama Introdutório',
  subtitle: 'Atenção ao ecrã principal — a apresentação começa dentro de instantes.',
  finishedTitle: 'Em Direto Agora!',
  finishedSubtitle: 'Silêncio no salão — o drama introdutório vai começar.',
  durationSeconds: 180,
  accentColor: '#d4af37',
  bgColor: '#090d16',
  textColor: '#ffffff',
  style: 'cinema',
  status: 'idle',
  startedAt: null,
  remainingWhenPaused: null,
};

export const DEFAULT_CUSTOM_STAGE: CustomStageConfig = {
  badge: '✦ MOMENTO ESPECIAL ✦',
  title: 'Uma Noite Inesquecível',
  subtitle: 'Celebremos juntos cada conquista, cada sorriso e cada memória desta gala.',
  footer: 'Eventox Live Studio',
  imageUrl: '',
  layout: 'hero_center',
  cardStyle: 'luxury_frame',
  animation: 'fade_zoom',
  bgColor: '#0b0f1a',
  bgSecondaryColor: '#2d1424',
  accentColor: '#e2b96f',
  textColor: '#ffffff',
  showParticles: true,
};

export const CUSTOM_SCENE_PALETTES = [
  { id: 'gold_night', name: 'Ouro & Noite', bgColor: '#090d16', bgSecondaryColor: '#251c10', accentColor: '#d4af37', textColor: '#ffffff' },
  { id: 'wine_royal', name: 'Borgonha Real', bgColor: '#1a0b14', bgSecondaryColor: '#4c182c', accentColor: '#f3cf7a', textColor: '#fff9f2' },
  { id: 'emerald_vip', name: 'Esmeralda VIP', bgColor: '#071713', bgSecondaryColor: '#12392d', accentColor: '#34d399', textColor: '#f4fff9' },
  { id: 'sapphire_stage', name: 'Safira Palco', bgColor: '#070f21', bgSecondaryColor: '#182b54', accentColor: '#60a5fa', textColor: '#f8fafc' },
  { id: 'ivory_classic', name: 'Marfim Clássico', bgColor: '#f7f1e6', bgSecondaryColor: '#eadbc2', accentColor: '#8a5a18', textColor: '#1f161a' },
] as const;

export const CUSTOM_COUNTDOWN_PRESETS: Array<{
  id: string;
  name: string;
  config: Partial<CustomCountdownConfig>;
}> = [
  {
    id: 'drama',
    name: 'Drama Introdutório',
    config: {
      badge: '✦ ESTREIA EM DIRETO ✦',
      title: 'Transmissão do Drama Introdutório',
      subtitle: 'Atenção ao ecrã principal — a apresentação começa dentro de instantes.',
      finishedTitle: 'Em Direto Agora!',
      finishedSubtitle: 'Silêncio no salão — o drama introdutório vai começar.',
      durationSeconds: 180,
      style: 'cinema',
    },
  },
  {
    id: 'entrada',
    name: 'Entrada Solene',
    config: {
      badge: '✦ PREPAREM AS PALMAS ✦',
      title: 'Grande Entrada no Salão',
      subtitle: 'Todos os olhos na porta principal dentro de instantes.',
      finishedTitle: 'Chegou o Grande Momento!',
      finishedSubtitle: 'Recebamos com uma forte salva de palmas!',
      durationSeconds: 60,
      style: 'pulse',
    },
  },
  {
    id: 'brinde',
    name: 'Brinde Oficial',
    config: {
      badge: '🥂 MOMENTOS DE GALA',
      title: 'Contagem para o Brinde',
      subtitle: 'Levantem as vossas taças — vamos brindar juntos!',
      finishedTitle: 'Um Brinde à Vida!',
      finishedSubtitle: 'Saúde, alegria e muitas conquistas!',
      durationSeconds: 30,
      style: 'flip_cards',
    },
  },
];

export const CUSTOM_STAGE_PRESETS: Array<{
  id: string;
  name: string;
  config: Partial<CustomStageConfig>;
}> = [
  {
    id: 'drama',
    name: 'Drama Introdutório',
    config: {
      badge: '✦ APRESENTAÇÃO ESPECIAL ✦',
      title: 'Drama Introdutório',
      subtitle: 'A história, os desafios e a superação que nos trouxeram até esta noite.',
      footer: 'Atenção ao palco principal',
      layout: 'backdrop_cinema',
      cardStyle: 'glass_card',
      animation: 'ken_burns',
      bgColor: '#07090f',
      bgSecondaryColor: '#24121b',
      accentColor: '#d4af37',
      textColor: '#ffffff',
      showParticles: true,
    },
  },
  {
    id: 'homenagem',
    name: 'Homenagem Solene',
    config: {
      badge: '✦ HOMENAGEM DE HONRA ✦',
      title: 'Gratidão Eterna',
      subtitle: 'Aos pais, familiares e mestres que caminharam ao nosso lado em cada passo.',
      footer: 'Com todo o nosso carinho',
      layout: 'split_left',
      cardStyle: 'luxury_frame',
      animation: 'fade_zoom',
      bgColor: '#130c14',
      bgSecondaryColor: '#3b1829',
      accentColor: '#f3d18a',
      textColor: '#fff8ee',
      showParticles: true,
    },
  },
  {
    id: 'vip',
    name: 'Anúncio VIP',
    config: {
      badge: '✦ ATENÇÃO CONVIDADOS ✦',
      title: 'Momento Exclusivo da Noite',
      subtitle: 'Preparem os vossos lugares e câmaras — algo especial vai acontecer agora.',
      footer: 'Direção do Evento',
      layout: 'hero_center',
      cardStyle: 'spotlight_stage',
      animation: 'glow_pulse',
      bgColor: '#0b101b',
      bgSecondaryColor: '#1a2744',
      accentColor: '#fbbf24',
      textColor: '#ffffff',
      showParticles: true,
    },
  },
];

export function computeCountdownRemaining(config: CustomCountdownConfig, nowMs = Date.now()): {
  remaining: number;
  finished: boolean;
} {
  if (config.status === 'finished') return { remaining: 0, finished: true };
  if (config.status === 'paused') {
    const rem = Math.max(0, Math.round(config.remainingWhenPaused ?? config.durationSeconds));
    return { remaining: rem, finished: rem === 0 };
  }
  if (config.status === 'running' && config.startedAt) {
    const startedMs = new Date(config.startedAt).getTime();
    if (Number.isFinite(startedMs)) {
      const elapsed = Math.floor((nowMs - startedMs) / 1000);
      const rem = Math.max(0, config.durationSeconds - elapsed);
      return { remaining: rem, finished: rem === 0 };
    }
  }
  return { remaining: Math.max(0, config.durationSeconds), finished: false };
}

export type CustomStageDraft = {
  id: string;
  name: string;
  revision: number;
  config: CustomStageConfig;
};

export type CustomStageFrame = Pick<CustomStageDraft, 'name' | 'config'>;

export function isCustomStageId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}
