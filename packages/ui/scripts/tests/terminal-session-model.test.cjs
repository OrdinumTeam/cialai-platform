// SPDX-License-Identifier: Apache-2.0
// Modelo de sessao com varios terminais: a ordem de urgencia, os seletores
// que a interface usa e o armazenamento da versao 2 para a 3.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const urgency = () => import('../../src/terminals/urgency.js');
const selectors = () => import('../../src/terminals/session-terminals.js');
const store = () => import('../../src/terminals/session-store.js');

test('a urgencia segue a ordem da tabela: aprovacao, erro, trabalhando, rodando, resposta nova, ocioso', async () => {
  const { URGENCY_STATES, terminalUrgency } = await urgency();
  assert.deepEqual([...URGENCY_STATES], ['approval', 'error', 'working', 'running', 'fresh', 'idle']);
  assert.equal(terminalUrgency({ turn: 'waiting', status: 'error', attention: 'error' }), 'approval');
  assert.equal(terminalUrgency({ turn: 'busy', status: 'error' }), 'error');
  assert.equal(terminalUrgency({ turn: 'busy', attention: 'error' }), 'error');
  assert.equal(terminalUrgency({ status: 'exited', exitCode: 1 }), 'error');
  assert.equal(terminalUrgency({ status: 'exited', exitCode: 0 }), 'idle');
  assert.equal(terminalUrgency({ turn: 'busy', foreground: { name: 'npm' } }), 'working');
  assert.equal(terminalUrgency({ foreground: { name: 'npm', agent: null, stopped: false }, attention: 'bell' }), 'running');
  assert.equal(terminalUrgency({ foreground: { name: 'vim', stopped: true } }), 'idle', 'processo parado nao roda');
  assert.equal(terminalUrgency({ foreground: { name: 'claude', agent: 'Claude Code' } }), 'idle', 'agente parado no prompt nao e comando rodando');
  assert.equal(terminalUrgency({ turn: 'done' }), 'fresh');
  assert.equal(terminalUrgency({ turn: 'done', seen: true }), 'idle');
  assert.equal(terminalUrgency({ attention: 'bell' }), 'fresh');
  assert.equal(terminalUrgency(), 'idle');
});

test('o estado nunca vem do titulo do terminal', async () => {
  const { terminalState } = await selectors();
  for (const title of ['Aguardando aprovacao', 'ERROR', 'Working...', '⠋ Claude Code']) {
    assert.equal(terminalState({ id: 't', title, customTitle: true, status: 'running', activity: null }), 'idle', title);
  }
});

test('empate fica com a aba ativa e, sem ela, com a primeira da fileira', async () => {
  const { mostUrgent } = await urgency();
  const entries = [{ id: 'a', state: 'fresh' }, { id: 'b', state: 'fresh' }, { id: 'c', state: 'idle' }];
  assert.equal(mostUrgent(entries, 'b').id, 'b');
  assert.equal(mostUrgent(entries, 'c').id, 'a');
  assert.equal(mostUrgent(entries, null).id, 'a');
  assert.equal(mostUrgent([{ id: 'a', state: 'idle' }, { id: 'b', state: 'approval' }], 'a').id, 'b');
  assert.equal(mostUrgent([], 'a'), null);
});

