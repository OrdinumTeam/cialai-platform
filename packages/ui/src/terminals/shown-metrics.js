// SPDX-License-Identifier: Apache-2.0
// O que o card mostra de uma amostra de métricas, como texto. O card só
// redesenha quando isto muda: o número cru de CPU e de memória muda em quase
// toda amostra, e o texto arredondado da tela quase nunca. Usa os mesmos
// formatadores do card, então a comparação é exatamente o que aparece.

import { fmtCpu, fmtMemory } from './files.js';

export function shownMetrics(activity) {
  if (!activity) return '';
  const cpu = activity.available && activity.cpu != null ? fmtCpu(activity.cpu, activity.cores) : '';
  const memory = activity.available && activity.memory > 0 ? fmtMemory(activity.memory) : '';
  return `${activity.available ? 1 : 0}|${cpu}|${memory}`;
}

// Ritmo do tempo decorrido no primeiro minuto, o mesmo das amostras com a
// janela à vista: o card sempre mostrou os segundos andando de dois em dois.
export const ELAPSED_SECONDS_STEP_MS = 2000;

// Quanto falta para o texto do tempo decorrido mudar. No primeiro minuto o
// card mostra segundos; depois, minutos, e o texto só vira na troca do minuto.
export function nextElapsedChangeMs(elapsedMs) {
  const ms = Math.max(0, Number(elapsedMs) || 0);
  if (ms < 60_000) return Math.min(ELAPSED_SECONDS_STEP_MS, 60_000 - ms);
  return 60_000 - (ms % 60_000);
}
