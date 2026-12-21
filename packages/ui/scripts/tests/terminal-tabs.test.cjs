// SPDX-License-Identifier: Apache-2.0
// Faixa de abas do computador: quando aparece, título, estado, navegação,
// fechar, pasta já aberta e quem redesenha quando um terminal escreve.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../src/terminals/terminal-tabs.js');
const loadWatch = () => import('../../src/terminals/card-watch.js');

const agentLabel = (kind) => ({ claude: 'Claude Code', codex: 'Codex' })[kind] || kind;
const shell = (id, over = {}) => ({ id, status: 'running', title: '', customTitle: false, agentTitle: '', activity: { shellCwd: '/repo/app', foreground: null }, ...over });
const claude = (id, over = {}) => shell(id, { activity: { shellCwd: '/repo/app', agent: 'Claude Code', foreground: { pid: 7, agent: 'Claude Code', command: 'claude' } }, ...over });
const session = (terminals, over = {}) => ({ id: terminals[0]?.id || 's', cwd: '/repo/app', terminals, activeTerminalId: terminals[0]?.id || null, ...over });

test('a faixa aparece em toda sessão local, mesmo com um terminal só, e nunca no Broto', async () => {
  const { showTabStrip } = await load();
  assert.equal(showTabStrip(session([shell('a')])), true, 'sessão de um terminal mostra a aba única, ABA-13');
  assert.equal(showTabStrip(session([shell('a'), shell('b')])), true);
  assert.equal(showTabStrip(session([shell('a')], { deviceId: 'broto-1' })), false, 'Broto tem um terminal só');
  assert.equal(showTabStrip(null), false);
});

test('reiniciar confirma com processo em primeiro plano e reinicia direto com o shell no prompt', async () => {
  const { restartDecision } = await load();
  assert.equal(restartDecision(claude('a')), 'confirm', 'agente trabalhando pede confirmação, COR-1');
  assert.equal(restartDecision(shell('a')), 'restart');
  assert.equal(restartDecision(shell('a', { status: 'exited', activity: { foreground: { pid: 1 } } })), 'restart', 'terminal encerrado não tem o que interromper');
  assert.equal(restartDecision(null), 'restart');
});

test('fechar aba confirma com processo em primeiro plano, fecha direto sem ele, e a última aba fecha a sessão', async () => {
  const { closeTabDecision } = await load();
  const busy = claude('b');
  const idle = shell('c');
  assert.equal(closeTabDecision(session([shell('a'), busy]), busy), 'confirm');
  assert.equal(closeTabDecision(session([shell('a'), idle]), idle), 'close');
  assert.equal(closeTabDecision(session([shell('a'), shell('b', { status: 'exited', activity: { foreground: { pid: 1 } } })]), shell('b', { status: 'exited', activity: { foreground: { pid: 1 } } })), 'close', 'processo que já saiu não pede confirmação');
  assert.equal(closeTabDecision(session([busy]), busy), 'session', 'última aba vai pela confirmação de fechar sessão');
  assert.equal(closeTabDecision(session([idle]), idle), 'session');
});

test('título na ordem: nome dado, título do agente, primeira mensagem, agente, pasta; sempre texto', async () => {
  const { tabTitle } = await load();
  const options = { cwd: '/repo/app', agentLabel };
  assert.equal(tabTitle(claude('a', { title: 'Meu nome', customTitle: true, agentTitle: 'Do agente' }), options), 'Meu nome');
  assert.equal(tabTitle(claude('a', { agentTitle: 'Do agente', firstMessage: 'primeira' }), options), 'Do agente');
  assert.equal(tabTitle(claude('a', { firstMessage: 'primeira' }), options), 'primeira');
  assert.equal(tabTitle(claude('a'), options), 'Claude Code');
  assert.equal(tabTitle(shell('a', { activity: { shellCwd: '/repo/app/desktop', foreground: null } }), options), 'desktop');
  assert.equal(tabTitle(shell('a', { activity: null }), options), 'app', 'sem medida, a pasta da sessão');
  // Título vindo de programa é texto: nada é interpretado.
  const html = 'Corrigir <img src=x onerror=alert(1)>';
  assert.equal(tabTitle(claude('a', { agentTitle: html }), options), html);
  assert.equal(tabTitle(shell('a', { title: '<b>nome</b>', customTitle: true }), options), '<b>nome</b>');
});

test('o título escrito pelo agente é limpo: sem giro, sem controle, sem marca de direção e até 80 caracteres', async () => {
  const { agentTitleText } = await load();
  assert.equal(agentTitleText('✳ Ajustar o card'), 'Ajustar o card');
  assert.equal(agentTitleText('⠋ Pensando'), 'Pensando');
  assert.equal(agentTitleText('a\u0007b\u202ec'), 'abc');
  assert.equal([...agentTitleText('x'.repeat(200))].length, 80);
  assert.equal(agentTitleText(null), '');
  assert.equal(agentTitleText({ toString: () => 'x' }), '');
});

