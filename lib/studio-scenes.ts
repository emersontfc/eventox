import { galaScenes } from './gala-scenes';
import { customCountdownScene, customStageScene } from './studio-custom-scenes';

export const standardStudioScenes = [
  { id: customCountdownScene, title: 'Contagem Drama / Palco', desc: 'Cronómetro personalizável para estreia', duration: 180, icon: '⏱️' },
  { id: customStageScene, title: 'Cena Personalizável', desc: 'Textos, imagem, cores e animações', duration: 20, icon: '🎨' },
  { id: 'welcome', title: 'Boas-vindas', desc: 'Abertura oficial e anfitrião', duration: 15, icon: '✦' },
  { id: 'countdown', title: 'Contagem Regressiva', desc: 'Cronómetro oficial da noite', duration: 15, icon: '⏳' },
  { id: 'arrivals', title: 'Chegadas Recentes', desc: 'Acolhimento aos convidados', duration: 15, icon: '✨' },
  { id: 'schedule', title: 'Programa do Evento', desc: 'Momentos publicados no convite', duration: 15, icon: '📋' },
  { id: 'gallery_mural', title: 'Galeria Live', desc: 'Fotos e vídeos aprovados', duration: 15, icon: '📷' },
  { id: 'quiz', title: 'Quiz Live Interativo', desc: 'Competição Kahoot com PIN e pódio', duration: 20, icon: '🎮' },
  { id: 'poll', title: 'Votação', desc: 'Pergunta, opções e resultados', duration: 15, icon: '📊' },
  { id: 'wordcloud', title: 'Nuvem de Palavras', desc: 'Palavras enviadas pelo público', duration: 15, icon: '☁️' },
  { id: 'tribute', title: 'Avisos da organização', desc: 'Informações para os convidados', duration: 15, icon: '📣' },
  { id: 'fun_quote', title: 'Palavras para esta noite', desc: 'Citação para apresentar aos convidados', duration: 15, icon: '❝' },
  { id: 'gratitude', title: 'Agradecimento e encerramento', desc: 'Mensagem de despedida aos convidados', duration: 15, icon: '✦' },
] as const;

export const studioScenes = [...galaScenes, ...standardStudioScenes] as const;
