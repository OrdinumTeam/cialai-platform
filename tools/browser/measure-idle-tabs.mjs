// SPDX-License-Identifier: Apache-2.0
// Mede o Cialai parado com muitas abas, no build de produção, com o runtime de
// verdade e a ponte do Tauri de mentira de packages/ui/scripts/idle-tabs-bridge.js.
// Chromium sem tela: o número vale para a página, não para o WebKit nem para
// o processo do app. A CPU do app inteiro se mede na cópia isolada.
//
//   node tools/browser/measure-idle-tabs.mjs [--dist DIR] [--seconds 30] [--churn 50] [--json]
//
// Para cada cenário, depois de todos os terminais anexados e de a página
// assentar, força a coleta de lixo, lê `Performance.getMetrics`, espera e lê
// de novo. Abrir e fechar abas compara a base com o fim, depois da coleta.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktop = `${root}apps/desktop/`;
const require = createRequire(import.meta.url);

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const METRICS = ['TaskDuration', 'ScriptDuration', 'LayoutCount', 'RecalcStyleCount', 'LayoutDuration', 'RecalcStyleDuration', 'JSHeapUsedSize', 'Nodes', 'JSEventListeners', 'Documents', 'Frames'];

export async function readMetrics(cdp, { gc = true } = {}) {
  if (gc) {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
  }
  const { metrics } = await cdp.send('Performance.getMetrics');
  const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  return Object.fromEntries(METRICS.map((name) => [name, values[name] ?? 0]));
}

