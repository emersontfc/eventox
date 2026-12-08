import { liveCameraScene } from './live-camera';
import { tableSpotlightScene } from './table-spotlight';
import { customCountdownScene, customStageScene } from './studio-custom-scenes';

export const galaScenes = [
  {
    id: 'gala_entrada',
    title: 'Entrada solene',
    desc: 'Recebamos o formando com uma salva de palmas.',
    icon: '✦',
    sound: 'fanfare',
  },
  {
    id: 'gala_brinde',
    title: 'Brinde de celebração',
    desc: 'Celebremos juntos esta conquista.',
    icon: '🥂',
    sound: 'reveal',
  },
  {
    id: 'gala_fotos',
    title: 'Sessão de fotografias',
    desc: 'Sigam as indicações da equipa de fotografia.',
    icon: '📷',
    sound: 'photo',
  },
  {
    id: 'gala_servico',
    title: 'Pausa para o serviço',
    desc: 'A equipa vai servir as mesas. Podem permanecer nos vossos lugares.',
    icon: '🍽️',
    sound: 'service',
  },
  {
    id: 'gala_foto_grupo',
    title: 'Fotografia de grupo',
    desc: 'Reúnam-se para a fotografia e sigam as indicações da equipa.',
    icon: '📸',
    sound: 'photo',
  },
  {
    id: 'gala_presentes',
    title: 'Hora dos presentes',
    desc: 'Quem quiser entregar um presente pode seguir as indicações da equipa.',
    icon: '🎁',
    sound: 'gifts',
  },
  {
    id: 'gala_fogos',
    title: 'Fogos de artifício',
    desc: 'Vamos para o exterior. Sigam as indicações da equipa.',
    icon: '🎆',
    sound: 'outdoors',
  },
  {
    id: 'gala_regresso',
    title: 'De volta ao salão',
    desc: 'Podem regressar às mesas. O programa continua dentro de instantes.',
    icon: '↩',
    sound: 'return',
  },
] as const;

export type GalaScene = typeof galaScenes[number];

export function getGalaScene(id: string | null | undefined) {
  return galaScenes.find(scene => scene.id === id);
}

export function isManualScreenScene(id: string | null | undefined) {
  return id === liveCameraScene || id === tableSpotlightScene || id === customCountdownScene || id === customStageScene || id === 'quiz' || id === 'slides' || id === 'wordcloud' || id === 'poll' || !!getGalaScene(id);
}

export function galaSceneMessage(scene: GalaScene, hostName: string) {
  const name = hostName.trim();
  if (name && scene.id === 'gala_entrada') return `Recebamos ${name} com uma salva de palmas.`;
  if (name && scene.id === 'gala_brinde') return `Celebremos esta conquista com ${name}.`;
  return scene.desc;
}
