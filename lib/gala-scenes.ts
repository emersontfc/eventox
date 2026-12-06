export const galaScenes = [
  {
    id: 'gala_entrada',
    title: 'Entrada solene',
    desc: 'Recebamos os formandos com uma salva de palmas.',
    icon: '✦',
  },
  {
    id: 'gala_brinde',
    title: 'Brinde de honra',
    desc: 'Ergamos os copos aos formandos.',
    icon: '🥂',
  },
  {
    id: 'gala_fotos',
    title: 'Sessão de fotografias',
    desc: 'Sigam as indicações da equipa de fotografia.',
    icon: '📷',
  },
] as const;

export type GalaScene = typeof galaScenes[number];

export function getGalaScene(id: string | null | undefined) {
  return galaScenes.find(scene => scene.id === id);
}
