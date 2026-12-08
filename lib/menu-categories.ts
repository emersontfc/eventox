export const menuGroups = [
  { id: 'comidas', label: 'Comidas' },
  { id: 'bebidas', label: 'Bebidas e bar' },
] as const;

export type MenuGroup = typeof menuGroups[number]['id'];

export const menuCategories = [
  { id: 'entrada', group: 'comidas', label: 'Entradas', example: 'Ex.: Salada de abacate' },
  { id: 'prato_principal', group: 'comidas', label: 'Pratos principais', example: 'Ex.: Frango grelhado com arroz' },
  { id: 'salgado', group: 'comidas', label: 'Salgados', example: 'Ex.: Chamuças de frango' },
  { id: 'doce', group: 'comidas', label: 'Doces', example: 'Ex.: Tarte de maracujá' },
  { id: 'bebida', group: 'bebidas', label: 'Bebidas', example: 'Ex.: Sumo de manga' },
  { id: 'cocktails', group: 'bebidas', label: 'Cocktails', example: 'Ex.: Mojito de maracujá' },
  { id: 'bar', group: 'bebidas', label: 'Bar e álcool', example: 'Ex.: Vinho tinto' },
] as const;

type BaseMenuCategory = typeof menuCategories[number]['id'];
export type CustomMenuSection = { id: `secao-${number}`; group: MenuGroup; label: string; example: string };
export type MenuCategory = BaseMenuCategory | CustomMenuSection['id'];
export type EffectiveMenuSection = { id: MenuCategory; group: MenuGroup; label: string; example: string };


const storedCategories: Record<string, BaseMenuCategory> = {
  entrada: 'entrada', prato_principal: 'prato_principal', comida: 'prato_principal',
  salgado: 'salgado', lanche: 'salgado', doce: 'doce', sobremesa: 'doce',
  bebida: 'bebida', cocktails: 'cocktails', bar: 'bar',
};

export function menuCategoryId(
  category: string,
  sections: ReadonlyArray<{ id: string }> = []
): MenuCategory | undefined {
  return Object.hasOwn(storedCategories, category) ? storedCategories[category] :
    (sections.find(section => section.id === category)?.id as MenuCategory | undefined);
}

export function menuCategory(
  category: string,
  sections: ReadonlyArray<EffectiveMenuSection> = []
) {
  const id = menuCategoryId(category, sections) ?? 'prato_principal';
  return [...sections, ...menuCategories].find(option => option.id === id) ?? menuCategories[1];
}

export const emptyMenuSections: CustomMenuSection[] = [];
