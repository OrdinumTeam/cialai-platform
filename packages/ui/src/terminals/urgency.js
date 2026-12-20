// SPDX-License-Identifier: Apache-2.0
// Ordem de urgência dos terminais de uma sessão. Uma sessão com várias abas
// mostra o terminal mais urgente: card, chips, sino, Barra de IA e o retrato
// do celular passam todos por aqui, então apontam o mesmo terminal.
//
// A conta é pura e só olha estado observado: o turno do agente, o sinal de
// atenção, o estado do shell e o processo em primeiro plano. O título de um
// terminal nunca entra, porque qualquer programa escreve o título que quiser.

// Da mais urgente para a menos urgente.
export const URGENCY_STATES = Object.freeze(['approval', 'error', 'working', 'running', 'fresh', 'idle']);

// `turn` é o estado do turno do agente, `attention` o tipo do sinal de
// atenção pendente, `foreground` o processo em primeiro plano e `seen` diz se
// a resposta entregue pelo agente já foi vista. `requested` diz que o fim foi
// pedido por alguém, aqui ou em outro cliente: fechar não é falha.
export function terminalUrgency({ turn = null, attention = null, status = null, exitCode = null, foreground = null, seen = false, requested = false } = {}) {
  if (turn === 'waiting') return 'approval';
  if (attention === 'error' || status === 'error' || (status === 'exited' && !requested && exitCode != null && exitCode !== 0)) return 'error';
  if (turn === 'busy') return 'working';
  if (foreground && !foreground.agent && !foreground.stopped) return 'running';
  if (attention) return 'fresh';
  if (turn === 'done' && !seen) return 'fresh';
  return 'idle';
}

export function urgencyRank(state) {
  const index = URGENCY_STATES.indexOf(state);
  return index < 0 ? URGENCY_STATES.length : index;
}

// `entries` vem na ordem das abas, cada uma com `id` e `state`. Empate fica
// com a aba ativa e, sem ela no empate, com a primeira da fileira.
export function mostUrgent(entries, activeId = null) {
  let best = null;
  let bestRank = Infinity;
  for (const entry of entries || []) {
    const rank = urgencyRank(entry.state);
    if (rank < bestRank || (rank === bestRank && entry.id === activeId && best?.id !== activeId)) {
      best = entry;
      bestRank = rank;
    }
  }
  return best;
}
