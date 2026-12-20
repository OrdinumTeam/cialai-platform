// SPDX-License-Identifier: Apache-2.0
// Quem redesenha quando, para o card de sessão, o chip e a pílula de aba.
// Sem React e sem DOM: recebe o `subscribe` do runtime e devolve a função que
// desliga, o que deixa a conta de redesenhos testável em Node.
//
// - O chip e a pílula assinam só o evento `terminal` da própria tag, e só
//   redesenham quando o texto do que mostram muda. A saída de uma aba não
//   redesenha os outros chips nem o card vizinho.
// - O card assina `sessions`, `terminals` e `activity` da própria sessão. Com
//   um terminal, redesenha em todo evento, como sempre. Com vários, o
//   `activity` só redesenha quando o resumo que o card mostra mudou.

const CARD_EVENTS = new Set(['activity', 'sessions', 'terminals']);

// `matches(event)` devolve `false` para ignorar, `'always'` para redesenhar e
// `'compare'` para redesenhar só quando `shown()` difere de `rendered()`.
export function watchShown({ subscribe, matches, shown, rendered, redraw }) {
  return subscribe((event) => {
    const verdict = matches(event);
    if (!verdict) return;
    if (verdict === 'compare' && shown() === rendered()) return;
    redraw();
  });
}

export function terminalEvents(tag) {
  return (event) => (event?.type === 'terminal' && event.id === tag ? 'compare' : false);
}

// `multi()` é lido a cada evento: a sessão ganha e perde abas sem remontar o
// card.
export function cardEvents(sessionId, multi) {
  return (event) => {
    if (!event || !CARD_EVENTS.has(event.type)) return false;
    if (event.id && event.id !== sessionId) return false;
    if (event.type === 'activity' && multi()) return 'compare';
    return 'always';
  };
}
