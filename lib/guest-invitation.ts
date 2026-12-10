import type { CustomMenuSection } from './menu-categories';
import type { ProgramItem } from './event-program';
import type { PublicLiveProgram } from './live-program';

export type GuestInvitationData = {
  title: string;
  hostName: string;
  venue: string;
  coverTheme: string;
  startsAt: string | null;
  opensAt: string | null;
  dayOpen: boolean;
  eventSlug: string | null;
  photoAlbumUrl: string | null;
  programVisible: boolean;
  menuVisible: boolean;
  liveProgram: PublicLiveProgram | null;
  members: {
    index: number;
    name: string;
    status: string;
    seat: { tableName: string; tableNumber: number; number: number } | null;
  }[];
  program: ProgramItem[];
  menuSections: CustomMenuSection[];
  menu: { id: number; name: string; description: string; category: string; unit: string }[];
};

export const INVITE_TIME_ZONE = 'Africa/Maputo';
const eventCalendarDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: INVITE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function invitationStart(eventDate: string) {
  const date = eventDate.trim();
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(date);
  return new Date(local ? `${date}+02:00` : date);
}

export function hasEventStarted(eventDate: string, now = Date.now()) {
  return now >= invitationStart(eventDate).getTime();
}

export function invitationDates(eventDate: string, now = Date.now()) {
  const start = invitationStart(eventDate);
  if (!Number.isFinite(start.getTime())) return { startsAt: null, opensAt: null, dayOpen: false };

  const isoDate = eventCalendarDate.format(start);
  const opens = new Date(`${isoDate}T00:00:00+02:00`);
  return { startsAt: start.toISOString(), opensAt: opens.toISOString(), dayOpen: now >= opens.getTime() };
}
