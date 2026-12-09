import { isCustomStageId, type CustomStageDraft } from './studio-custom-scenes';
import type { ProgramItem } from './event-program';
import { galaScenes } from './gala-scenes';
import type { StudioSlide } from './studio-slides';

export const rundownScenes = [
  { id: 'welcome', title: 'Boas-vindas' },
  { id: 'drama_countdown', title: 'Contagem Regressiva (Drama / Palco)' },
  { id: 'custom_stage', title: 'Cena Personalizável' },
  ...galaScenes,
  { id: 'gallery_mural', title: 'Galeria Live' },
  { id: 'wordcloud', title: 'Nuvem de Palavras' },
  { id: 'tribute', title: 'Avisos da organização' },
  { id: 'gratitude', title: 'Agradecimento e encerramento' },
] as const;

export type RundownCue =
  | { kind: 'scene'; scene: typeof rundownScenes[number]['id'] }
  | { kind: 'custom'; id: string }
  | { kind: 'slides'; auto: boolean }
  | { kind: 'poll'; id: number };

export type RundownAssets = {
  customStages: CustomStageDraft[];
  slides: { count: number; ready: boolean; first: StudioSlide | null };
  polls: { id: number; title: string; status: 'draft' | 'open' | 'closed' | 'revealed'; options: string[] }[];
};

export function rundownMomentKeys(items: ProgramItem[]): string[] {
  const titles = items.map(item => item.title.trim().normalize('NFC').toLocaleLowerCase('pt'));
  const repetitions = new Map<string, number>();
  for (const title of titles) repetitions.set(title, (repetitions.get(title) ?? 0) + 1);

  const positions = new Map<string, number>();
  return items.map((item, index) => {
    const title = titles[index];
    if (repetitions.get(title) === 1) return JSON.stringify([title]);

    const slot = JSON.stringify([title, item.time, item.description]);
    const occurrence = positions.get(slot) ?? 0;
    positions.set(slot, occurrence + 1);
    return JSON.stringify([slot, occurrence]);
  });
}

export function cueValue(cue: RundownCue | null): string {
  if (cue?.kind === 'custom') return `custom:${cue.id}`;
  if (cue?.kind === 'scene') return `scene:${cue.scene}`;
  if (cue?.kind === 'slides') return cue.auto ? 'slides:auto' : 'slides:manual';
  if (cue?.kind === 'poll') return `poll:${cue.id}`;
  return '';
}

export function parseCue(value: unknown): RundownCue | null | undefined {
  if (value === '') return null;
  if (typeof value === 'string' && value.startsWith('custom:') && isCustomStageId(value.slice(7))) {
    return { kind: 'custom', id: value.slice(7) };
  }
  if (value === 'slides:auto' || value === 'slides:manual') return { kind: 'slides', auto: value === 'slides:auto' };
  const scene = rundownScenes.find(entry => value === `scene:${entry.id}`);
  if (scene) return { kind: 'scene', scene: scene.id };

  const match = typeof value === 'string' && /^poll:([1-9]\d*)$/.exec(value);
  if (match && Number.isSafeInteger(Number(match[1]))) return { kind: 'poll', id: Number(match[1]) };
}

export function cueLabel(cue: RundownCue | null, assets: RundownAssets): string {
  if (cue?.kind === 'custom') return assets.customStages.find(stage => stage.id === cue.id)?.name ?? 'Cena indisponível';
  if (cue?.kind === 'scene') return rundownScenes.find(scene => scene.id === cue.scene)?.title ?? '';
  if (cue?.kind === 'slides') return cue.auto ? 'Slides · automático' : 'Slides · manual';
  if (cue?.kind === 'poll') {
    const poll = assets.polls.find(candidate => candidate.id === cue.id);
    return poll ? `Votação · ${poll.title}` : 'Votação indisponível';
  }
  return 'Só atualizar o programa';
}
