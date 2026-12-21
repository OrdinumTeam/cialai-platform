// SPDX-License-Identifier: Apache-2.0
// Provedores de itens da paleta de comandos. Uma view registra uma funcao
// que devolve itens enquanto esta montada, como as sessoes do estudio de
// terminais, e a paleta os junta aos itens fixos ao abrir. Cada item segue
// o formato dos fixos: id, kind, label, hint, icon, shortcut e run. Um item
// pode trazer `glyph`, um elemento pronto no lugar do icone, e `className` e
// `style` para a linha, como as sessoes, que aparecem no proprio tom.
// `urgency`, um numero, ordena o item com a busca vazia, pela ABA-19 da 0.8.1.

const providers = new Set();

export function registerPaletteProvider(provider) {
  providers.add(provider);
  return () => providers.delete(provider);
}

export function collectPaletteItems() {
  const items = [];
  providers.forEach((provider) => {
    try {
      const result = provider();
      if (Array.isArray(result)) items.push(...result.filter(Boolean));
    } catch (error) {
      console.error('[palette]', error);
    }
  });
  return items;
}

// Ordem da paleta com a busca vazia: os itens com `urgency` trocam de lugar
// entre si, do mais urgente para o menos, e os outros ficam onde estavam. As
// sessoes vem na ordem de urgencia dos chips sem sair do meio dos comandos.
// Empate fica na ordem de antes.
export function emptyQueryOrder(items) {
  const list = Array.isArray(items) ? items : [];
  const slots = [];
  list.forEach((item, index) => { if (Number.isFinite(item?.urgency)) slots.push(index); });
  if (slots.length < 2) return list;
  const ranked = slots.map((slot) => ({ item: list[slot], slot })).sort((a, b) => a.item.urgency - b.item.urgency || a.slot - b.slot);
  const result = list.slice();
  slots.forEach((slot, index) => { result[slot] = ranked[index].item; });
  return result;
}