test('o estado e o ícone nunca vêm do título', async () => {
  const { tabState, tabAgentKind } = await load();
  const quiet = shell('a', { title: 'ERROR aguardando aprovação', customTitle: true, agentTitle: 'Codex trabalhando' });
  assert.equal(tabState(quiet).state, 'idle');
  assert.equal(tabAgentKind(quiet), null);
  const waiting = claude('b', { agentTurn: { state: 'waiting' }, title: 'tudo certo', customTitle: true });
  assert.deepEqual([tabState(waiting).state, tabState(waiting).mark, tabState(waiting).pulse], ['approval', 'exclaim', false]);
  assert.equal(tabAgentKind(waiting), 'claude');
  const working = claude('c', { agentTurn: { state: 'busy' } });
  assert.equal(tabState(working).mark, 'arc');
});

test('a forma diz o estado e a cor é sempre a da sessão, ABA-17', async () => {
  const { tabStateMark } = await load();
  const marks = Object.fromEntries(['approval', 'error', 'working', 'running', 'fresh', 'idle'].map((state) => [state, tabStateMark(state)]));
  assert.deepEqual(Object.fromEntries(Object.entries(marks).map(([state, look]) => [state, look.mark])), {
    approval: 'exclaim', error: 'cross', working: 'arc', running: 'arc', fresh: 'check', idle: null,
  });
  for (const [state, look] of Object.entries(marks)) {
    if (state !== 'idle') assert.equal(look.tone, 'session', `${state} usa a cor da sessão`);
    assert.equal(look.pulse, false, `${state} não pisca`);
  }
});

test('aba seguinte, anterior e por número, com o 9 valendo a última', async () => {
  const { stepTab, tabByNumber, tabNumber } = await load();
  const list = ['a', 'b', 'c'].map((id) => ({ id }));
  assert.equal(stepTab(list, 'c', 1), 'a', 'dá a volta');
  assert.equal(stepTab(list, 'a', -1), 'c');
  assert.equal(stepTab([{ id: 'a' }], 'a', 1), null, 'com uma aba não há para onde ir');
  assert.equal(tabByNumber(list, 2), 'b');
  assert.equal(tabByNumber(list, 9), 'c');
  assert.equal(tabByNumber(list, 5), null);
  assert.deepEqual([0, 1, 2].map((index) => tabNumber(index, 3)), [1, 2, 3]);
  assert.deepEqual(Array.from({ length: 12 }, (_, index) => tabNumber(index, 12)), [1, 2, 3, 4, 5, 6, 7, 8, null, null, null, 9]);
  assert.equal(tabNumber(8, 9), 9);
});

test('soltar uma aba arrastada calcula o índice final', async () => {
  const { dropIndex } = await load();
  const order = ['a', 'b', 'c', 'd'];
  assert.equal(dropIndex(order, 'd', 'a', false), 0);
  assert.equal(dropIndex(order, 'a', 'c', true), 2);
  assert.equal(dropIndex(order, 'a', 'b', false), null, 'mesmo lugar');
  assert.equal(dropIndex(order, 'b', 'b', true), null);
  assert.equal(dropIndex(order, 'x', 'a', false), null);
});

test('sessão nova numa pasta que já tem sessão oferece abrir como aba; subpasta e Broto não', async () => {
  const { folderSession } = await load();
  const sessions = [
    { id: 'raiz', cwd: '/repo' },
    { id: 'app', cwd: '/repo/app' },
    { id: 'broto', cwd: '/srv', deviceId: 'mac-2' },
    { id: 'win', cwd: 'C:\\Projetos\\site' },
  ];
  assert.equal(folderSession(sessions, '/repo/app/')?.id, 'app');
  assert.equal(folderSession(sessions, '/repo')?.id, 'raiz');
  assert.equal(folderSession(sessions, '/repo/app/src'), null);
  assert.equal(folderSession(sessions, '/srv'), null, 'Broto nunca recebe aba');
  assert.equal(folderSession(sessions, 'C:/Projetos/site')?.id, 'win');
  assert.equal(folderSession(sessions, ''), null);
});

