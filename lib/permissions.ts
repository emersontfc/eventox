export type EventRole =
  | 'proprietario'
  | 'coorganizador'
  | 'recepcao'
  | 'catering'
  | 'mestre_cerimonias'
  | 'audiovisual'
  | 'fotografia'
  | 'comissao';

export interface RoleDefinition {
  id: EventRole;
  label: string;
  description: string;
  badgeColor: string;
  defaultPermissions: string[];
}

export const ROLE_DEFINITIONS: Record<EventRole, RoleDefinition> = {
  proprietario: {
    id: 'proprietario',
    label: 'Proprietário',
    description: 'Acesso total e irrestrito ao evento, configurações avançadas e gestão da equipa.',
    badgeColor: '#b4833e',
    defaultPermissions: ['*'],
  },
  coorganizador: {
    id: 'coorganizador',
    label: 'Coorganizador',
    description: 'Gestão completa do evento, módulos operacionais e equipa (exceto eliminação do evento).',
    badgeColor: '#7b2e47',
    defaultPermissions: [
      'event:manage',
      'team:view',
      'team:invite',
      'guests:*',
      'tables:*',
      'hospitality:*',
      'screen:*',
      'games:*',
      'playlist:*',
      'committee:*',
      'gallery:*',
      'media:*',
      'quotes:*',
      'messages:*',
      'audit:view',
    ],
  },
  recepcao: {
    id: 'recepcao',
    label: 'Recepção & Protocolo',
    description: 'Check-in de convidados, atribuição e consulta de mesas e emissão de boas-vindas.',
    badgeColor: '#2b7a48',
    defaultPermissions: [
      'guests:view',
      'guests:create',
      'guests:edit',
      'guests:checkin',
      'guests:rsvp',
      'tables:view',
      'screen:arrivals',
      'screen:messages:create',
    ],
  },
  catering: {
    id: 'catering',
    label: 'Catering & Bar',
    description: 'Controlo do cardápio, stock de bebidas e registo de comandas por mesa.',
    badgeColor: '#9c602a',
    defaultPermissions: [
      'hospitality:view',
      'hospitality:order:create',
      'hospitality:order:update',
      'hospitality:stock:update',
      'hospitality:menu:manage',
      'tables:view',
      'guests:view',
    ],
  },
  mestre_cerimonias: {
    id: 'mestre_cerimonias',
    label: 'Mestre de cerimónias',
    description: 'Consulta o programa ao vivo, as instruções e as brincadeiras da gala.',
    badgeColor: '#7548a1',
    defaultPermissions: ['program:view', 'mc:view'],
  },
  audiovisual: {
    id: 'audiovisual',
    label: 'Audiovisual (Ecrã & Som)',
    description: 'Operação da tela ao vivo, rotação de cenas, aprovação de mensagens, quiz live e playlist.',
    badgeColor: '#30588c',
    defaultPermissions: [
      'screen:*',
      'screen:view',
      'screen:control',
      'screen:design',
      'screen:messages:*',
      'screen:messages:view',
      'screen:messages:moderate',
      'screen:scenes:manage',
      'games:*',
      'games:manage',
      'games:host',
      'messages:moderate',
      'playlist:view',
      'playlist:control',
      'quotes:manage',
      'gallery:view',
      'media:manage',
    ],
  },
  fotografia: {
    id: 'fotografia',
    label: 'Fotografia & Vídeo',
    description: 'Moderação da galeria compartilhada, upload em alta resolução e fotos no ecrã.',
    badgeColor: '#6e3c8c',
    defaultPermissions: [
      'gallery:view',
      'gallery:upload',
      'gallery:moderate',
      'screen:gallery',
      'media:manage',
    ],
  },
  comissao: {
    id: 'comissao',
    label: 'Membro da Comissão',
    description: 'Consulta do programa, execução de tarefas organizacionais e lista de convidados.',
    badgeColor: '#4f4449',
    defaultPermissions: [
      'committee:view',
      'committee:tasks:update',
      'guests:view',
      'tables:view',
      'playlist:view',
      'gallery:view',
    ],
  },
};