test('o resumo aponta o terminal mais urgente e soma CPU e memoria medidas', async () => {
  const { activeTerminal, sessionSummary, sessionTerminals } = await selectors();
  const quiet = { id: 's1', status: 'running', activity: { available: true, cpu: 1.5, memory: 100 } };
  const asking = { id: 't_x', status: 'running', agentTurn: { state: 'waiting', sinceMs: 1 }, activity: { available: true, cpu: 2, memory: 0 } };
  const unmeasured = { id: 't_y', status: 'running', activity: { available: false, cpu: 50, memory: 999 } };
  const session = { id: 's1', terminals: [quiet, asking, unmeasured], activeTerminalId: 's1' };
  assert.equal(activeTerminal(session), quiet);
  const summary = sessionSummary(session);
  assert.equal(summary.terminal, asking);
  assert.equal(summary.state, 'approval');
  assert.equal(summary.count, 3);
  assert.deepEqual(summary.metrics, { available: true, cpu: 3.5, memory: 100, cores: null }, 'sem o número de núcleos, o card mostra núcleos, COR-5');
  // Ativo ausente cai na primeira aba; objeto sem lista e a propria sessao.
  assert.equal(activeTerminal({ terminals: [quiet, asking], activeTerminalId: 'sumiu' }), quiet);
  const flat = { id: 'plano', status: 'running' };
  assert.equal(activeTerminal(flat), flat);
  assert.deepEqual(sessionTerminals(flat), [flat]);
  assert.equal(sessionSummary(flat).terminal, flat);
  assert.deepEqual(sessionSummary({ terminals: [{ id: 'a', activity: null }] }).metrics, { available: false, cpu: null, memory: null, cores: null });
});

test('a resposta entregue vista deixa de ser nova so para o mesmo turno', async () => {
  const { terminalState, turnMark } = await selectors();
  const turn = { state: 'done', sinceMs: 42 };
  assert.equal(terminalState({ agentTurn: turn, turnSeen: null }), 'fresh');
  assert.equal(terminalState({ agentTurn: turn, turnSeen: turnMark(turn) }), 'idle');
  assert.equal(terminalState({ agentTurn: { state: 'done', sinceMs: 43 }, turnSeen: 42 }), 'fresh', 'turno novo volta a ser novo');
  assert.equal(turnMark({ state: 'done' }), 'seen');
  assert.equal(turnMark(null), null);
});

test('a versao 2 vira 3 com um terminal por sessao, com a tag igual ao id', async () => {
  const { parseStore, storeText, STORE_VERSION } = await store();
  assert.equal(STORE_VERSION, 3);
  const v2 = JSON.stringify({ version: 2, selectedId: 'b', recent: ['/r'], sessions: [
    { id: 'a', cwd: '/fixture/a', name: 'a', color: 'lima' },
    { id: 'b', cwd: '/fixture/b', name: 'b', pinned: true },
  ] });
  const parsed = parseStore(v2);
  assert.equal(parsed.format, 'v2');
  assert.equal(parsed.version, 3);
  assert.equal(parsed.raw, v2);
  assert.equal(parsed.selectedId, 'b');
  assert.deepEqual(parsed.recent, ['/r']);
  assert.equal(parsed.sessions.length, 2);
  for (const session of parsed.sessions) {
    assert.deepEqual(session.terminals, [{ id: session.id, title: '', customTitle: false, agent: null }]);
    assert.equal(session.activeTerminalId, session.id);
  }
  assert.equal(parsed.sessions[0].color, 'lima');
  // Gravar e ler de novo da o mesmo modelo, ja na versao 3.
  const again = parseStore(storeText(parsed));
  assert.equal(again.format, 'v3');
  assert.deepEqual(again.sessions.map((s) => [s.id, s.activeTerminalId, s.terminals.map((t) => t.id)]), [['a', 'a', ['a']], ['b', 'b', ['b']]]);
});

