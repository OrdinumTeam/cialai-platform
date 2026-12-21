// SPDX-License-Identifier: Apache-2.0
// Contas puras da faixa de abas do computador: título, agente, estado e
// navegação. Sem runtime, sem DOM e sem relógio, para o teste exercer só a
// regra. A faixa, o menu do mais e os atalhos leem daqui.
//
// O título nunca decide estado, cor nem ícone: ele é texto que qualquer
// programa escreve. O estado vem de `terminalState`, pela ordem de urgência.

import { cleanTitle } from './session-store.js';
import { terminalState } from './session-terminals.js';

// Agentes que a faixa sabe desenhar. O resto é terminal comum.
export const TAB_AGENTS = Object.freeze(['claude', 'codex']);

function kindOf(name) {
  const text = String(name || '');
  if (/claude/i.test(text)) return 'claude';
  if (/codex/i.test(text)) return 'codex';
  return null;
}

// Agente da aba, como `claude` ou `codex`. Vale o que roda agora, pela última
// medida. Antes da primeira medida vale o pedido na criação da aba ou o que
// a retomada guardou, para a aba nova já nascer com o ícone certo.
export function tabAgentKind(terminal) {
  if (!terminal) return null;
  const activity = terminal.activity;
  if (activity) return kindOf(activity.foreground?.agent || activity.agent);
  return kindOf(terminal.agent?.kind) || kindOf(terminal.saved?.resume?.agent);
}

// Uso do plano da IA na aba, ABA-22: a janela principal da conta do agente
// que roda nela, o mesmo número do card. Recebe o plano já montado por
// `sessionPlan` e devolve o percentual inteiro, de 0 a 100, e se a leitura
// está velha; nulo sem agente rodando ou sem leitura. O inteiro é também a
// chave de redesenho: a aba só redesenha quando ele muda.
export function tabUsage(terminal, plan) {
  if (!terminal || terminal.status !== 'running' || !terminal.activity?.agent) return null;
  const window = plan?.windows?.[0];
  const percent = Number(window?.percent);
  if (!Number.isFinite(percent)) return null;
  return { percent: Math.min(100, Math.max(0, Math.round(percent))), stale: Boolean(plan.stale) };
}

// Título que um programa escreveu por OSC 0 ou 2, limpo para a aba. O glifo
// de progresso que o agente anima no começo sai, senão cada quadro da
// animação viraria um título novo e redesenharia a aba.
export function agentTitleText(value) {
  if (typeof value !== 'string') return '';
  return cleanTitle(value.replace(/^[^\p{L}\p{N}]+/u, ''));
}