export const optionalTeamAccess = [
  { id: 'program:view', label: 'Consultar o programa ao vivo' },
  { id: 'mc:view', label: 'Consultar instruções e brincadeiras do MC' },
  { id: 'mc:manage', label: 'Editar instruções e brincadeiras do MC' },
  { id: 'guests:view', label: 'Consultar convidados' },
  { id: 'guests:invite', label: 'Gerir convites digitais dos convidados' },
  { id: 'guests:checkin', label: 'Registar entradas e consultar convidados e mesas' },
  { id: 'tables:view', label: 'Consultar mesas e lugares' },
  { id: 'hospitality:view', label: 'Consultar cardápio e pedidos' },
  { id: 'hospitality:menu:manage', label: 'Consultar e editar cardápio e secções' },
  { id: 'playlist:view', label: 'Consultar a playlist' },
  { id: 'playlist:control', label: 'Gerir músicas e playlist' },
  { id: 'screen:control', label: 'Operar o Estúdio Live' },
  { id: 'games:host', label: 'Operar quiz e votações (requer Estúdio Live)' },
  { id: 'gallery:moderate', label: 'Moderar galeria e mural' },
  { id: 'committee:view', label: 'Consultar comissão e tarefas' },
  { id: 'committee:tasks:update', label: 'Atualizar tarefas da comissão' },
] as const;

export function parseOptionalTeamAccess(input: unknown, retained: string[] = []): string[] | null {
  if (!Array.isArray(input) || input.length > 100 ||
    !input.every(value => typeof value === 'string' && (retained.includes(value) || optionalTeamAccess.some(access => access.id === value)))) {
    return null;
  }
  const access = new Set<string>(input);
  if (access.has('guests:checkin')) {
    access.add('guests:view');
    access.add('tables:view');
  }
  if (access.has('hospitality:menu:manage')) access.add('hospitality:view');
  if (access.has('playlist:control')) access.add('playlist:view');
  if (access.has('committee:tasks:update')) access.add('committee:view');
  return [...access];
}

export function canEditMcBrief(role: string, permissions: string[]) {
  return hasPermission(role, permissions, 'event:manage') || hasPermission(role, permissions, 'mc:manage');
}

export function canOpenMcPanel(role: string, permissions: string[]) {
  return canEditMcBrief(role, permissions) || hasPermission(role, permissions, 'mc:view') ||
    hasPermission(role, permissions, 'program:view');
}

export const MODULE_ACTIONS = [
  { module: 'guests', label: 'Convidados & RSVP', actions: ['view', 'create', 'edit', 'delete', 'checkin', 'rsvp', 'invite'] },
  { module: 'tables', label: 'Mesas & Lugares', actions: ['view', 'create', 'edit', 'delete'] },
  { module: 'hospitality', label: 'Bar & Catering', actions: ['view', 'order', 'stock', 'menu:manage'] },
  { module: 'screen', label: 'Modo Ecrã / Eventox Live', actions: ['view', 'control', 'design', 'messages', 'scenes'] },
  { module: 'games', label: 'Jogos & Quiz Live', actions: ['manage', 'host'] },
  { module: 'playlist', label: 'Playlist & Som', actions: ['view', 'control'] },
  { module: 'gallery', label: 'Galeria & Fotos', actions: ['view', 'upload', 'moderate'] },
  { module: 'committee', label: 'Comissão & Tarefas', actions: ['view', 'edit', 'tasks'] },
  { module: 'team', label: 'Gestão da Equipa', actions: ['view', 'invite', 'manage'] },
];

export function hasPermission(
  role: string,
  customPermissions: string[] | string | undefined,
  requiredPermission: string
): boolean {
  if (role === 'proprietario') return true;

  // Parse permissions if string
  let perms: string[] = [];
  if (Array.isArray(customPermissions)) {
    perms = customPermissions;
  } else if (typeof customPermissions === 'string') {
    try {
      perms = JSON.parse(customPermissions);
    } catch {
      perms = [];
    }
  }

  // Combine custom perms and default role perms
  const roleDef = ROLE_DEFINITIONS[role as EventRole];
  const allPerms = new Set<string>([...perms, ...(roleDef?.defaultPermissions || [])]);

  // Global wildcard
  if (allPerms.has('*') || allPerms.has(requiredPermission)) return true;

  // Prefix checks:
  // e.g. required "screen:messages:view" matches "screen:*" or "screen:messages:*"
  // e.g. required "screen:messages" matches "screen:*" or "screen:messages:view" or "screen:messages:moderate"
  for (const perm of allPerms) {
    if (perm === '*') return true;
    if (perm.endsWith(':*')) {
      const prefix = perm.slice(0, -2);
      if (requiredPermission.startsWith(`${prefix}:`) || requiredPermission === prefix) return true;
    }
    // If requirement is a broader module/submodule like 'screen:messages' and user has 'screen:messages:moderate'
    if (perm.startsWith(`${requiredPermission}:`)) return true;
  }

  return false;
}
