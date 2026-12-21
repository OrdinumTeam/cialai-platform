// SPDX-License-Identifier: Apache-2.0
// O app parado com muitas abas não trabalha, e abrir e fechar abas não
// acumula nada. Roda no build de produção, com o runtime de verdade e a ponte
// do Tauri de mentira de packages/ui/scripts/idle-tabs-bridge.js, e conta pelo
// CDP: layout, estilo, nós do DOM, ouvintes e chamadas ao Rust. Conta
// operações, nunca tempo de relógio, para não oscilar com a máquina.
import assert from 'node:assert/strict';
import { delta, readMetrics } from './measure-idle-tabs.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function counters(page) {
  return page.evaluate(() => ({
    calls: { ...window.__idleTabs.calls },
    callbacks: window.__idleTabs.callbacks.size,
    channels: window.__idleTabs.channels.size,
    xterms: document.querySelectorAll('.xterm').length,
    parked: document.querySelector('.terminais-parking')?.childElementCount ?? 0,
    animations: document.getAnimations().filter((animation) => animation.playState === 'running').length,
  }));
}

const called = (before, after, command) => (after.calls[command] || 0) - (before.calls[command] || 0);

async function cycleTabs(page, count) {
  for (let round = 0; round < count; round += 1) {
    const tabs = await page.locator('[data-terminal-tab]').count();
    await page.click('.terminais-termtabs__add');
    // `locator.waitFor` e não `waitForSelector`: o segundo devolve um
    // ElementHandle que o inspetor segura, e o menu fechado pareceria vazado.
    await page.locator('[role="menu"]').waitFor();
    await page.keyboard.press('t');
    await page.waitForFunction((expected) => document.querySelectorAll('[data-terminal-tab]').length === expected, tabs + 1);
    // Sempre um booleano: um elemento devolvido viraria um JSHandle preso.
    await page.waitForFunction(() => Boolean(document.querySelector('[data-terminal-tab].is-active .terminais-termtab__close')));
    await page.click('[data-terminal-tab].is-active .terminais-termtab__close');
    await page.waitForFunction((expected) => document.querySelectorAll('[data-terminal-tab]').length === expected, tabs);
  }
  // O último clique fica com o x de uma aba que já saiu; um clique no
  // terminal solta essa referência do navegador.
  await page.click('.terminais-terminal__host');
  await pause(500);
}

export async function checkIdleTabs(page, { sessions, tabs, idleMs = 6000 }) {
  const total = sessions * tabs;
  await page.waitForFunction((count) => window.__idleTabs?.channels.size === count
    && document.querySelectorAll('.xterm').length === count
    && (window.__idleTabs.calls.pty_metrics || 0) >= 1, total, { timeout: 60000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');

  // Parado: nenhum layout nem estilo, nenhuma animação, o DOM igual, e uma
  // leitura de métricas e da lista por ciclo, para todos os terminais juntos.
  // A espera deixa terminar as animações de entrada e a primeira amostra.
  await pause(4000);
  const quiet0 = await readMetrics(cdp);
  const idle0 = await counters(page);
  await pause(idleMs);
  const quiet1 = await readMetrics(cdp);
  const idle1 = await counters(page);
  const idle = delta(quiet0, quiet1);
  assert.equal(idle1.animations, 0, `${idle1.animations} animações rodando com tudo parado`);
  assert.ok(idle.LayoutCount <= 2, `${idle.LayoutCount} layouts em ${idleMs} ms parado`);
  assert.ok(idle.RecalcStyleCount <= 4, `${idle.RecalcStyleCount} recálculos de estilo em ${idleMs} ms parado`);
  assert.ok(Math.abs(idle.Nodes) <= 10, `nós do DOM variaram ${idle.Nodes} parado`);
  assert.ok(Math.abs(idle.JSEventListeners) <= 10, `ouvintes variaram ${idle.JSEventListeners} parado`);
  const ticks = Math.ceil(idleMs / 2000) + 1;
  for (const command of ['pty_metrics', 'pty_list']) {
    const count = called(idle0, idle1, command);
    assert.ok(count <= ticks, `${count} chamadas a ${command} em ${idleMs} ms com ${total} terminais: a leitura é uma por ciclo, não por terminal`);
  }
  for (const command of ['pty_attach', 'pty_spawn', 'pty_saved_history']) {
    assert.equal(called(idle0, idle1, command), 0, `${command} chamado com tudo parado`);
  }

  // Abrir e fechar abas: depois do aquecimento, mais ciclos não deixam nós,
  // ouvintes, callbacks do Tauri, canais, xterm nem terminais estacionados.
  await cycleTabs(page, 4);
  const warm = await readMetrics(cdp);
  const warmCounters = await counters(page);
  const rounds = 12;
  await cycleTabs(page, rounds);
  const end = await readMetrics(cdp);
  const endCounters = await counters(page);
  const churn = delta(warm, end);
  assert.ok(churn.Nodes <= 30, `${churn.Nodes} nós a mais depois de abrir e fechar ${rounds} abas`);
  assert.ok(churn.JSEventListeners <= 20, `${churn.JSEventListeners} ouvintes a mais depois de abrir e fechar ${rounds} abas`);
  assert.equal(churn.Documents, 0, 'documento a mais depois de abrir e fechar abas');
  for (const key of ['callbacks', 'channels', 'xterms', 'parked']) {
    assert.equal(endCounters[key], warmCounters[key], `${key}: ${warmCounters[key]} antes, ${endCounters[key]} depois de abrir e fechar ${rounds} abas`);
  }
  await cdp.detach();
  return `${total} terminais parados por ${idleMs} ms com ${idle.LayoutCount} layouts, ${idle.RecalcStyleCount} estilos e ${called(idle0, idle1, 'pty_metrics')} leituras de métricas; ${rounds} abas abertas e fechadas com ${churn.Nodes} nós e ${churn.JSEventListeners} ouvintes de diferença`;
}
