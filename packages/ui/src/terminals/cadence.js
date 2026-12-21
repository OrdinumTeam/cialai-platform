// SPDX-License-Identifier: Apache-2.0
// Ritmo das amostras do computador. Com a seção à vista, métricas a cada 2 s;
// em segundo plano, um tique a cada 6 s. Sem tecla, clique, rolagem nem saída
// de terminal por um minuto, o app entra em modo ocioso e espaça as amostras;
// o primeiro sinal de atividade volta ao ritmo normal na hora.
//
// O fim do turno do agente não atrasa: o agente escreve no terminal enquanto
// trabalha, então o turno termina com o app fora do modo ocioso, e a mudança
// de turno que o Rust publica também acorda o ritmo. O fim do processo chega
// por evento e nunca dependeu deste ritmo.

import { SAMPLE_MAX_AGE_MS } from './activity-state.js';

export const METRICS_VISIBLE_MS = 2000;
export const METRICS_HIDDEN_MS = 6000;
export const IDLE_AFTER_MS = 60_000;
// Abaixo da validade da amostra, para um card que anima por CPU alta continuar
// com a amostra fresca entre uma leitura e outra.
export const METRICS_IDLE_MS = 10_000;
export const USAGE_MS = 5000;
export const USAGE_IDLE_MS = 60_000;
export const SESSIONS_POLL_MS = 3000;
export const SESSIONS_IDLE_MS = 10_000;
// Folga entre o intervalo ocioso e a validade da amostra: a chamada ao Rust e
// o tique do relógio cabem nela.
export const IDLE_FRESHNESS_MARGIN_MS = SAMPLE_MAX_AGE_MS - METRICS_IDLE_MS;

export function isIdle(lastActivityAt, now) {
  return now - lastActivityAt >= IDLE_AFTER_MS;
}

// Estar à vista pede interação recente, pela ABA-18 da 0.8.1: tecla, clique,
// toque, rolagem ou foco na janela nos últimos 180 s. Saída de terminal não
// conta, porque a janela aberta com a pessoa longe da mesa não é leitura. Um
// relógio que voltou não tira ninguém da vista.
export const VIEW_INTERACTION_MS = 180_000;

export function recentlyInteracted(lastInteractionAt, now) {
  return now - lastInteractionAt < VIEW_INTERACTION_MS;
}

export function metricsDelay({ visible, idle }) {
  if (!visible) return METRICS_HIDDEN_MS;
  return idle ? METRICS_IDLE_MS : METRICS_VISIBLE_MS;
}

export function usageDue({ usageAt, now, idle }) {
  return now - usageAt > (idle ? USAGE_IDLE_MS : USAGE_MS);
}

export function sessionsPollDue({ polledAt, now, idle }) {
  return !idle || now - polledAt >= SESSIONS_IDLE_MS;
}
