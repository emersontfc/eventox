import type { ProgramItem } from './event-program';
import type { CustomCountdownConfig, CustomStageConfig } from './studio-custom-scenes';
import type { StudioSlide } from './studio-slides';

export const rehearsalSpeed = 12;

export type RundownVisual = {
  scene: string;
  countdown?: CustomCountdownConfig;
  stage?: CustomStageConfig;
  slides?: { items: StudioSlide[]; auto: boolean };
};

export type ProjectorRundown = {
  dayStart: number;
  currentIndex: number | null;
  complete: boolean;
  slots: { item: ProgramItem; visual: RundownVisual | null }[];
};

export function scheduleMinute(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function scheduledPlayback(plan: ProjectorRundown, now: number, rehearsal: boolean) {
  const minute = Math.floor((now - plan.dayStart) / 60_000);
  if (minute < 0 || (!rehearsal && (minute >= 1440 || plan.complete))) return null;
  const previous = rehearsal ? -1 : plan.currentIndex ?? -1;
  const index = plan.slots.reduce((last, slot, i) => scheduleMinute(slot.item.time) <= minute ? i : last, -1);
  if (index <= previous) return null;

  let visualIndex = index;
  while (visualIndex > previous && !plan.slots[visualIndex].visual) visualIndex--;
  const visualSlot = visualIndex > previous ? plan.slots[visualIndex] : null;
  return {
    slot: plan.slots[index],
    next: plan.slots[index + 1]?.item ?? null,
    visual: visualSlot?.visual ?? null,
    startedAt: plan.dayStart + scheduleMinute(plan.slots[index].item.time) * 60_000,
    visualStartedAt: visualSlot ? plan.dayStart + scheduleMinute(visualSlot.item.time) * 60_000 : null,
  };
}
