// SPDX-License-Identifier: Apache-2.0
// Leitura da sessão e dos terminais dela, sem estado próprio. A sessão é a
// pasta e guarda uma lista ordenada de terminais; cada terminal tem a própria
// tag e, por ela, o próprio PTY, histórico, métricas e retomada.
//
// Duas perguntas cobrem quase toda a interface:
// - `activeTerminal(session)`: o terminal à vista na área central. Cabeçalho,
//   terminal, busca, soltar arquivo e explorador leem daqui.
// - `sessionSummary(session)`: o resumo que o card mostra, com o terminal mais
//   urgente e a soma de CPU e memória. Card, sino, avisos e retrato do celular
//   leem daqui.
//
// Um objeto sem a lista de terminais conta como sessão de um terminal só, ele
// mesmo. É o formato dos dados de teste e de quem ainda monta uma sessão à mão.

import { mostUrgent, terminalUrgency } from './urgency.js';

export function sessionTerminals(session) {
  if (!session) return [];
  return Array.isArray(session.terminals) ? session.terminals : [session];
}

export function activeTerminal(session) {
  if (!session) return null;
  const list = session.terminals;
  if (!Array.isArray(list)) return session;
  return list.find((terminal) => terminal.id === session.activeTerminalId) || list[0] || null;
}

// Marca da resposta entregue já vista: o início do turno, ou uma marca fixa
// quando o turno não diz quando começou.
export function turnMark(agentTurn) {
  return agentTurn ? (typeof agentTurn.sinceMs === 'number' ? agentTurn.sinceMs : 'seen') : null;
}

export function terminalState(terminal) {
  if (!terminal) return 'idle';
  const turn = terminal.agentTurn || null;
  return terminalUrgency({
    turn: turn?.state || null,
    attention: terminal.attention?.kind || null,
    status: terminal.status || null,
    exitCode: terminal.exitCode ?? null,
    requested: Boolean(terminal.exitRequested),
    foreground: terminal.activity?.foreground || null,
    seen: turn?.state === 'done' && terminal.turnSeen != null && terminal.turnSeen === turnMark(turn),
  });
}

// CPU e memória somam os terminais com medida disponível, com as mesmas
// regras do card: sem medida, nada; memória só quando passa de zero.
function summedMetrics(terminals) {
  let available = false;
  let cpu = null;
  let memory = null;
  let cores = null;
  for (const terminal of terminals) {
    const activity = terminal.activity;
    if (!activity?.available) continue;
    available = true;
    if (activity.cpu != null) cpu = (cpu ?? 0) + activity.cpu;
    if (activity.memory > 0) memory = (memory ?? 0) + activity.memory;
    // Os terminais de uma sessão são do mesmo computador.
    if (cores == null && activity.cores > 0) cores = activity.cores;
  }
  return { available, cpu, memory, cores };
}

// Dica do CPU e da memória do card, COR-5: o total em núcleos, que mostra o
// processo preso num núcleo que a porcentagem da máquina esconde, e, com
// várias abas, uma linha por aba com o que ela pesa.
export function metricsBreakdown(session, { title = (terminal) => terminal.id, cpu, cores, memory, labels }) {
  const lines = [];
  const summary = sessionSummary(session);
  if (summary.metrics.available && summary.metrics.cpu != null) {
    const shown = cpu(summary.metrics.cpu, summary.metrics.cores);
    lines.push(summary.metrics.cores > 0 ? `${labels.cpu} ${shown}, ${cores(summary.metrics.cpu)}` : `${labels.cpu} ${shown}`);
  }
  const terminals = sessionTerminals(session);
  if (terminals.length > 1) {
    for (const terminal of terminals) {
      const activity = terminal.activity;
      if (!activity?.available) continue;
      const parts = [];
      if (activity.cpu != null) parts.push(`${labels.cpu} ${cpu(activity.cpu, activity.cores)}`);
      if (activity.memory > 0) parts.push(`${labels.memory} ${memory(activity.memory)}`);
      if (parts.length) lines.push(`${title(terminal)}: ${parts.join(', ')}`);
    }
  }
  return lines.join('\n');
}

export function sessionSummary(session) {
  const terminals = sessionTerminals(session);
  const active = activeTerminal(session);
  const entries = terminals.map((terminal) => ({ id: terminal.id, terminal, state: terminalState(terminal) }));
  const urgent = mostUrgent(entries, active?.id ?? null);
  return {
    terminal: urgent?.terminal || active,
    state: urgent?.state || 'idle',
    count: terminals.length,
    metrics: summedMetrics(terminals),
  };
}