export function delta(before, after) {
  return Object.fromEntries(METRICS.map((name) => [name, after[name] - before[name]]));
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openIdle(browser, origin, { sessions, tabs, agent = true, query = '', viewport = { width: 1440, height: 900 } }) {
  const page = await browser.newPage({ viewport, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.addInitScript({ path: `${root}packages/ui/scripts/idle-tabs-bridge.js` });
  await page.goto(`${origin}/index.html?onboarding=skip&idle-sessions=${sessions}&idle-tabs=${tabs}&idle-agent=${agent ? 1 : 0}${query}#terminais`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__idleTabs?.channels.size >= 1, null, { timeout: 60000 });
  await page.locator('.xterm').first().waitFor();
  // Ao abrir, só a aba à vista anexa; as outras anexam quando a pessoa passa
  // por elas. Passar por todas deixa o app como depois de um dia de uso, com
  // todos os terminais anexados, e volta à primeira.
  await visitAll(page, sessions, tabs);
  const total = sessions * tabs;
  await page.waitForFunction((count) => window.__idleTabs.channels.size === count && (window.__idleTabs.calls.pty_metrics || 0) >= 1, total, { timeout: 60000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  return { page, cdp, problems };
}

const tagOf = (session, tab) => (tab === 0 ? `idle_s${session}` : `t_idle_s${session}_${tab}`);

async function visitAll(page, sessions, tabs) {
  for (let session = sessions - 1; session >= 0; session -= 1) {
    await page.click(`[data-session-id="${tagOf(session, 0)}"]`);
    for (let tab = tabs - 1; tab >= 0; tab -= 1) {
      if (tabs > 1) await page.click(`[data-terminal-tab="${tagOf(session, tab)}"]`);
      // No app, o terminal à vista anexa na varredura seguinte, em até 3 s.
      await page.waitForFunction((tag) => {
        const info = window.__idleTabs.alive.find((entry) => entry.tag === tag);
        return info && window.__idleTabs.channels.has(info.id);
      }, tagOf(session, tab), { timeout: 15000 });
    }
  }
}

async function counters(page) {
  return page.evaluate(() => ({
    calls: { ...window.__idleTabs.calls },
    callbacks: window.__idleTabs.callbacks.size,
    channels: window.__idleTabs.channels.size,
    xterms: document.querySelectorAll('.xterm').length,
    parked: document.querySelector('.terminais-parking')?.childElementCount ?? 0,
    canvases: document.querySelectorAll('canvas').length,
    animations: document.getAnimations().filter((animation) => animation.playState === 'running').map((animation) => {
      const target = animation.effect?.target;
      return `${animation.animationName || animation.constructor.name} ${target?.className?.baseVal ?? target?.className ?? ''}`.trim();
    }),
  }));
}

function callDelta(before, after) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries([...names].map((name) => [name, (after[name] || 0) - (before[name] || 0)]).filter(([, value]) => value));
}

export async function measureIdle(browser, origin, { sessions, tabs, seconds, agent = true, settleMs = 3000 }) {
  const { page, cdp, problems } = await openIdle(browser, origin, { sessions, tabs, agent });
  try {
    await pause(settleMs);
    const before = await readMetrics(cdp);
    const countersBefore = await counters(page);
    await pause(seconds * 1000);
    const after = await readMetrics(cdp);
    const countersAfter = await counters(page);
    return {
      sessions, tabs, terminals: sessions * tabs, seconds,
      delta: delta(before, after), after,
      calls: callDelta(countersBefore.calls, countersAfter.calls),
      xterms: countersAfter.xterms, canvases: countersAfter.canvases, animations: countersAfter.animations,
      problems,
    };
  } finally {
    await page.close();
  }
}

// Um agente trabalha numa aba fora da vista: turno ocupado, CPU alta e saída
// em pedaços pequenos a 30 por segundo, como o contador e o texto do Claude
// Code. Compara com o mesmo tempo parado e conta as mutações do card e da
// faixa, que só mudam quando o que mostram muda.
export async function measureBusy(browser, origin, { sessions = 1, tabs = 6, seconds, query = '' }) {
  const { page, cdp, problems } = await openIdle(browser, origin, { sessions, tabs, agent: true, query });
  const busy = tabs > 1 ? `t_idle_s0_${tabs - 1}` : 'idle_s0';
  try {
    await pause(3000);
    const quiet0 = await readMetrics(cdp);
    await pause(seconds * 1000);
    const quiet1 = await readMetrics(cdp);
    await page.evaluate((tag) => {
      const count = { card: 0, strip: 0, chunks: 0 };
      window.__busyCount = count;
      const watch = (selector, key) => {
        const node = document.querySelector(selector);
        if (node) new MutationObserver((records) => { count[key] += records.length; }).observe(node, { subtree: true, childList: true, attributes: true, characterData: true });
      };
      watch('[data-session-id="idle_s0"]', 'card');
      watch('.terminais-termtabs', 'strip');
      window.__idleTabs.turn(tag, 'busy', 25);
      let frame = 0;
      const spinner = ['·', '✢', '✳', '✶', '✻', '✽'];
      window.__busyTimer = setInterval(() => {
        frame += 1;
        count.chunks += 1;
        window.__idleTabs.output(tag, `\r\u001b[2K${spinner[frame % spinner.length]} Trabalhando… ${frame} tokens${frame % 30 === 0 ? `\r\nlinha ${frame}\r\n` : ''}`);
      }, 33);
    }, busy);
    await pause(1500);
    const busy0 = await readMetrics(cdp);
    const before = await page.evaluate(() => ({ ...window.__busyCount }));
    await pause(seconds * 1000);
    const busy1 = await readMetrics(cdp);
    const after = await page.evaluate(() => { clearInterval(window.__busyTimer); return { ...window.__busyCount }; });
    return {
      tag: busy, seconds, quiet: delta(quiet0, quiet1), busy: delta(busy0, busy1),
      chunks: after.chunks - before.chunks, card: after.card - before.card, strip: after.strip - before.strip, problems,
    };
  } finally {
    await page.close();
  }
}

// Abre e fecha `count` abas na mesma sessão pela faixa de abas, como a pessoa
// faria: o mais, a letra do Terminal, e o x da aba nova.
export async function measureChurn(browser, origin, { count }) {
  const { page, cdp, problems } = await openIdle(browser, origin, { sessions: 1, tabs: 2, agent: false });
  try {
    await pause(1500);
    const base = await readMetrics(cdp);
    const baseCounters = await counters(page);
    for (let round = 0; round < count; round += 1) {
      const tabsBefore = await page.locator('[data-terminal-tab]').count();
      await page.click('.terminais-termtabs__add');
      await page.locator('[role="menu"]').waitFor();
      await page.keyboard.press('t');
      await page.waitForFunction((expected) => document.querySelectorAll('[data-terminal-tab]').length === expected, tabsBefore + 1);
      await page.waitForFunction(() => document.querySelector('[data-terminal-tab].is-active')?.matches('.terminais-termtab:not(.terminais-termtab--error)'));
      await page.click('[data-terminal-tab].is-active .terminais-termtab__close');
      await page.waitForFunction((expected) => document.querySelectorAll('[data-terminal-tab]').length === expected, tabsBefore);
    }
    await pause(1500);
    const end = await readMetrics(cdp);
    const endCounters = await counters(page);
    return { count, base, end, delta: delta(base, end), baseCounters, endCounters, problems };
  } finally {
    await page.close();
  }
}

function format(result) {
  const d = result.delta;
  const ms = (seconds) => `${(seconds * 1000).toFixed(1)} ms`;
  return [
    `${result.sessions} sessão(ões) x ${result.tabs} aba(s) = ${result.terminals} terminais, ${result.seconds} s parado`,
    `  tarefa ${ms(d.TaskDuration)}, script ${ms(d.ScriptDuration)}, layout ${d.LayoutCount} (${ms(d.LayoutDuration)}), estilo ${d.RecalcStyleCount} (${ms(d.RecalcStyleDuration)})`,
    `  heap ${(result.after.JSHeapUsedSize / 1048576).toFixed(1)} MB (${(d.JSHeapUsedSize / 1024).toFixed(0)} KB no período), nós ${result.after.Nodes} (${d.Nodes >= 0 ? '+' : ''}${d.Nodes}), ouvintes ${result.after.JSEventListeners} (${d.JSEventListeners >= 0 ? '+' : ''}${d.JSEventListeners})`,
    `  xterm ${result.xterms}, canvas ${result.canvases}, animações rodando ${result.animations.length}${result.animations.length ? `: ${[...new Set(result.animations)].join('; ')}` : ''}`,
    `  chamadas ${JSON.stringify(result.calls)}`,
    result.problems.length ? `  erros da página: ${result.problems.slice(0, 3).join(' | ')}` : null,
  ].filter(Boolean).join('\n');
}

async function main() {
  const dist = option('dist', `${desktop}dist`);
  const seconds = Number(option('seconds', 30));
  const churn = Number(option('churn', 50));
  const only = option('only', 'all');
  if (!existsSync(`${dist}/index.html`)) throw new Error(`${dist}/index.html ausente; rode npm run build:ui --workspace @cialai/desktop`);
  const { chromium } = require('playwright');
  const { preview } = await import(pathToFileURL(`${root}node_modules/vite/dist/node/index.js`).href);
  const server = await preview({ configFile: `${desktop}vite.config.js`, root: desktop, logLevel: 'warn', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
  const browser = await chromium.launch({
    ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const results = [];
  try {
    const cases = [
      ['single', { sessions: 1, tabs: 1 }],
      ['six', { sessions: 1, tabs: 6 }],
      ['nine', { sessions: 9, tabs: 1 }],
      ['thirtysix', { sessions: 6, tabs: 6 }],
    ].filter(([name]) => only === 'all' || only.split(',').includes(name));
    for (const [name, shape] of cases) {
      const result = { name, ...(await measureIdle(browser, origin, { ...shape, seconds })) };
      results.push(result);
      if (!process.argv.includes('--json')) console.log(format(result));
    }
    if (only === 'all' || only.split(',').includes('busy')) {
      const result = { name: 'busy', ...(await measureBusy(browser, origin, { seconds, query: option('query', '') })) };
      results.push(result);
      if (!process.argv.includes('--json')) {
        const ms = (value) => `${(value * 1000).toFixed(1)} ms`;
        console.log(`agente trabalhando na aba ${result.tag}, fora da vista, ${result.seconds} s: ${result.chunks} pedaços de saída`);
        console.log(`  parado: tarefa ${ms(result.quiet.TaskDuration)}, script ${ms(result.quiet.ScriptDuration)}, layout ${result.quiet.LayoutCount}, estilo ${result.quiet.RecalcStyleCount}`);
        console.log(`  trabalhando: tarefa ${ms(result.busy.TaskDuration)}, script ${ms(result.busy.ScriptDuration)}, layout ${result.busy.LayoutCount}, estilo ${result.busy.RecalcStyleCount}`);
        console.log(`  mutações do card ${result.card}, da faixa de abas ${result.strip}`);
        if (result.problems.length) console.log(`  erros da página: ${result.problems.slice(0, 3).join(' | ')}`);
      }
    }
    if (churn > 0 && (only === 'all' || only.split(',').includes('churn'))) {
      const result = { name: 'churn', ...(await measureChurn(browser, origin, { count: churn })) };
      results.push(result);
      if (!process.argv.includes('--json')) {
        const d = result.delta;
        console.log(`abrir e fechar ${churn} abas: nós ${result.base.Nodes} -> ${result.end.Nodes}, ouvintes ${result.base.JSEventListeners} -> ${result.end.JSEventListeners}, heap ${(result.base.JSHeapUsedSize / 1048576).toFixed(2)} -> ${(result.end.JSHeapUsedSize / 1048576).toFixed(2)} MB (${(d.JSHeapUsedSize / 1024).toFixed(0)} KB), documentos ${result.base.Documents} -> ${result.end.Documents}`);
        console.log(`  callbacks do Tauri ${result.baseCounters.callbacks} -> ${result.endCounters.callbacks}, canais ${result.baseCounters.channels} -> ${result.endCounters.channels}, xterm ${result.baseCounters.xterms} -> ${result.endCounters.xterms}, estacionados ${result.baseCounters.parked} -> ${result.endCounters.parked}, canvas ${result.baseCounters.canvases} -> ${result.endCounters.canvases}`);
        if (result.problems.length) console.log(`  erros da página: ${result.problems.slice(0, 3).join(' | ')}`);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
