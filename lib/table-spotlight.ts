export const tableSpotlightScene = 'mesa_no_ar';

export type SpotlightTable = { id: number; name: string };

export type TableSpotlight = {
  id: string;
  table: SpotlightTable;
  prompt: string;
};

export const tableSpotlightPrompts = [
  'Qual foi a frase que mais ouviram durante o curso?',
  'Que palavra resume esta noite para a vossa mesa?',
  'Que nome dariam a um filme sobre esta noite?',
];