test('a versao 3 guarda abas, titulo e agente, e descarta so a entrada invalida', async () => {
  const { parseStore } = await store();
  const raw = JSON.stringify({ version: 3, selectedId: 'ok', recent: [], sessions: [
    { id: 'ok', cwd: '/fixture/ok', activeTerminalId: 't_2', terminals: [
      { id: 'ok', title: '', customTitle: false, agent: null },
      { id: 't_2', title: 'build\u0007\u202e', customTitle: true, agent: { kind: 'claude', profile: 'trabalho' } },
      { id: 't_2', title: 'repetida' },
      { id: 'tag com espaco' },
    ] },
    { id: 'sem-pasta' },
    { cwd: '/fixture/sem-id' },
    { id: 'ok', cwd: '/fixture/repetida' },
    'lixo',
    { id: 'vazia', cwd: '/fixture/vazia', terminals: [], activeTerminalId: 'nada' },
    { id: 'agente-ruim', cwd: '/fixture/x', terminals: [{ id: 'agente-ruim', agent: { kind: 'Nao Vale!', profile: 3 } }] },
  ] });
  const parsed = parseStore(raw);
  assert.equal(parsed.format, 'v3');
  assert.ok(parsed.dropped >= 4, 'as entradas ruins sao contadas');
  assert.deepEqual(parsed.sessions.map((s) => s.id), ['ok', 'vazia', 'agente-ruim']);
  const ok = parsed.sessions[0];
  assert.deepEqual(ok.terminals.map((t) => t.id), ['ok', 't_2']);
  assert.equal(ok.activeTerminalId, 't_2');
  assert.equal(ok.terminals[1].title, 'build', 'controle e bidi saem do titulo');
  assert.deepEqual(ok.terminals[1].agent, { kind: 'claude', profile: 'trabalho' });
  // Sessao sem terminal valido volta com o terminal da propria tag.
  assert.deepEqual(parsed.sessions[1].terminals.map((t) => t.id), ['vazia']);
  assert.equal(parsed.sessions[1].activeTerminalId, 'vazia');
  assert.equal(parsed.sessions[2].terminals[0].agent, null);
});

test('versao desconhecida e JSON quebrado nao viram sessao nem sao regravados', async () => {
  const { parseStore } = await store();
  const future = JSON.stringify({ version: 4, sessions: [{ id: 'a', cwd: '/fixture/a' }] });
  const unknown = parseStore(future);
  assert.equal(unknown.format, 'unknown');
  assert.deepEqual(unknown.sessions, []);
  assert.equal(unknown.raw, future);
  const broken = parseStore('{"version":3,');
  assert.deepEqual(broken.sessions, []);
  assert.equal(parseStore(null).format, 'empty');
});

test('a versao 1 ainda abre, so com a pasta de cada painel', async () => {
  const { parseStore } = await store();
  const parsed = parseStore(JSON.stringify({ version: 1, panels: [{ cwd: '/fixture/um' }, { nada: 1 }] }));
  assert.equal(parsed.format, 'v1');
  assert.deepEqual(parsed.sessions.map((s) => s.cwd), ['/fixture/um']);
});

test('titulo limpo: sem controle, sem bidi, ate 80 caracteres', async () => {
  const { cleanTitle, validTag, TITLE_MAX } = await store();
  assert.equal(TITLE_MAX, 80);
  assert.equal(cleanTitle('  ola\u001b[31m\u200f  '), 'ola[31m');
  assert.equal(cleanTitle('x'.repeat(200)).length, 80);
  assert.equal(cleanTitle(null), '');
  assert.equal(validTag('t_abc-1'), true);
  assert.equal(validTag(''), false);
  assert.equal(validTag('broto:mac'), false);
  assert.equal(validTag('a'.repeat(81)), false);
});

const tabs = (id, extra = [], active = id) => ({ id, cwd: `/fixture/${id}`, name: id,
  terminals: [id, ...extra].map((tag) => ({ id: tag, title: '', customTitle: false, agent: null })), activeTerminalId: active });
const pair = async (sessions, selectedId = sessions[0]?.id, recent = []) => {
  const { hashText, mirrorText, storeText } = await store();
  const legacy = mirrorText({ sessions, selectedId, recent });
  return { legacy, current: storeText({ sessions, selectedId, recent, mirror: hashText(legacy) }) };
};