// Quem redesenha quando um terminal escreve, pelas mesmas funções que a faixa
// e cada aba usam para assinar o runtime. A sequência de eventos é a que o
// runtime emite para a saída: `terminal` da tag e `activity` da sessão.
async function redraws(perSession) {
  const { stripEvents, tabState, tabTitle } = await load();
  const { terminalEvents, watchShown } = await loadWatch();
  const listeners = new Set();
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  const emit = (event) => listeners.forEach((listener) => listener(event));
  const sessions = ['um', 'dois', 'tres'].map((id) => session(
    Array.from({ length: perSession }, (_, index) => {
      if (index > 0) return shell(`t_${id}_${index}`);
      return id === 'um' ? claude(id) : shell(id);
    }),
    { id },
  ));
  const busy = sessions[1].terminals.at(-1);
  const counts = new Map();
  const bump = (key) => counts.set(key, (counts.get(key) || 0) + 1);
  const offs = [];
  for (const current of sessions) {
    offs.push(watchShown({ subscribe, matches: stripEvents(current.id), shown: () => '', rendered: () => '', redraw: () => bump(`strip:${current.id}`) }));
    for (const terminal of current.terminals) {
      const shownKey = () => `${tabTitle(terminal, { cwd: current.cwd, agentLabel })}|${tabState(terminal).state}`;
      let rendered = shownKey();
      offs.push(watchShown({ subscribe, matches: terminalEvents(terminal.id), shown: shownKey, rendered: () => rendered, redraw: () => { rendered = shownKey(); bump(`tab:${terminal.id}`); } }));
    }
  }
  // Cem pedaços de saída num shell de trás: o estado muda duas vezes, quando
  // o processo entra em primeiro plano e quando sai.
  for (let index = 0; index < 100; index += 1) {
    if (index === 10) busy.activity = { ...busy.activity, foreground: { pid: 9, command: 'npm run build' } };
    if (index === 90) busy.activity = { ...busy.activity, foreground: null };
    emit({ type: 'terminal', id: busy.id, sessionId: 'dois' });
    emit({ type: 'activity', id: 'dois' });
  }
  offs.forEach((off) => off());
  const total = (prefix) => [...counts].filter(([key]) => key.startsWith(prefix)).reduce((sum, [, value]) => sum + value, 0);
  return {
    terminals: sessions.reduce((sum, item) => sum + item.terminals.length, 0),
    strips: total('strip:'),
    busyTab: counts.get(`tab:${busy.id}`) || 0,
    otherTabs: total('tab:') - (counts.get(`tab:${busy.id}`) || 0),
  };
}

test('saída de uma aba não redesenha as outras abas nem a faixa, igual com N e com 10 vezes N terminais', async (t) => {
  const small = await redraws(1);
  const large = await redraws(10);
  t.diagnostic(`N=${small.terminals} ${JSON.stringify(small)} 10N=${large.terminals} ${JSON.stringify(large)}`);
  for (const result of [small, large]) {
    assert.equal(result.strips, 0, 'nenhuma faixa redesenha com saída');
    assert.equal(result.otherTabs, 0, 'nenhuma outra aba redesenha');
    assert.equal(result.busyTab, 2, 'a aba que escreve redesenha só quando o que mostra muda');
  }
  assert.equal(large.terminals, 10 * small.terminals);
});

test('a faixa redesenha nos eventos de abas da própria sessão', async () => {
  const { stripEvents } = await load();
  const matches = stripEvents('dois');
  assert.equal(matches({ type: 'terminals', id: 'dois' }), 'always');
  assert.equal(matches({ type: 'terminals', id: 'um' }), false);
  assert.equal(matches({ type: 'terminal', id: 'dois', sessionId: 'dois' }), false);
  assert.equal(matches({ type: 'activity', id: 'dois' }), false);
  assert.equal(matches({ type: 'sessions' }), false);
});

test('a aba mostra o uso do plano da IA do agente que roda nela, ABA-22', async () => {
  const { tabUsage } = await load();
  const agent = { status: 'running', activity: { agent: 'Claude Code' } };
  const plan = { stale: false, windows: [{ id: 'five_hour', percent: 37.6 }, { id: 'week', percent: 80 }] };
  assert.deepEqual(tabUsage(agent, plan), { percent: 38, stale: false }, 'a janela principal, arredondada');
  assert.deepEqual(tabUsage(agent, { ...plan, stale: true }), { percent: 38, stale: true }, 'leitura velha fica marcada');
  assert.deepEqual(tabUsage(agent, { windows: [{ percent: 140 }] }), { percent: 100, stale: false }, 'nunca passa de 100');
  assert.equal(tabUsage(agent, null), null, 'sem leitura, sem número');
  assert.equal(tabUsage(agent, { windows: [] }), null);
  assert.equal(tabUsage({ status: 'running', activity: { agent: null } }, plan), null, 'terminal sem agente não mostra');
  assert.equal(tabUsage({ status: 'exited', activity: { agent: 'Codex' } }, plan), null, 'aba encerrada não mostra');
});
