export const galaScenes = [
  {
    id: 'gala_entrada',
    title: 'Entrada solene',
    desc: 'Recebamos o formando com uma salva de palmas.',
    icon: '✦',
  },
  {
    id: 'gala_brinde',
    title: 'Brinde de honra',
    desc: 'Ergamos os copos ao formando.',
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

export function galaSceneMessage(scene: GalaScene, hostName: string) {
  const name = hostName.trim();
  if (name && scene.id === 'gala_entrada') return `Recebamos ${name} com uma salva de palmas.`;
  if (name && scene.id === 'gala_brinde') return `Ergamos os copos em homenagem a ${name}.`;
  return scene.desc;
}