test('leitura inteira so com as duas chaves legiveis, sem versao desconhecida e sem descarte', async () => {
  const { readStores } = await store();
  const good = await pair([tabs('a', ['t_b'])]);
  const check = (input, format, trusted) => {
    const result = readStores(input);
    assert.equal(result.format, format, JSON.stringify(input).slice(0, 80));
    assert.equal(result.trusted, trusted, JSON.stringify(input).slice(0, 80));
    return result;
  };
  check(good, 'v3', true);
  check({}, 'empty', true);
  check({ legacy: JSON.stringify({ version: 2, sessions: [{ id: 'a', cwd: '/a' }] }) }, 'v2', true);
  check({ legacy: '{"version":2,' }, 'corrupt', false);
  check({ legacy: '{"sessoes":[]}' }, 'corrupt', false);
  check({ current: good.current, legacy: '{quebrado' }, 'v3', false);
  check({ current: '{quebrado', legacy: good.legacy }, 'v2', false);
  check({ legacy: JSON.stringify({ version: 4 }) }, 'unknown', false);
  check({ current: JSON.stringify({ version: 4 }), legacy: good.legacy }, 'unknown', false);
  check({ current: JSON.stringify({ version: 2, sessions: [] }) }, 'unknown', false);
  check({ current: good.current, legacy: JSON.stringify({ version: 4 }) }, 'unknown', false);
  check({ legacy: JSON.stringify({ version: 2, sessions: [{ id: 'a', cwd: '/a' }, { id: 'b' }] }) }, 'v2', false);
  // Espelho na versao 1 nao diz quem fechou o que: a versao 3 fica.
  const kept = check({ current: good.current, legacy: JSON.stringify({ version: 1, panels: [{ cwd: '/x' }] }) }, 'v3', false);
  assert.deepEqual(kept.sessions.map((session) => session.id), ['a']);
});

test('espelho igual ao gravado nao reconcilia; espelho mexido reconcilia pela regra', async () => {
  const { readStores, mirrorId } = await store();
  const sessions = [tabs('a', ['t_a']), tabs('b'), { ...tabs('c', ['t_c']), terminals: [{ id: 't_c', title: '', customTitle: false, agent: null }], activeTerminalId: 't_c' }];
  assert.deepEqual(sessions.map(mirrorId), ['a', 'b', 't_c'], 'sem a aba de tag igual ao id, vai a primeira da fileira');
  const good = await pair(sessions, 'b', ['/r']);
  const same = readStores(good);
  assert.equal(same.reconciled, undefined);
  assert.deepEqual(same.sessions.map((session) => session.id), ['a', 'b', 'c']);
  const touched = JSON.parse(good.legacy);
  touched.sessions = touched.sessions.filter((session) => session.id !== 'b');
  touched.sessions[0].name = 'nova';
  touched.sessions.unshift({ id: 's_novo', cwd: '/n', name: 'n' });
  touched.selectedId = 't_c';
  touched.recent = ['/n'];
  const result = readStores({ current: good.current, legacy: JSON.stringify(touched) });
  assert.equal(result.reconciled, true);
  assert.equal(result.trusted, true);
  assert.deepEqual(result.sessions.map((session) => [session.id, session.terminals.map((terminal) => terminal.id)]),
    [['s_novo', ['s_novo']], ['a', ['a', 't_a']], ['c', ['t_c']]]);
  assert.equal(result.sessions[1].name, 'nova');
  assert.equal(result.selectedId, 'c', 'a selecao volta para o id da sessao');
  assert.deepEqual(result.recent, ['/n']);
});

test('sessao nova da 0.7.x com a tag de uma aba que continua nao abre duas abas iguais', async () => {
  const { readStores } = await store();
  const good = await pair([tabs('a', ['t_a'])]);
  const touched = JSON.parse(good.legacy);
  touched.sessions.push({ id: 't_a', cwd: '/x' });
  const result = readStores({ current: good.current, legacy: JSON.stringify(touched) });
  assert.deepEqual(result.sessions.map((session) => session.id), ['a']);
  assert.equal(result.trusted, false, 'a colisao conta como descarte');
});
