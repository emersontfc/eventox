import { canOpenMcPanel, hasPermission } from './permissions';

export const organizerSectionPermissions: Record<string, string> = {
  guests: 'guests:view',
  invitations: 'guests:invite',
  reception: 'guests:checkin',
  program: 'event:manage',
  mc: 'mc:view',
  moderation: 'gallery:moderate',
  tables: 'tables:view',
  studio: 'screen:control',
  screen: 'screen:control',
  templates: 'event:manage',
  menu: 'hospitality:view',
  orders: 'hospitality:view',
  playlist: 'playlist:view',
  committee: 'committee:view',
  team: 'team:view',
  settings: 'event:manage',
};

export function canOpenOrganizerSection(section: string, role: string, permissions: string[]) {
  if (section === 'overview' || section === 'account') return true;
  if (section === 'mc') return canOpenMcPanel(role, permissions);
  return Object.hasOwn(organizerSectionPermissions, section) &&
    hasPermission(role, permissions, organizerSectionPermissions[section]);
}
