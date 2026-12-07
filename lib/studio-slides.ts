export const slideLayouts = {
  portrait: { label: 'Foto individual', slots: 1 },
  double: { label: 'Duas molduras', slots: 2 },
  mosaic: { label: 'Mosaico de fotos', slots: 4 },
} as const;
export const slidePalettes = { midnight: 'Azul e dourado', copper: 'Borgonha e cobre', emerald: 'Esmeralda e pérola' } as const;
export const transitionGroups = ['Suaves', 'Movimento', 'Cortinas', 'Formas', 'Cinema'] as const;

export const slideTransitions = {
  dissolve: { label: 'Dissolver', group: 'Suaves', ms: 780 },
  reveal: { label: 'Subida suave', group: 'Suaves', ms: 900 },
  focus: { label: 'Aproximar', group: 'Suaves', ms: 1050 },
  pullback: { label: 'Recuo de câmara', group: 'Suaves', ms: 1000 },
  rack: { label: 'Mudança de foco', group: 'Suaves', ms: 920 },
  silver: { label: 'Do preto e branco à cor', group: 'Suaves', ms: 1100 },
  driftleft: { label: 'Deslizar à esquerda', group: 'Movimento', ms: 820 },
  driftright: { label: 'Deslizar à direita', group: 'Movimento', ms: 820 },
  drop: { label: 'Descida suave', group: 'Movimento', ms: 840 },
  pushleft: { label: 'Entrada lateral da direita', group: 'Movimento', ms: 850 },
  pushright: { label: 'Entrada lateral da esquerda', group: 'Movimento', ms: 850 },
  roll: { label: 'Rotação de câmara', group: 'Movimento', ms: 1050 },
  shutterdown: { label: 'Cortina de cima para baixo', group: 'Cortinas', ms: 880 },
  shutterup: { label: 'Cortina de baixo para cima', group: 'Cortinas', ms: 880 },
  diagonal: { label: 'Corte diagonal', group: 'Cortinas', ms: 940 },
  doors: { label: 'Portas a abrir', group: 'Cortinas', ms: 980 },
  letterbox: { label: 'Abertura panorâmica', group: 'Cortinas', ms: 980 },
  corner: { label: 'Revelar pelo canto', group: 'Formas', ms: 920 },
  iris: { label: 'Íris circular', group: 'Formas', ms: 1050 },
  diamond: { label: 'Diamante', group: 'Formas', ms: 1000 },
  aperture: { label: 'Abertura octogonal', group: 'Formas', ms: 1050 },
  card: { label: 'Virar cartão', group: 'Cinema', ms: 980 },
  tilt: { label: 'Inclinar o plano', group: 'Cinema', ms: 980 },
  projector: { label: 'Luz de projeção', group: 'Cinema', ms: 1080 },
} as const;

export const slideFrames = {
  classic: 'Clássica',
  museum: 'Galeria dourada',
  instant: 'Fotografia instantânea',
  film: 'Película de cinema',
  deco: 'Art Déco',
  glass: 'Vidro lapidado',
  silk: 'Veludo',
  gallery: 'Passe-partout',
  postcard: 'Postal vintage',
} as const;
export const slideLimit = 24;

export type StudioSlide = {
  id: string;
  layout: keyof typeof slideLayouts;
  palette: keyof typeof slidePalettes;
  transition: keyof typeof slideTransitions;
  frame?: keyof typeof slideFrames;
  photos: number[];
  fit: 'cover' | 'contain';
  title: string;
  caption: string;
  duration: number;
};
export type SlidePhoto = { id: number; name: string };
export type LiveSlides = {
  slides: StudioSlide[];
  index: number;
  startedAt: number;
  auto: boolean;
  returnScene: string;
};

export const slidePhotoUrl = (slug: string, id: number) => `/api/events/${encodeURIComponent(slug)}/slides/photos/${id}`;

export function liveSlideIndex(show: LiveSlides, now: number): number {
  let index = show.index;
  let remaining = Math.max(0, now - show.startedAt);
  while (show.auto && index < show.slides.length - 1 && remaining >= show.slides[index].duration * 1000) {
    remaining -= show.slides[index].duration * 1000;
    index++;
  }
  return index;
}