function folderName(path) {
  const parts = String(path || '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || '';
}

// Título da aba, nesta ordem: o nome dado pela pessoa, o título escrito pelo
// agente, a primeira mensagem, o nome do agente e o nome da pasta. O título do
// agente e a primeira mensagem só valem enquanto há agente na aba.
// `agentLabel` traduz `claude` e `codex` no nome que a interface mostra.
export function tabTitle(terminal, { cwd = '', agentLabel = (kind) => kind } = {}) {
  if (!terminal) return '';
  if (terminal.customTitle && terminal.title) return terminal.title;
  const kind = tabAgentKind(terminal);
  if (kind) {
    const written = agentTitleText(terminal.agentTitle);
    if (written) return written;
    const first = cleanTitle(terminal.firstMessage);
    if (first) return first;
    return agentLabel(kind);
  }
  return folderName(terminal.activity?.shellCwd) || folderName(cwd);
}

// Marca visual de cada estado de urgência, pela ABA-17 da 0.8.1: a forma diz
// o estado e a cor é sempre a da sessão. O arco corre pela borda no trabalho;
// exclamação, check e x ficam parados. Ocioso não mostra nada.
const STATE_MARKS = Object.freeze({
  approval: { tone: 'session', mark: 'exclaim', pulse: false },
  error: { tone: 'session', mark: 'cross', pulse: false },
  working: { tone: 'session', mark: 'arc', pulse: false },
  running: { tone: 'session', mark: 'arc', pulse: false },
  fresh: { tone: 'session', mark: 'check', pulse: false },
  idle: { tone: 'none', mark: null, pulse: false },
});

export function tabStateMark(state) {
  return STATE_MARKS[state] || STATE_MARKS.idle;
}

// Estado de um terminal, pela ordem de urgência, e a marca que ele desenha.
export function tabState(terminal) {
  const state = terminalState(terminal);
  return { state, ...tabStateMark(state) };
}

// A aba vizinha, com volta ao começo e ao fim. Devolve a tag ou null.
export function stepTab(terminals, activeId, delta) {
  const list = Array.isArray(terminals) ? terminals : [];
  if (list.length < 2 || !Number.isInteger(delta) || !delta) return null;
  const index = Math.max(0, list.findIndex((terminal) => terminal.id === activeId));
  const next = ((index + delta) % list.length + list.length) % list.length;
  return list[next].id === activeId ? null : list[next].id;
}

// A aba na posição `number`, contada a partir de 1. O 9 vale a última, como
// nos navegadores. Devolve a tag ou null.
export function tabByNumber(terminals, number) {
  const list = Array.isArray(terminals) ? terminals : [];
  if (!Number.isInteger(number) || number < 1 || number > 9 || !list.length) return null;
  if (number === 9) return list[list.length - 1].id;
  return list[number - 1]?.id || null;
}

// A faixa aparece em toda sessão local, mesmo com um terminal só, com a aba
// única e o botão de mais ao lado, pela ABA-13 da 0.8.1. Sessão de um Broto
// tem um terminal só e não abre aba.
export function showTabStrip(session) {
  return Boolean(session) && !session.deviceId;
}

// Destino de soltar uma aba arrastada: o índice final na fileira, a partir
// de 0, conforme a metade da aba sob o cursor. `null` quando nada muda.
export function dropIndex(order, draggedId, targetId, after) {
  const list = Array.isArray(order) ? order : [];
  const from = list.indexOf(draggedId);
  const target = list.indexOf(targetId);
  if (from < 0 || target < 0 || draggedId === targetId) return null;
  let to = target + (after ? 1 : 0);
  if (from < to) to -= 1;
  return to === from ? null : to;
}

function folderKey(path) {
  return String(path || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

// Sessão local aberta exatamente nesta pasta, ou null. Pedir sessão nova nela
// oferece abrir como aba. Subpasta não conta, e sessão de Broto nunca recebe
// aba.
export function folderSession(sessions, path) {
  const target = folderKey(path);
  if (!target) return null;
  return (sessions || []).find((session) => session && !session.deviceId && folderKey(session.cwd) === target) || null;
}

// Número do atalho de uma aba, de 1 a 8 pela posição, e o 9 vale a última,
// como em `tabByNumber`. Null para as que não têm número.
export function tabNumber(index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count) return null;
  if (index < 8) return index + 1;
  return index === count - 1 ? 9 : null;
}

// O que fechar uma aba faz: `session` na última aba, que fecha a sessão pela
// confirmação de sempre; `confirm` com processo em primeiro plano; `close`
// direto no resto, e a aba pode voltar pela pilha.
export function closeTabDecision(session, terminal) {
  const count = Array.isArray(session?.terminals) ? session.terminals.length : 1;
  if (count <= 1) return 'session';
  if (terminal?.status === 'running' && terminal.activity?.foreground) return 'confirm';
  return 'close';
}

// Reiniciar um terminal: `confirm` com processo em primeiro plano, como o
// fechar; `restart` direto com o shell no prompt.
export function restartDecision(terminal) {
  return terminal?.status === 'running' && terminal.activity?.foreground ? 'confirm' : 'restart';
}

// Eventos que redesenham a faixa inteira: só `terminals` da própria sessão,
// que é abrir, fechar, renomear, reordenar e trocar a ativa. A saída de um
// terminal chega como `terminal`, que é da aba, e `activity`, que é do card e
// do cabeçalho; a faixa não escuta nenhum dos dois. No formato de
// `card-watch.js`.
export function stripEvents(sessionId) {
  return (event) => (event?.type === 'terminals' && (!event.id || event.id === sessionId) ? 'always' : false);
}
