// SPDX-License-Identifier: Apache-2.0
// Comandos de aba da sessão selecionada, os mesmos para o teclado do estúdio,
// o menu nativo do macOS e a paleta: aba seguinte e anterior, aba por número
// e reabrir a última aba fechada. Trocar de aba leva o elemento do xterm de
// um host para o outro pelo runtime, sem recriar nada.
//
// O teclado vai para o terminal que fica à vista, como no clique na aba.

import { activateTerminal, focusSelected, getState, reopenClosedTerminal } from './runtime.js';
import { sessionTerminals } from './session-terminals.js';
import { stepTab, tabByNumber } from './terminal-tabs.js';

// Aba que a ação escolhe na sessão, ou null. `action` é `next`, `previous` ou
// `{ number }`.
export function tabTarget(session, action) {
  if (!session || session.deviceId) return null;
  const terminals = sessionTerminals(session);
  if (action === 'next') return stepTab(terminals, session.activeTerminalId, 1);
  if (action === 'previous') return stepTab(terminals, session.activeTerminalId, -1);
  if (action && Number.isInteger(action.number)) return tabByNumber(terminals, action.number);
  return null;
}

// Roda a ação na sessão selecionada. Devolve verdadeiro quando algo mudou.
export function runTabCommand(action) {
  const session = getState().selected;
  if (!session || session.deviceId) return false;
  if (action === 'reopen') {
    const tag = reopenClosedTerminal(session.id);
    if (tag) setTimeout(focusSelected, 30);
    return Boolean(tag);
  }
  const tag = tabTarget(session, action);
  if (!tag || tag === session.activeTerminalId) return false;
  activateTerminal(tag);
  focusSelected();
  return true;
}
