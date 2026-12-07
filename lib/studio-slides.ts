export const slideLayouts = {
  portrait: { label: 'Foto individual', slots: 1 },
  double: { label: 'Duas molduras', slots: 2 },
  mosaic: { label: 'Mosaico de fotos', slots: 4 },
} as const;
export const slidePalettes = { midnight: 'Azul e dourado', copper: 'Borgonha e cobre', emerald: 'Esmeralda e pérola' } as const;
export const slideTransitions = { dissolve: 'Dissolver', reveal: 'Revelar', focus: 'Aproximar' } as const;
export const slideLimit = 24;

export type StudioSlide = {
  id: string;
  layout: keyof typeof slideLayouts;
  palette: keyof typeof slidePalettes;
  transition: keyof typeof slideTransitions;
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
